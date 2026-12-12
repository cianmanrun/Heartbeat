const bs58 = require("bs58").default;
const { NATIVE_MINT } = require("@solana/spl-token");
const { PUMP_AMM_PROGRAM_ID, pumpAmmJson } = require("@pump-fun/pump-swap-sdk");
const { transport } = require("./network.cjs");
const identity = require("../beat-feed/authority.json");

const lifetimeMs = 90000;
const directions = new Map(pumpAmmJson.instructions
  .filter(ix => ["buy", "buy_exact_quote_in", "sell"].includes(ix.name))
  .map(ix => [Buffer.from(ix.discriminator).toString("hex"), ix.name === "sell" ? "sell" : "buy"]));

function signalFromSwap(tx, m, receipts, now) {
  if (!tx?.meta || tx.meta.err || !Number.isSafeInteger(tx.blockTime)) return null;
  const time = tx.blockTime * 1000;
  if (now < time || now >= time + lifetimeMs) return null;
  const message = tx.transaction.message;
  const signature = tx.transaction.signatures[0];
  if (receipts.some(r => r.sourceSignature === signature)) return null;
  const pool = m.s.pool;
  const excluded = new Set([identity.authority, identity.buybackReserve, pool.coinCreator.toString(),
    pool.creator.toString(), ...receipts.map(r => r.owner).filter(Boolean)]);
  const signers = message.accountKeys.filter(key => key.signer).map(key => key.pubkey.toString());
  if (signers.some(key => excluded.has(key))) return null;

  // Attribute both vault deltas to one direct swap only. A router, LP deposit
  // or a second instruction moving vault funds makes the cause ambiguous.
  const quoteVault = pool.poolQuoteTokenAccount.toString();
  const baseVault = pool.poolBaseTokenAccount.toString();
  const touchesVault = value => value === quoteVault || value === baseVault;
  const touching = message.instructions.filter(ix => ix.accounts?.some(a => touchesVault(a.toString())) ||
    Object.values(ix.parsed?.info || {}).some(touchesVault));
  if (touching.length !== 1) return null;
  const ix = touching[0];
  if (String(ix.programId) !== PUMP_AMM_PROGRAM_ID.toString() || !ix.data) return null;
  const accounts = ix.accounts.map(a => a.toString());
  if (accounts[0] !== m.s.poolKey.toString() || !signers.includes(accounts[1]) ||
      accounts[3] !== m.mint.toString() || accounts[4] !== NATIVE_MINT.toString() ||
      accounts[7] !== baseVault || accounts[8] !== quoteVault) return null;
  const side = directions.get(Buffer.from(bs58.decode(ix.data)).subarray(0, 8).toString("hex"));
  if (!side) return null;
  const keys = message.accountKeys.map(key => key.pubkey.toString());
  function balance(list, vault, mint) {
    const item = list?.find(b => keys[b.accountIndex] === vault && b.mint === mint && b.owner === accounts[0]);
    return item ? BigInt(item.uiTokenAmount.amount) : null;
  }
  const before = balance(tx.meta.preTokenBalances, quoteVault, accounts[4]);
  const after = balance(tx.meta.postTokenBalances, quoteVault, accounts[4]);
  const baseBefore = balance(tx.meta.preTokenBalances, baseVault, accounts[3]);
  const baseAfter = balance(tx.meta.postTokenBalances, baseVault, accounts[3]);
  if ([before, after, baseBefore, baseAfter].includes(null) || before <= 0n ||
      after !== BigInt(m.s.poolQuoteAmount.toString()) || baseAfter !== m.base) return null;
  const drained = side === "sell";
  const displacement = drained ? before - after : after - before;
  if (displacement <= 0n || displacement * 100n < before ||
      (drained ? baseAfter <= baseBefore : baseAfter >= baseBefore)) return null;
  return { signature, slot: tx.slot, expiresAt: time + lifetimeMs, drained, displacement, after, baseAfter };
}

async function latestSignal(rpc, m, receipts) {
  if (!m.s) return null;
  const [head] = await rpc.getSignaturesForAddress(m.s.pool.poolQuoteTokenAccount, {limit: 1}, "finalized");
  if (!head || head.err || !head.blockTime || Date.now() - head.blockTime * 1000 >= lifetimeMs ||
      receipts.some(r => r.sourceSignature === head.signature)) return null;
  // The pinned web3.js parser only recognizes legacy and v0 responses.
  const response = await transport(rpc.rpcEndpoint, {method:"POST", headers:{"Content-Type":"application/json"},
    body:JSON.stringify({jsonrpc:"2.0", id:1, method:"getTransaction", params:[head.signature,
      {encoding:"jsonParsed", commitment:"finalized", maxSupportedTransactionVersion:1}]})});
  if (!response.ok) throw Error("External swap lookup unavailable");
  const result = await response.json();
  if (result.error) throw Error("External swap lookup failed");
  const tx = result.result;
  if (tx?.transaction.signatures[0] !== head.signature || tx.slot !== head.slot) return null;
  return signalFromSwap(tx, m, receipts, Date.now());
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
module.exports = { latestSignal, signalFromSwap, stillCurrent };
