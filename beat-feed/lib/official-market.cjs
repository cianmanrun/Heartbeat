const {PublicKey,Connection}=require("@solana/web3.js");
const {bondingCurvePda,feeSharingConfigPda}=require("@pump-fun/pump-sdk");
const {canonicalPumpPoolPda}=require("@pump-fun/pump-swap-sdk");
const {parseTrades}=require("./terminal.cjs");
const {authority}=require("../authority.json");
const chain="solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
const native="So11111111111111111111111111111111111111112";
const address=s=>typeof s==="string"&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
const sortTrades=(a,b)=>b.time-a.time||b.slot-a.slot||b.index-a.index||b.event-a.event;
async function solUsd(redis){
  const key="hz:quote:sol-usd:1";
  const cached=await redis("GET",key);
  if(cached!==null)return Number(cached)||null;
  try{
    const response=await fetch("https://api.coinbase.com/v2/prices/SOL-USD/spot",{signal:AbortSignal.timeout(1800)});
    if(!response.ok)throw Error("Spot quote unavailable");
    const {data}=await response.json(),price=Number(data?.amount);
    if(data?.base!=="SOL"||data.currency!=="USD"||!Number.isFinite(price)||price<=0)throw Error("Invalid quote");
    await redis("SET",key,String(price),"EX",30);
    return price;
  }catch{
    await redis("SET",key,"0","NX","EX",5);
    return null;
  }
}
async function tape(rpc,redis,mint){
  const id=mint.toString(),key="hz:official:tape:1:"+id;
  const cache=JSON.parse(await redis("GET",key)||"null");
  if(cache&&Date.now()-cache.checkedAt<900)return cache;
  const pool=canonicalPumpPoolPda(mint).toString(),curve=bondingCurvePda(mint).toString();
  const byKey=new Map((cache?.trades||[]).map(t=>[t.key,t]));
  let usd=null;
  try{
    const r=await fetch("https://frontend-api-v3.pump.fun/trades/"+chain+"/"+id+"?limit=100",{signal:AbortSignal.timeout(4000)});
    if(!r.ok)throw Error("Trade index unavailable");
    const j=await r.json();if(!Array.isArray(j.trades))throw Error("Invalid trade index");
    for(const t of j.trades){
      if(t.kind!=="swap"||!["buy","sell"].includes(t.side)||t.pool?.chainId!==chain||
         ![pool,curve].includes(t.pool.address)||![native,PublicKey.default.toString()].includes(t.quote?.id))continue;
      const amount=Number(t.baseAmount?.raw)/10**t.baseAmount?.decimals,sol=Number(t.quoteAmount?.raw)/10**t.quoteAmount?.decimals;
      if(!Number.isFinite(sol)||!Number.isFinite(amount)||!(sol>0&&amount>0&&t.blockTimeMs>0)||!address(t.trader?.address)||!/^\w{80,90}$/.test(t.txId))continue;
      const k=t.txId+"/"+t.eventIndex+"/"+(t.legIndex||0);
      byKey.set(k,{key:k,time:t.blockTimeMs,slot:Number(t.blockId),index:t.txIndex,event:t.eventIndex,hash:t.txId,
        wallet:t.trader.address,buy:t.side==="buy",amount,sol,price:sol/amount,operator:t.trader.address===authority});
    }
    const quoted=j.trades.find(t=>t.quote?.id===native&&Number(t.quotePriceUsd)>0);
    if(quoted)usd=Number(quoted.quotePriceUsd);
    if(!byKey.size)throw Error("Awaiting indexed swaps");
  }catch(err){
    if(cache?.trades?.length)return {...cache,delayed:true};
    // Cold-start fallback reads verified market swaps from Solana.
    const info=await rpc.getAccountInfo(canonicalPumpPoolPda(mint));
    const sigs=await rpc.getSignaturesForAddress(new PublicKey(info?pool:curve),{limit:14},"confirmed");
    const decoded=await Promise.allSettled(sigs.filter(s=>!s.err).map(async s=>{
      const tx=await rpc.getParsedTransaction(s.signature,{maxSupportedTransactionVersion:0});
      if(!tx)throw Error("Unconfirmed swap data");
      parseTrades(tx,id,pool).forEach((t,i)=>byKey.set(s.signature+"/"+i,{key:s.signature+"/"+i,time:t.time,
        slot:s.slot,index:0,event:i,hash:t.signature,wallet:t.wallet,buy:t.buy,rawTokens:t.rawTokens,sol:t.sol,operator:t.operator,action:t.action}));
    }));
    if(!byKey.size&&decoded.some(r=>r.status==="rejected"))throw err;
  }
  const data={mint:id,trades:[...byKey.values()].sort(sortTrades).slice(0,360),usd,checkedAt:Date.now()};
  if(byKey.size)await redis("SET",key,JSON.stringify(data),"EX",86400);
  return data;
}

