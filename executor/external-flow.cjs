const bs58 = require("bs58").default;
const { NATIVE_MINT, TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } = require("@solana/spl-token");
const { PUMP_AMM_PROGRAM_ID, pumpAmmJson } = require("@pump-fun/pump-swap-sdk");
const { transport } = require("./network.cjs");
const identity = require("../beat-feed/authority.json");

const lifetimeMs = 90000;
// Allow the quote and its pre-broadcast recheck time to finish before the
// oldest input expires. Successive checks can observe the same swaps. Settlement receipts prevent reuse.
const observationMs = 75000;
const maxEntries = 64;
const tokenPrograms = new Set([String(TOKEN_PROGRAM_ID), String(TOKEN_2022_PROGRAM_ID)]);
const directions = new Map(pumpAmmJson.instructions
  .filter(ix => ["buy", "buy_v2", "buy_exact_quote_in", "buy_exact_quote_in_v2", "sell", "sell_v2"].includes(ix.name))
  .map(ix => [Buffer.from(ix.discriminator).toString("hex"), ix.name.startsWith("sell") ? "sell" : "buy"]));

function readChange(tx, m, receipts) {
  if (!tx?.meta || tx.meta.err || !Number.isSafeInteger(tx.blockTime)) return null;
  const msg = tx.transaction.message, pool = m.s.pool;
  const poolKey = String(m.s.poolKey), mint = String(m.mint), wsol = String(NATIVE_MINT);
  const vaults = [String(pool.poolBaseTokenAccount), String(pool.poolQuoteTokenAccount)];
  const keys = msg.accountKeys.map(k => String(k.pubkey));
  const signers = new Set(msg.accountKeys.filter(k => k.signer).map(k => String(k.pubkey)));
  const excluded = new Set([identity.authority, identity.buybackReserve, String(pool.creator), String(pool.coinCreator),
    ...receipts.map(r => r.owner).filter(Boolean)]);
  if ([...signers].some(key => excluded.has(key))) return null;
  const pre = tx.meta.preTokenBalances, post = tx.meta.postTokenBalances;
  if (!pre || !post || !Array.isArray(tx.meta.innerInstructions)) return null;
  const get = (balances, vault, asset) => {
    const b = balances.find(b => keys[b.accountIndex] === vault && b.owner === poolKey && b.mint === asset);
    return b ? BigInt(b.uiTokenAmount.amount) : null;
  };
  const baseBefore = get(pre,vaults[0],mint), baseAfter = get(post,vaults[0],mint);
  const before = get(pre,vaults[1],wsol), after = get(post,vaults[1],wsol);
  if ([before,after,baseBefore,baseAfter].includes(null) || before <= 0n) return null;
  const baseDelta = baseAfter-baseBefore, quoteDelta = after-before;
  if (baseDelta*quoteDelta >= 0n) return null;

  // An aggregator may use its own PDA for the swap. The external signer must
  // still gain or lose exactly the base tokens exchanged with this pool.
  const signerBalance = balances => balances.reduce((sum,b) => sum +
    (b.mint === mint && signers.has(b.owner) ? BigInt(b.uiTokenAmount.amount) : 0n), 0n);
  if (signerBalance(post)-signerBalance(pre) !== -baseDelta) return null;

  const children = new Map(tx.meta.innerInstructions.map(g => [g.index,g.instructions]));
  let swapCount=0;
  const movement = [0n,0n];
  for (const [index,outer] of msg.instructions.entries()) {
    let swapDepth=0;
    for (const [i,ix] of [outer,...(children.get(index)||[])].entries()) {
      const depth=i===0?1:ix.stackHeight;
      if (!Number.isInteger(depth)) return null;
      if (depth<=swapDepth) swapDepth=0;
      const accounts=(ix.accounts||[]).map(String);
      if (String(ix.programId)===String(PUMP_AMM_PROGRAM_ID) && accounts[0]===poolKey) {
        const side=ix.data && directions.get(Buffer.from(bs58.decode(ix.data)).subarray(0,8).toString("hex"));
        if (++swapCount!==1 || side!==(quoteDelta<0n?"sell":"buy") || excluded.has(accounts[1]) ||
            accounts[3]!==mint || accounts[4]!==wsol || accounts[7]!==vaults[0] || accounts[8]!==vaults[1]) return null;
        swapDepth=depth;
      }
      const info=ix.parsed?.info;
      if (!info) continue;
      for (const [v,address] of vaults.entries()) {
        if (!Object.values(info).includes(address)) continue;
        if (!swapDepth || depth<=swapDepth || !tokenPrograms.has(String(ix.programId)) ||
            !["transfer","transferChecked"].includes(ix.parsed.type)) return null;
        const raw=info.tokenAmount?.amount ?? info.amount;
        if (!/^\d+$/.test(raw)) return null;
        movement[v]+=(info.destination===address?BigInt(raw):0n)-(info.source===address?BigInt(raw):0n);
      }
    }
  }
  if (swapCount!==1 || movement[0]!==baseDelta || movement[1]!==quoteDelta) return null;
  return {signature:tx.transaction.signatures[0],slot:tx.slot,time:tx.blockTime*1000,before,after,baseBefore,baseAfter};
}

