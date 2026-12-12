const {Connection,PublicKey,SystemProgram}=require("@solana/web3.js");
const {canonicalPumpPoolPda}=require("@pump-fun/pump-swap-sdk");
const {createHash}=require("node:crypto");
const {parseTrades}=require("./terminal.cjs");
const {authority,buybackReserve}=require("../authority.json");
const rpc=()=>new Connection(process.env.SOLANA_RPC_URL,"finalized");
const validSig=s=>typeof s==="string"&&/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(s);
function balanceChange(tx,address){
  const i=tx.transaction.message.accountKeys.findIndex(k=>String(k.pubkey)===address);
  return i<0?0:tx.meta.postBalances[i]-tx.meta.preBalances[i];
}
async function confirmed(connection,signature){
  const tx=await connection.getParsedTransaction(signature,{commitment:"finalized",maxSupportedTransactionVersion:0});
  if(!tx||tx.meta?.err||!tx.meta||tx.transaction.signatures[0]!==signature)throw Error("Receipt unavailable");
  return tx;
}
async function receipt(req,res,redis){
  const id=new PublicKey(req.query.mint).toString(),sig=req.query.signature;
  if(!validSig(sig))return res.status(400).end();
  if((await require("./official.cjs").read(redis)).officialMint!==id)return res.status(404).end();
  const journal=JSON.parse(await redis("HGET","hz:journal:"+id,sig)||"null");
  const tx=await confirmed(rpc(),sig),events=[];
  const trades=parseTrades(tx,id,canonicalPumpPoolPda(new PublicKey(id)).toString(),events);
  if(!journal && !tx.transaction.message.accountKeys.some(k=>k.signer&&String(k.pubkey)===authority))return res.status(404).end();
  const receiptOwner=trades.find(t=>t.operator)?.wallet||events.find(e=>e.operator)?.wallet;
  if(!receiptOwner)return res.status(404).end();
  const balances=rows=>(rows||[]).filter(t=>t.owner===receiptOwner&&t.mint===id)
    .reduce((a,t)=>a+BigInt(t.uiTokenAmount.amount),0n);
  const before=balances(tx.meta.preTokenBalances),after=balances(tx.meta.postTokenBalances);
  const burned=events.filter(e=>e.operator&&e.type==="burn").reduce((a,e)=>a+BigInt(e.rawTokens),0n);
  const own=trades.filter(t=>t.operator);
  const reserved=journal?.kind==="official_buy"?journal.burnLedger:null;
  let matched=null;
  if(reserved && journal){
    // Attribute earmarks FIFO across finalized inventory burns; older buys participate too.
    const ids=await redis("ZRANGE","hz:journal-order:"+id,0,-1);
    const records=ids.length?await redis("HMGET","hz:journal:"+id,...ids):[];
    let queue=0n,outstanding=null;
    for(const raw of records){
      const r=JSON.parse(raw),delta=BigInt(r.burnLedger||0);
      if(delta>0n){queue+=delta;if(r.signature===sig)outstanding=queue;}
      else if(delta<0n){queue+=delta;if(outstanding!==null){outstanding+=delta;if(outstanding<=0n){matched=r.signature;break;}}}
    }
  }
  return res.json({signature:sig,slot:tx.slot,time:tx.blockTime*1000,kind:journal?.kind||own[0]?.action||"burn",
    before:String(before),after:String(after),burned:String(burned),reserved,settledBurn:matched,
    tokens:own.length?String(own.reduce((a,t)=>a+BigInt(t.rawTokens),0n)):null,
    sol:own.length?own.reduce((a,t)=>a+t.sol,0):null});
}
async function project(req,res,redis){
  const mint=new PublicKey(req.query.mint),id=mint.toString();
  const coin=JSON.parse(await redis("GET","hz:coin:"+id)||"null");
  if(!coin)return res.status(404).end();
  const connection=rpc();
  let lpAddress=coin.wallet;
  if(coin.route==="Verified self-launch"){
    const seed=createHash("sha256").update("Hertzline/settled/v1/"+id).digest("hex").slice(0,32);
    lpAddress=(await PublicKey.createWithSeed(new PublicKey(authority),seed,SystemProgram.programId)).toString();
  }
  const ids=await redis("ZRANGE","hz:journal-order:"+id,0,-1);
  const records=(ids.length?await redis("HMGET","hz:journal:"+id,...ids):[]).map(JSON.parse)
    .filter(r=>["liquidity","fee_distribution","fee_split"].includes(r.kind));
  const cache="hz:settlement:v1:"+id;
  const stored=records.length?await redis("HMGET",cache,...records.map(r=>r.signature)):[];
  const missing=records.map((_,i)=>i).filter(i=>!stored[i]).slice(0,6);
  await Promise.all(missing.map(async i=>{
    const r=records[i];
    try{
      const tx=await confirmed(connection,r.signature);
      const row={signature:r.signature,slot:tx.slot,kind:r.kind,time:tx.blockTime*1000};
      if(r.kind==="liquidity"){
        const events=[];
        parseTrades(tx,id,canonicalPumpPoolPda(mint).toString(),events);
        const deposit=events.find(e=>e.type==="liquidity");
        if(!deposit)return;
        row.poolSOL=deposit.quote;row.poolTokens=deposit.base;row.lpTokens=deposit.lp;
      }else{
        row.reserveSOL=Math.max(0,balanceChange(tx,buybackReserve));
        if(r.kind==="fee_distribution")row.distributed=Math.max(0,balanceChange(tx,coin.wallet))+row.reserveSOL;
      }
      stored[i]=JSON.stringify(row);await redis("HSET",cache,r.signature,stored[i]);
    }catch{/* An unresolved signature remains eligible on the next request. */}
  }));
  const rows=stored.filter(Boolean).map(JSON.parse);
  const totals={distributed:0,reserveSOL:0,poolSOL:0n,poolTokens:0n};
  for(const r of rows){totals.distributed+=r.distributed||0;totals.reserveSOL+=r.reserveSOL||0;
    totals.poolSOL+=BigInt(r.poolSOL||0);totals.poolTokens+=BigInt(r.poolTokens||0);}
  const [balance,earned,rawStatus]=await Promise.all([connection.getBalance(new PublicKey(lpAddress),"finalized"),
    require("./official-market.cjs").indexedFees(redis,mint).catch(()=>null),redis("GET","hz:executor:latest")]);
  const job=JSON.parse(rawStatus||"null");
  const phase=job?.projects?.[id];
  const waitReason=phase==="budget_limit"?(job?.budget?.count>=12?"Rolling project and reserve transaction allowance reached":"Order exceeds available rolling project and reserve amount"):null;
  const offset=Number(req.query.offset||0);
  if(!Number.isSafeInteger(offset)||offset<0)return res.status(400).end();
  const history=records.map((r,i)=>stored[i]?JSON.parse(stored[i]):{...r,indexing:true}).reverse();
  return res.json({mint:id,lpAddress,projectState:phase||null,waitReason,projectsCheckedAt:job?.projectsCheckedAt||null,asOf:Date.now(),from:records[0]?.time||null,earned,balance,
    totals:{...totals,poolSOL:String(totals.poolSOL),poolTokens:String(totals.poolTokens)},
    indexed:rows.length,count:records.length,rows:history.slice(offset,offset+24),next:offset+24<history.length?offset+24:null});
}
module.exports={receipt,project};
