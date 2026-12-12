const {Connection,PublicKey}=require("@solana/web3.js");
const {PUMP_PROGRAM_ID,bondingCurvePda,pumpIdl}=require("@pump-fun/pump-sdk");
const {PUMP_AMM_PROGRAM_ID,canonicalPumpPoolPda,pumpAmmJson}=require("@pump-fun/pump-swap-sdk");
const {BorshEventCoder}=require("@coral-xyz/anchor");
const operator=require("../authority.json").authority;
const programs=new Map([[PUMP_PROGRAM_ID.toString(),new BorshEventCoder(pumpIdl)],[PUMP_AMM_PROGRAM_ID.toString(),new BorshEventCoder(pumpAmmJson)]]);
const number=v=>Number(v?.toString()||0);
function parseTrades(tx,mint,pool) {
  if(!tx?.meta||tx.meta.err)return [];
  const logs=tx.meta.logMessages;
  if(!logs||logs.some(l=>l.includes("Log truncated")))throw Error("Incomplete program logs");
  const signed=tx.transaction.message.accountKeys.some(a=>a.signer&&a.pubkey.toString()===operator);
  const stack=[],trades=[];
  for(const line of logs) {
    const invoke=/^Program (\w+) invoke \[(\d+)\]/.exec(line);
    if(invoke){stack.length=Number(invoke[2])-1;stack.push(invoke[1]);continue;}
    if(/^Program \w+ (?:success|failed)/.test(line)){stack.pop();continue;}
    const coder=programs.get(stack.at(-1));
    if(!coder||!line.startsWith("Program data: "))continue;
    const event=coder.decode(line.slice(14));
    if(!event)continue;
    const d=event.data,curve=event.name==="TradeEvent";
    if(curve ? d.mint.toString()!==mint : !["BuyEvent","SellEvent"].includes(event.name)||d.pool.toString()!==pool)continue;
    const buy=curve?d.is_buy:event.name==="BuyEvent";
    const quote=curve?(number(d.sol_amount)||number(d.quote_amount)):number(buy?d.quote_amount_in:d.quote_amount_out);
    const tokens=number(curve?d.token_amount:buy?d.base_amount_out:d.base_amount_in);
    if(!(tokens>0&&quote>0))continue;
    trades.push({time:tx.blockTime*1000,buy,sol:quote/1e9,rawTokens:tokens,creatorFee:number(curve?d.creator_fee:d.coin_creator_fee)/1e9,
      wallet:d.user.toString(),signature:tx.transaction.signatures[0],operator:signed});
  }
  return trades;
}
async function load(rpc,row,redis) {
  const mint=new PublicKey(row.mint),pool=canonicalPumpPoolPda(mint);
  const targets=[bondingCurvePda(mint)];
  if(row.venue!=="Bonding curve")targets.push(pool);
  const pages=await Promise.all(targets.map(a=>rpc.getSignaturesForAddress(a,{limit:16},"confirmed")));
  const sigs=[...new Map(pages.flat().filter(s=>!s.err).map(s=>[s.signature,s])).values()].sort((a,b)=>b.slot-a.slot).slice(0,16);
  const head=sigs.map(s=>s.signature).join("/");
  const key="hz:recent-swaps:"+row.mint;
  const cached=JSON.parse(await redis("GET",key)||"null");
  if(cached?.head===head)return cached.trades;
  const trades=[];
  for(let i=0;i<sigs.length;i+=3) {
    const batch=await Promise.all(sigs.slice(i,i+3).map(async s=>{
      const response=await fetch(rpc.rpcEndpoint,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({jsonrpc:"2.0",id:1,method:"getTransaction",params:[s.signature,{encoding:"jsonParsed",maxSupportedTransactionVersion:1,commitment:"confirmed"}]}),
        signal:AbortSignal.timeout(8000)});
      if(!response.ok)throw Error("Transaction service unavailable");
      return (await response.json()).result;
    }));
    if(batch.some(t=>!t))throw Error("Transaction unavailable");
    for(const tx of batch)trades.push(...parseTrades(tx,row.mint,pool.toString()));
  }
  trades.sort((a,b)=>b.time-a.time);
  await redis("SET",key,JSON.stringify({head,trades}),"EX",3600);
  return trades;
}
module.exports=async function terminal(req,res,redis) {
  const id=req.query.mint;
  if(typeof id!=="string"||!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(id))return res.status(400).json({error:"Invalid mint"});
  const row=JSON.parse(await redis("GET","hz:coin:"+id)||"null");
  if(!row)return res.status(404).json({error:"Launch not found"});
  const rpc=new Connection(process.env.SOLANA_RPC_URL,{commitment:"confirmed",disableRetryOnRateLimit:true});
  let trades;
  try{trades=await load(rpc,row,redis);}catch{trades=null;}
  res.setHeader("Cache-Control","public, s-maxage=15, stale-while-revalidate=20");
  return res.json({coin:row,trades});
};
module.exports.parseTrades=parseTrades;