// Each cursor advances only after every finalized transaction on its page was decoded.
// An atomic compare-and-set keeps concurrent readers from double counting a page.
async function history(rpc,redis,mint,kind){
  const pool=canonicalPumpPoolPda(mint),curve=bondingCurvePda(mint);
  const account=kind==="mm"?new PublicKey(authority):kind==="curve"?curve:pool;
  const key="hz:official:history:"+(kind==="mm"?"2":"1")+":"+mint+":"+kind;
  const old=await redis("GET",key);
  const state=old?JSON.parse(old):{sum:"0",head:null,before:null,target:null,complete:false,checked:0,actions:[]};
  if(Date.now()-state.checked<(state.complete?12000:3500))return state;
  try{
    const page=await rpc.getSignaturesForAddress(account,{limit:8,...(state.before?{before:state.before}:{}),...(state.head?{until:state.head}:{})},"finalized");
    const next={...state,target:state.target||page[0]?.signature,actions:[...state.actions]};
    let sum=BigInt(state.sum);
    const sigs=page.filter(s=>!s.err);
    const txs=await Promise.all(sigs.map(s=>rpc.getParsedTransaction(s.signature,{maxSupportedTransactionVersion:0,commitment:"finalized"})));
    for(const tx of txs){
      if(!tx)throw Error("Transaction not yet available");
      const events=[];
      for(const t of parseTrades(tx,mint.toString(),pool.toString(),events)){
        if(kind==="mm"&&t.operator){sum+=BigInt(t.quoteLamports);next.actions.push({hash:t.signature,time:t.time,action:t.action||(t.buy?"buy":"sell"),sol:t.sol,rawTokens:t.rawTokens,buy:t.buy,slot:tx.slot,operator:true});}
        else if(kind===t.venue)sum+=BigInt(t.feeLamports);
      }
      if(kind==="mm")for(const e of events.filter(e=>e.operator&&e.type==="burn"))next.actions.push({hash:e.signature,time:e.time,action:"burn",rawTokens:e.rawTokens,operator:true});
    }
    next.sum=String(sum);next.actions=next.actions.sort((a,b)=>b.time-a.time).slice(0,120);
    if(page.length<8){
      next.head=next.target||state.head;next.before=null;next.target=null;next.complete=true;
    }else next.before=page.at(-1).signature;
    next.checked=Date.now();
    const lua="local v=redis.call('GET',KEYS[1]); if (v or '')~=ARGV[1] then return v end; redis.call('SET',KEYS[1],ARGV[2]); return ARGV[2]";
    return JSON.parse(await redis("EVAL",lua,1,key,old||"",JSON.stringify(next)));
  }catch{return state;}
}
// Pump returns whole-coin totals and shareholder totals side by side.
async function indexedFees(redis,mint){
  const id=mint.toString(),pda=feeSharingConfigPda(mint).toString();
  const key="hz:mint-earned:v1:"+id;
  const previous=JSON.parse(await redis("GET",key)||"null");
  if(previous&&Date.now()-previous.checked<12000)return previous.raw;
  async function get(path){
    const r=await fetch("https://frontend-api-v3.pump.fun/fees/"+path,{signal:AbortSignal.timeout(3500)});
    if(!r.ok)throw Error("Fee index unavailable");return r.json();
  }
  try{
    let owner=previous?.owner,cursor=previous?.cursor||"";
    if(!owner){
      const data=await get("coin/"+chain+"/"+id);
      if(data.coin?.address!==id||data.coin?.chainId!==chain||data.sharing?.configAddress!==pda)return null;
      owner=data.sharing.shareholders?.find(s=>address(s.address))?.address;if(!owner)return null;
    }
    for(let page=0;page<12;page++){
      const list=await get("shareholder/"+owner+(cursor?"?cursor="+encodeURIComponent(cursor):""));
      const row=list.coins?.find(r=>r.coin?.address===id&&r.coin.chainId===chain&&r.configAddress===pda);
      if(row){
        const sol=row.totalEarned?.find(x=>x.quote?.chainId===chain&&x.quote.address===native);
        if(sol?.amount?.decimals!==9||!/^\d+$/.test(sol.amount.raw))throw Error("No SOL fee total");
        const entry={raw:sol.amount.raw,checked:Date.now(),owner,cursor};
        await redis("SET",key,JSON.stringify(entry),"EX",86400);
        return entry.raw;
      }
      const next=list.nextCursor;
      if(!next||cursor===next)break;
      cursor=next;
    }
    if(previous)await redis("DEL",key);
    return null;
  }catch{return previous?.raw??null;}
}
module.exports=async function market(req,res,redis){
  const id=req.query.mint;
  if(!address(id)||(await require("./official.cjs").read(redis)).officialMint!==id)return res.status(404).json({error:"Mint is not selected"});
  const mint=new PublicKey(id),rpc=new Connection(process.env.SOLANA_RPC_URL,{commitment:"confirmed",disableRetryOnRateLimit:true});
  res.setHeader("Cache-Control","public, max-age=0, must-revalidate");
  res.setHeader("Vercel-CDN-Cache-Control",req.query.action==="official-tape"?"public, s-maxage=1, must-revalidate":"public, s-maxage=2, must-revalidate");
  if(req.query.action==="official-tape"){
    const [data,stored]=await Promise.all([tape(rpc,redis,mint),redis("GET","hz:official:market:"+id)]);
    const c=stored&&JSON.parse(stored);
    return res.json({...data,usd:data.usd||await solUsd(redis),coin:c?{mint:id,symbol:c.symbol,supply:c.supply,decimals:c.decimals}:null});
  }
  return res.json(await metrics(rpc,redis,mint));
};
async function metrics(rpc,redis,mint){
  const id=mint.toString();
  const [,indexed,mm,status,activeRaw]=await Promise.all([
    require("./coins.cjs").observe(rpc,redis,mint,true),indexedFees(redis,mint),history(rpc,redis,mint,"mm"),
    redis("GET","hz:executor:latest"),redis("GET","hz:executor:active")]);
  const coin=JSON.parse(await redis("GET","hz:official:market:"+id)||"null");if(!coin)throw Error("Waiting for market");
  let fees=indexed,feesScope=fees===null?"indexing":"lifetime";
  if(fees===null){
    const [a,b]=await Promise.all(["curve","pool"].map(kind=>history(rpc,redis,mint,kind)));
    if(a.checked||b.checked){
      fees=String(BigInt(a.sum)+BigInt(b.sum));
      if(a.complete&&b.complete)feesScope="lifetime";
    }
  }
  const job=JSON.parse(status||"null");
  const sources=new Map((job?.officialMint===id?job.marketSources||[]:[]).map(r=>[r.signature,r.source]));
  const active=JSON.parse(activeRaw||"null"),current=job?.officialMint===id;
  const scanning=!!active && active.id!==job?.scanId && active.at>=(job?.checkedAt||0) && Date.now()-active.at<480000;
  return {mint:id,coin,fees,scanning,scanStartedAt:scanning?active.at:null,
    decision:current?job.decision:null,pending:current?job.pending:null,budget:current?job.budget:null,
    feesScope,checkedAt:job?.officialMint===id?job.checkedAt:null,volume:mm.complete?mm.sum:null,actions:mm.actions.map(a=>({...a,source:sources.get(a.hash)})),
    nextCheckAt:job?.officialMint===id?job.nextCheckAt??null:null,
    mmState:job?.officialMint===id&&Date.now()-job.checkedAt<900000?job.officialState:null};
}
module.exports.indexedFees=indexedFees;
module.exports.initialSnapshot=async function initialSnapshot(rpc,redis,mint){
  const [trades,stats]=await Promise.all([tape(rpc,redis,mint),metrics(rpc,redis,mint)]);
  const {symbol,supply,initialSupply,decimals,mint:id}=stats.coin;
  return {mint:id,at:Date.now(),metrics:{...stats,coin:{mint:id,symbol,supply,initialSupply,decimals}},
    tape:{mint:id,trades:trades.trades.slice(0,32),usd:trades.usd||await solUsd(redis),delayed:!!trades.delayed}};
};