// Input is newest first. Stop at a gap or an unverified change rather than
// adding older movements across an unknown change in liquidity.
function netSignal(txs,m,receipts,now) {
  const checkpoint=receipts.reduce((slot,r)=>r.mint===String(m.mint) && r.sourceSignature ?
    Math.max(slot,r.slot||0):slot,0);
  const used=new Set(receipts.flatMap(r=>r.sourceSignatures||[r.sourceSignature]));
  const changes=[];
  for(const tx of txs){
    if(!tx || tx.slot<=checkpoint || used.has(tx.transaction.signatures[0]))break;
    const time=tx.blockTime*1000;
    if(time>now || now-time>=lifetimeMs)break;
    const change=readChange(tx,m,receipts);
    if(!change)break;
    const newer=changes.at(-1);
    if(newer && (change.after!==newer.before || change.baseAfter!==newer.baseBefore))break;
    changes.push(change);
  }
  if(!changes.length)return null;
  const tip=changes[0],oldest=changes.at(-1);
  if(tip.after!==BigInt(m.s.poolQuoteAmount.toString()) || tip.baseAfter!==m.base)return null;
  const delta=tip.after-oldest.before, drained=delta<0n, displacement=drained?-delta:delta;
  const reachesOnePercent=displacement*100n>=oldest.before;
  // Ordinary inventory purchases recognize 0.001% net selling; sales still need 1% net buying.
  if(drained ? displacement*100_000n<oldest.before : !reachesOnePercent)return null;
  if(drained ? tip.baseAfter<=oldest.baseBefore : tip.baseAfter>=oldest.baseBefore)return null;
  return {signature:tip.signature,sourceSignatures:changes.map(c=>c.signature),slot:tip.slot,reachesOnePercent,
    expiresAt:Math.min(...changes.map(c=>c.time))+lifetimeMs,drained,displacement,after:tip.after,baseAfter:tip.baseAfter};
}
async function transaction(rpc,head) {
  const response=await transport(rpc.rpcEndpoint,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({jsonrpc:"2.0",id:1,method:"getTransaction",params:[head.signature,
      {encoding:"jsonParsed",commitment:"finalized",maxSupportedTransactionVersion:1}]})});
  if(!response.ok)throw Error("External swap lookup unavailable");
  const result=await response.json();
  if(result.error)throw Error("External swap lookup failed");
  const tx=result.result;
  return tx?.transaction.signatures[0]===head.signature && tx.slot===head.slot ? tx : null;
}
async function latestSignal(rpc,m,receipts) {
  if(!m.s)return null;
  const page=await rpc.getSignaturesForAddress(m.s.pool.poolQuoteTokenAccount,{limit:maxEntries+1},"finalized");
  const cutoff=Date.now()-observationMs;
  const fresh=[];
  for(const head of page){
    if(!head.blockTime || head.blockTime*1000<=cutoff)break;
    if(!head.err)fresh.push(head);
  }
  if(page.length>maxEntries && page.at(-1).blockTime*1000>cutoff)return null;
  const txs=[];
  for(let i=0;i<fresh.length;i+=4){
    txs.push(...await Promise.all(fresh.slice(i,i+4).map(head=>transaction(rpc,head))));
  }
  return netSignal(txs,m,receipts,Date.now());
}

async function stillCurrent(rpc, m, signal) {
  if (Date.now() >= signal.expiresAt) return false;
  const vaults = [m.s.pool.poolQuoteTokenAccount, m.s.pool.poolBaseTokenAccount];
  const [head, balances] = await Promise.all([
    rpc.getSignaturesForAddress(vaults[0], {limit:1, minContextSlot:signal.slot}, "confirmed"),
    rpc.getMultipleAccountsInfo(vaults, {commitment:"confirmed", minContextSlot:signal.slot})
  ]);
  const amount = a => a?.data.length >= 72 ? a.data.readBigUInt64LE(64) : null;
  return head[0]?.signature === signal.signature && amount(balances[0]) === signal.after &&
    amount(balances[1]) === signal.baseAfter && Date.now() < signal.expiresAt;
}
module.exports = { latestSignal, netSignal, stillCurrent };
