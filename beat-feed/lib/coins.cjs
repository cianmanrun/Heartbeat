const {PublicKey}=require("@solana/web3.js");
const {NATIVE_MINT,unpackMint,getExtensionData,ExtensionType}=require("@solana/spl-token");
const {unpack}=require("@solana/spl-token-metadata");
const {PUMP_SDK,PUMP_FEE_PROGRAM_ID}=require("@pump-fun/pump-sdk");
const {verifyMarket,verifyLock,ruleAddresses}=require("./launch.cjs");
const identity=require("../authority.json");
const pageSize=48;
async function readDailyActivity(coins) {
  try {
    const response = await fetch("https://frontend-api-v3.pump.fun/coins/market-activity/batch", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        addresses: coins.map(coin => coin.mint),
        intervals: ["24h"],
        metrics: ["volumeUSD", "numBuys", "numSells", "priceChangePercent"]
      }),
      signal: AbortSignal.timeout(3500)
    });
    if (response.ok) return await response.json();
  } catch {
    // Keep the verified registry and its on-chain observations available.
  }
  return {};
}
async function list(req,res,redis) {
  const offset=Number(req.query.offset || 0);
  if(!Number.isSafeInteger(offset)||offset<0||offset>1000000) return res.status(400).end();
  const ids=await redis("ZREVRANGE","hz:coins",offset,offset+pageSize);
  const rows=ids.length ? await redis("MGET",...ids.slice(0,pageSize).map(id=>"hz:coin:"+id)) : [];
  res.setHeader("Cache-Control","public, s-maxage=5, stale-while-revalidate=10");
  const coins=rows.filter(Boolean).map(JSON.parse);
  if (req.query.activity === "1" && coins.length) {
    const daily = await readDailyActivity(coins);
    for (const coin of coins) coin.day = daily?.[coin.mint]?.["24h"] ?? null;
    res.setHeader("Cache-Control","public, s-maxage=20, stale-while-revalidate=20");
  }
  return res.json({coins,next:ids.length>pageSize?offset+pageSize:null});
}
async function observe(rpc,redis,mint,official=false) {
  const id=mint.toBase58(), key=(official?"hz:official:market:":"hz:coin:")+id;
  const previous=JSON.parse(await redis("GET",key)||"null");
  if(previous && Date.now()-previous.observedAt<12000) return true;
  const site=await redis("GET","hz:mint:"+id);
  const record=official ? {address:identity.authority} : site ? JSON.parse(site) : JSON.parse(await redis("GET","hz:direct-project:"+id)||"null");
  if(!record) return false;
  const wallet=new PublicKey(record.address);
  const {value,context}=await rpc.getMultipleAccountsInfoAndContext([...ruleAddresses(mint),wallet],"confirmed");
  if(!value[0]) return false;
  if(!official)verifyMarket(value,mint);
  if(official){if(!await require("./official.cjs").validate(rpc,mint))return false;}
  else if(site) verifyLock(value[2],mint,wallet,new PublicKey(identity.buybackReserve));
  else {
    if(!value[2]?.owner.equals(PUMP_FEE_PROGRAM_ID)) throw Error("Invalid fee program");
    const c=PUMP_SDK.decodeSharingConfig(value[2]);
    if(!c.mint.equals(mint)||!c.adminRevoked||c.shareholders.length!==1||!c.shareholders[0].address.equals(wallet)||c.shareholders[0].shareBps!==10000) throw Error("Invalid direct lock");
  }
  const token=unpackMint(mint,value[0],value[0].owner);
  const metadata=getExtensionData(ExtensionType.TokenMetadata,token.tlvData);
  const meta=metadata?unpack(metadata):{};
  const curve=PUMP_SDK.decodeBondingCurve(value[1]);
  const fields=JSON.parse(await redis("GET","hz:coin-info:"+id)||"{}");
  let venue="Bonding curve", base=BigInt(curve.virtualTokenReserves.toString()),quote=BigInt(curve.virtualQuoteReserves.toString());
  let marketFees=curve.creatorFee?.toString()??null;
  if(curve.complete) {
    base=0n;quote=0n;venue="Migrating";
    const {canonicalPumpPoolPda,PUMP_AMM_PROGRAM_ID,PUMP_AMM_SDK}=require("@pump-fun/pump-swap-sdk");
    const poolKey=canonicalPumpPoolPda(mint), poolInfo=await rpc.getAccountInfo(poolKey,"confirmed");
    if(poolInfo?.owner.equals(PUMP_AMM_PROGRAM_ID)) {
      const pool=PUMP_AMM_SDK.decodePool(poolInfo);
      if(marketFees!==null&&pool.creatorFees!=null)marketFees=(BigInt(marketFees)+BigInt(pool.creatorFees.toString())).toString();
      else marketFees=null;
      if(!pool.baseMint.equals(mint)||!pool.quoteMint.equals(NATIVE_MINT)) throw Error("Invalid market");
      const [b,q]=await rpc.getMultipleAccountsInfo([pool.poolBaseTokenAccount,pool.poolQuoteTokenAccount],"confirmed");
      if(b&&q) {base=b.data.readBigUInt64LE(64);quote=q.data.readBigUInt64LE(64)+BigInt(pool.virtualQuoteReserves.toString());venue="PumpSwap";}
    }
  }
  const cap=base>0n&&quote>0n?Number(quote*token.supply/base)/1e9:null;
  const row={mint:id,name:String(meta.name||fields.name||(official?"Hertzline":id.slice(0,8))).slice(0,64),symbol:String(meta.symbol||fields.symbol||(official?"HERTZ":"")).slice(0,16),
    marketFees,supply:token.supply.toString(),initialSupply:curve.tokenTotalSupply.toString(),decimals:token.decimals,
    image:fields.image||null,wallet:record.address,route:official?"Official market":site?"Hertzline launch":"Verified self-launch",venue,cap,walletSol:(value[3]?.lamports||0)/1e9,slot:context.slot};
  // Serialize concurrent observations in Redis. Keep the original listing date and measured data only.
  const lua=`local old=redis.call('GET',KEYS[1])
local row=cjson.decode(ARGV[1]); local now=tonumber(ARGV[2])
local points={}; row.listedAt=now
if old then
 local prior=cjson.decode(old); if prior.slot>=row.slot or now-prior.observedAt<12000 then return 0 end
 row.listedAt=prior.listedAt; for _,p in ipairs(prior.points or {}) do table.insert(points,p) end
end
row.observedAt=now
if row.cap~=cjson.null then table.insert(points,{now,row.cap}) end
while #points>144 do table.remove(points,1) end
row.points=points;redis.call('SET',KEYS[1],cjson.encode(row));if ARGV[3]=='list' then redis.call('ZADD',KEYS[2],'NX',row.listedAt,row.mint) end;return 1`;
  await redis("EVAL",lua,2,key,"hz:coins",JSON.stringify(row),Date.now(),official?"official":"list");
  return true;
}
module.exports={list,observe};
