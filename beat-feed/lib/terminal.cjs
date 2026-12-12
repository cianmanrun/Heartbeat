const {Connection,PublicKey}=require("@solana/web3.js");
const {PUMP_PROGRAM_ID,bondingCurvePda,pumpIdl}=require("@pump-fun/pump-sdk");
const {PUMP_AMM_PROGRAM_ID,canonicalPumpPoolPda,pumpAmmJson}=require("@pump-fun/pump-swap-sdk");
const {BorshEventCoder}=require("@coral-xyz/anchor");
const operator=require("../authority.json").authority;
const programs=new Map([[PUMP_PROGRAM_ID.toString(),new BorshEventCoder(pumpIdl)],[PUMP_AMM_PROGRAM_ID.toString(),new BorshEventCoder(pumpAmmJson)]]);
const number=v=>Number(v?.toString()||0);
function parseTrades(tx,mint,pool,events=[]) {
  if(!tx?.meta||tx.meta.err)return [];
  let logs=tx.meta.logMessages;
  if(!logs||logs.some(l=>l.includes("Log truncated"))){
    if(!Array.isArray(tx.meta.innerInstructions))throw Error("Incomplete transaction history");
    logs=[];
    const {utils}=require("@coral-xyz/anchor");
    for(const ix of tx.meta.innerInstructions.flatMap(g=>g.instructions)){
      const program=ix.programId.toString();
      if(!programs.has(program)||typeof ix.data!=="string")continue;
      const bytes=Buffer.from(utils.bytes.bs58.decode(ix.data));
      if(bytes.subarray(0,8).toString("hex")==="e445a52e51cb9a1d"){
        logs.push("Program "+program+" invoke [1]","Program data: "+bytes.subarray(8).toString("base64"),"Program "+program+" success");
      }
    }
    if(!logs.length)throw Error("Incomplete program events");
  }
  const signers=new Set(tx.transaction.message.accountKeys.filter(a=>a.signer).map(a=>a.pubkey.toString()));
  const signed=signers.has(operator);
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
    if(event.name==="CreateEvent" && d.mint?.toString()===mint)
      events.push({type:"launch",time:tx.blockTime*1000,signature:tx.transaction.signatures[0],operator:false});
    if(event.name==="DepositEvent" && signed && d.pool?.toString()===pool)
      events.push({type:"liquidity",quote:String(d.quote_amount_in),base:String(d.base_amount_in),lp:String(d.lp_token_amount_out),time:tx.blockTime*1000,signature:tx.transaction.signatures[0],operator:true});
    if(curve ? d.mint.toString()!==mint : !["BuyEvent","SellEvent"].includes(event.name)||d.pool.toString()!==pool)continue;
    const buy=curve?d.is_buy:event.name==="BuyEvent";
    const quote=curve?(number(d.sol_amount)||number(d.quote_amount)):number(buy?d.quote_amount_in:d.quote_amount_out);
    const tokens=number(curve?d.token_amount:buy?d.base_amount_out:d.base_amount_in);
    if(!(tokens>0&&quote>0))continue;
    trades.push({time:tx.blockTime*1000,buy,sol:quote/1e9,rawTokens:tokens,creatorFee:number(curve?d.creator_fee:d.coin_creator_fee)/1e9,
      venue:curve?"curve":"pool",feeLamports:(curve?d.creator_fee:d.coin_creator_fee)?.toString()||"0",quoteLamports:String(quote),wallet:d.user.toString(),signature:tx.transaction.signatures[0],operator:signed&&signers.has(d.user.toString())});
  }
  const instructions=tx.transaction.message.instructions.concat((tx.meta.innerInstructions||[]).flatMap(group=>group.instructions));
  const burns=[];
  for(const ix of instructions) {
    const p=ix.parsed;
    if(["spl-token","spl-token-2022"].includes(ix.program) && ["burn","burnChecked"].includes(p?.type) && p.info?.mint===mint)
      burns.push({type:"burn",time:tx.blockTime*1000,signature:tx.transaction.signatures[0],
        wallet:p.info.authority||p.info.multisigAuthority||"",rawTokens:String(p.info.tokenAmount?.amount??p.info.amount),
        operator:signed&&signers.has(p.info.authority)});
  }
  const memo=tx.transaction.message.instructions.find(ix=>ix.programId?.toString()==="MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"&&typeof ix.parsed==="string"&&ix.parsed.startsWith("Hertzline/v1/"));
  const tag=memo?.parsed.split("/");
  const own=trades.filter(t=>t.operator&&t.wallet===operator);
  if(tag?.length===4&&tag[3]===mint&&own.length===1){
    const t=own[0],action=tag[2];
    if((t.buy&&(action==="buy"||(action==="support"&&burns.some(b=>b.operator))))||
       (!t.buy&&(action==="step"||action==="return")))t.action=action;
  }
  events.push(...burns);
  return trades;
}
async function load(rpc,row,redis) {
  const mint=new PublicKey(row.mint),pool=canonicalPumpPoolPda(mint);
  const targets=[bondingCurvePda(mint),mint];
  if(row.venue!=="Bonding curve")targets.push(pool);
  const pages=await Promise.all(targets.map(a=>rpc.getSignaturesForAddress(a,{limit:16},"confirmed")));
  const sigs=[...new Map(pages.flat().filter(s=>!s.err).map(s=>[s.signature,s])).values()].sort((a,b)=>b.slot-a.slot).slice(0,16);
  const head=sigs.map(s=>s.signature).join("/");
  const key="hz:recent-market-events:v2:"+row.mint;
  const cached=JSON.parse(await redis("GET",key)||"null");
  if(cached?.head===head)return cached;
  const trades=[],events=[];
  for(let i=0;i<sigs.length;i+=3) {
    const batch=await Promise.all(sigs.slice(i,i+3).map(async s=>{
      const response=await fetch(rpc.rpcEndpoint,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({jsonrpc:"2.0",id:1,method:"getTransaction",params:[s.signature,{encoding:"jsonParsed",maxSupportedTransactionVersion:1,commitment:"confirmed"}]}),
        signal:AbortSignal.timeout(8000)});
      if(!response.ok)throw Error("Transaction service unavailable");
      return (await response.json()).result;
    }));
    if(batch.some(t=>!t))throw Error("Transaction unavailable");
    for(const tx of batch)trades.push(...parseTrades(tx,row.mint,pool.toString(),events));
  }
  trades.sort((a,b)=>b.time-a.time);
  const launchKey="hz:launch-event:"+row.mint;
  const launch=events.find(e=>e.type==="launch");
  if(launch)await redis("SET",launchKey,JSON.stringify(launch),"NX");
  else {const saved=await redis("GET",launchKey);if(saved)events.push(JSON.parse(saved));}
  const result={head,trades,events};
  await redis("SET",key,JSON.stringify(result),"EX",3600);
  return result;
}
module.exports=async function terminal(req,res,redis) {
  const id=req.query.mint;
  if(typeof id!=="string"||!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(id))return res.status(400).json({error:"Invalid mint"});
  const rpc=new Connection(process.env.SOLANA_RPC_URL,{commitment:"confirmed",disableRetryOnRateLimit:true});
  const official=req.query.official==="1";
  if(official){
    if((await require("./official.cjs").read(redis)).officialMint!==id)return res.status(404).json({error:"Official mint mismatch"});
    await require("./coins.cjs").observe(rpc,redis,new PublicKey(id),true);
  }
  const row=JSON.parse(await redis("GET",(official?"hz:official:market:":"hz:coin:")+id)||"null");
  if(!row)return res.status(404).json({error:"Launch not found"});
  let market;
  try{market=await load(rpc,row,redis);}catch{market={trades:null,events:[]};}
  res.setHeader("Cache-Control","public, s-maxage=15, stale-while-revalidate=20");
  return res.json({coin:row,trades:market.trades,events:market.events});
};
module.exports.parseTrades=parseTrades;
