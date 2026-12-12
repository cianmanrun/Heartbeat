const crypto = require("node:crypto");
const { Connection, Keypair, PublicKey, SystemProgram } = require("@solana/web3.js");
const { PUMP_SDK, PUMP_FEE_PROGRAM_ID } = require("@pump-fun/pump-sdk");
const { prepare, verifyLock, verifyMarket, ruleAddresses } = require("../lib/launch.cjs");

const env = process.env;
const identity = require("../authority.json");
const chain = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
const allowedOrigins = new Set(["https://cianmanrun.github.io", "https://hertzline.xyz"]);
const missing = () => ["HERTZ_MINT_SEED",
  "KV_REST_API_URL", "KV_REST_API_TOKEN", "SOLANA_RPC_URL", "HERTZ_LOOKUP_TABLE"]
  .some(key => !env[key]) || env.HERTZ_LAUNCH_ENABLED !== "true";
function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
async function redis(...command) {
  const response = await fetch(env.KV_REST_API_URL, { method: "POST", headers: {
    Authorization: "Bearer " + env.KV_REST_API_TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify(command) });
  const json = await response.json();
  if (!response.ok || json.error) fail("Project registry unavailable.", 503);
  return json.result;
}
function derive(purpose, id) {
  const key = Buffer.from(env.HERTZ_MINT_SEED, "base64");
  if (key.length !== 32) fail("Mint service unavailable.", 503);
  return Keypair.fromSeed(crypto.createHmac("sha256", key).update("Hertzline/v1/" + purpose + "/" + id).digest());
}
function buybackReserve() {
  return PublicKey.createWithSeed(new PublicKey(identity.authority), "hertz-buyback-v1", SystemProgram.programId);
}
function requestId(value) {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value)) fail("Invalid project request.");
  return value;
}
async function reserve(kind, id) {
  const namespace = kind + "/" + id;
  const seed = crypto.createHash("sha256").update("Hertzline/project/" + namespace).digest("hex").slice(0,32);
  const authority = new PublicKey(identity.authority);
  const address = (await PublicKey.createWithSeed(authority, seed, SystemProgram.programId)).toBase58();
  const record = JSON.stringify({ namespace, address, authority:authority.toBase58(), seed });
  const key = "hz:wallet:" + namespace;
  await redis("SET", key, record, "NX");
  if (await redis("GET", key) !== record) fail("Custody identity changed. Allocation paused.", 503);
  await redis("SET", "hz:address:" + address, namespace);
  return new PublicKey(address);
}
async function rate(key, limit) {
  const window = Math.floor(Date.now() / 3600000);
  const n = await redis("EVAL", "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],7200) end; return n", 1, "hz:limit:" + key + ":" + window);
  if (n > limit) fail("Request limit reached. Try again later.", 429);
}
async function pin(file, name) {
  if (!env.PINATA_JWT) {
    const bytes = Buffer.from(await file.arrayBuffer());
    const cid = crypto.createHash("sha256").update(bytes).digest("base64url");
    const key = "hz:public-media:" + cid;
    if (await redis("GET",key)) return "https://hertzline-market-feed.vercel.app/m/" + cid;
    const chunkSize = 96000;
    const parts = Math.ceil(bytes.length / chunkSize);
    await Promise.all(Array.from({length:parts}, (_, index) =>
      redis("SET",key+":"+index,bytes.subarray(index*chunkSize,(index+1)*chunkSize).toString("base64"),"NX")));
    await redis("SET",key,JSON.stringify({type:file.type, parts}),"NX");
    return "https://hertzline-market-feed.vercel.app/m/"+cid;
  }
  const form = new FormData();
  form.append("network","public"); form.append("file", file, name);
  const response = await fetch("https://uploads.pinata.cloud/v3/files", {method:"POST",headers:{Authorization:"Bearer " + env.PINATA_JWT},body:form});
  if (!response.ok) fail("Metadata upload failed. Retry with the same project.", 503);
  const cid = (await response.json()).data?.cid;
  if (!cid || !/^[A-Za-z0-9]+$/.test(cid)) fail("Invalid content identifier.", 503);
  return "https://ipfs.io/ipfs/" + cid;
}
function parseOwner(address) {
  const owner = new PublicKey(address);
  if (!PublicKey.isOnCurve(owner.toBytes())) fail("Invalid signing account.");
  return owner;
}
function authorize(details, signature, purpose="Hertzline launch preparation") {
  const owner = parseOwner(details.owner);
  if (!Number.isSafeInteger(details.time) || Math.abs(Date.now() - details.time) > 300000) fail("Authorization expired.");
  const key = crypto.createPublicKey({key:Buffer.concat([Buffer.from("302a300506032b6570032100","hex"),owner.toBuffer()]),format:"der",type:"spki"});
  const text = purpose+"\n" + JSON.stringify(details);
  if (!crypto.verify(null,Buffer.from(text),key,Buffer.from(signature || "", "base64"))) fail("Invalid authorization.",403);
  return owner;
}
function validate(details, image) {
  const {name,symbol,description,firstBuy, mediaType, imageHash} = details;
  const jpeg = image[0]===255 && image[1]===216 && image[2]===255;
  const png = image.subarray(0,8).equals(Buffer.from("89504e470d0a1a0a","hex"));
  const gif = ["GIF87a","GIF89a"].includes(image.toString("ascii",0,6));
  const webp = image.toString("ascii",0,4)==="RIFF" && image.toString("ascii",8,12)==="WEBP";
  if (!({"image/png":png,"image/jpeg":jpeg,"image/gif":gif,"image/webp":webp})[mediaType]) fail("Image content does not match its file type.");
  if (typeof name !== "string" || !name.trim() || Buffer.byteLength(name)>32 || !/^[A-Za-z0-9]{1,10}$/.test(symbol)) fail("Check the name and ticker.");
  if (typeof description !== "string" || description.length>500) fail("Description is too long.");
  if (!/^\d{1,11}$/.test(firstBuy) || BigInt(firstBuy)>50000000000n) fail("First buy must be at most 50 SOL.");
  for (const url of [details.website,details.twitter,details.telegram]) {
    if (typeof url !== "string" || url.length>200 || (url && !/^https?:\/\//i.test(url))) fail("Check the optional links.");
  }
  if (!["image/png","image/jpeg","image/webp","image/gif"].includes(mediaType) || !image.length || image.length>4*1024*1024 ||
      crypto.createHash("sha256").update(image).digest("hex") !== imageHash) fail("Invalid token image.");
}
async function build(req, rpc) {
  const details = JSON.parse(Buffer.from(req.headers["x-hertz-details"] || "", "base64").toString());
  const owner = authorize(details, req.headers["x-hertz-signature"]);
  const id = owner.toBase58() + "/" + requestId(details.id);
  const image = Buffer.isBuffer(req.body) ? req.body : await (async () => {
    const chunks=[]; let size=0;
    for await (const part of req) { size+=part.length; if(size>4194304)fail("Image is too large."); chunks.push(part); }
    return Buffer.concat(chunks);
  })();
  validate(details, image);
  const mintSigner = derive("mint", id);
  const liquidity = await reserve("launch",id);
  const burn = await buybackReserve();
  const existing = await rpc.getMultipleAccountsInfo(ruleAddresses(mintSigner.publicKey), "confirmed");
  if (existing.some(Boolean)) {
    verifyMarket(existing,mintSigner.publicKey);
    verifyLock(existing[2],mintSigner.publicKey,liquidity,burn);
    return {confirmed:true,mint:mintSigner.publicKey.toBase58(),listed:!!await redis("EXISTS","hz:coin:"+mintSigner.publicKey.toBase58())};
  }
  await rate("build:"+owner.toBase58(), 12);
  if (await rpc.getBalance(owner)<Number(BigInt(details.firstBuy))+5000) fail("Insufficient wallet balance.");
  const { time, ...terms } = details;
  const fingerprint = crypto.createHash("sha256").update(JSON.stringify(terms)).digest("hex");
  const key = "hz:launch:"+id;
  await redis("SET",key,fingerprint,"NX");
  if (await redis("GET",key)!==fingerprint) fail("Launch settings changed. Start a new launch.");
  let uri = await redis("GET",key+":uri");
  if (!uri) {
    const imageURI = await pin(new Blob([image],{type:details.mediaType}), "token-image");
    await redis("SET","hz:coin-info:"+mintSigner.publicKey.toBase58(),JSON.stringify({name:details.name,symbol:details.symbol,image:imageURI}));
    const meta = { name:details.name,symbol:details.symbol,description:details.description,image:imageURI,
      website:details.website,twitter:details.twitter,telegram:details.telegram };
    uri = await pin(new Blob([JSON.stringify(meta)],{type:"application/json"}), "metadata.json");
    await redis("SET",key+":uri",uri,"NX");
    uri = await redis("GET",key+":uri");
  }
  const lookupTables = (await Promise.all(env.HERTZ_LOOKUP_TABLE.split(",").map(async value =>
    (await rpc.getAddressLookupTable(new PublicKey(value.trim()))).value))).filter(table => table?.isActive());
  if (!lookupTables.length) fail("Launch address table unavailable.",503);
  await redis("SET","hz:mint:"+mintSigner.publicKey.toBase58(),JSON.stringify({namespace:"launch/"+id,address:liquidity.toBase58()}));
  return prepare({rpc,mintSigner,payer:owner,lookupTables,name:details.name,symbol:details.symbol,
    uri,liquidity,burn,firstBuy:details.firstBuy});
}
module.exports = async function handler(req,res) {
  const origin = req.headers.origin;
  if (allowedOrigins.has(origin)) res.setHeader("Access-Control-Allow-Origin",origin);
  res.setHeader("Vary","Origin");
  res.setHeader("Cache-Control","no-store");
  res.setHeader("Access-Control-Allow-Methods","GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers","Content-Type,X-Hertz-Details,X-Hertz-Signature");
  if(req.method==="OPTIONS")return res.status(204).end();
  try {
    const action=req.query.action;
    if(action==="official-ca" && req.method==="GET"){
      const config=await require("../lib/official.cjs").forDisplay(redis,req.query.seen);
      res.setHeader("Cache-Control","public, max-age=0, must-revalidate");
      res.setHeader("Vercel-CDN-Cache-Control","public, s-maxage=1, must-revalidate");
      return res.json(config);
    }
    if((action==="official-tape"||action==="official-metrics") && req.method==="GET") return await require("../lib/official-market.cjs")(req,res,redis);
    if(action==="project-ledger" && req.method==="GET")return await require("../lib/ledger.cjs").project(req,res,redis);
    if(action==="action-receipt" && req.method==="GET")return await require("../lib/ledger.cjs").receipt(req,res,redis);
    if(action==="wallet-launches" && req.method==="POST"){
      const {details,signature}=req.body||{};
      const owner=authorize(details,signature,"Hertzline launch history").toBase58();
      const cursor=String(req.query.cursor||"0");
      if(!/^\d{1,20}$/.test(cursor))fail("Invalid cursor.");
      const [next,keys]=await redis("SCAN",cursor,"MATCH","hz:wallet:launch/"+owner+"/*","COUNT",150);
      const launches=await Promise.all(keys.map(async key=>{
        const id=key.slice("hz:wallet:launch/".length);
        const mint=derive("mint",id).publicKey.toBase58();
        const [record,confirmed,listed,meta]=await redis("MGET","hz:mint:"+mint,"hz:confirmed:"+mint,"hz:coin:"+mint,"hz:coin-info:"+mint);
        return record?{mint,name:JSON.parse(meta||"{}").name||mint,confirmed:!!confirmed,listed:!!listed}:null;
      }));
      return res.json({cursor:String(next),launches:launches.filter(Boolean)});
    }
    if(action==="terminal" && req.method==="GET") return await require("../lib/terminal.cjs")(req,res,redis);
    if (action==="coins" && req.method==="GET") return await require("../lib/coins.cjs").list(req,res,redis);
    if (action==="execution" || action==="operator") return await require("../lib/operations.cjs")(req,res,redis);
    if (action==="media" && req.method==="GET") {
      if (!/^[a-zA-Z0-9_-]{43}$/.test(req.query.id)) fail("Invalid content identifier.");
      const key = "hz:public-media:" + req.query.id;
      const record = await redis("GET",key);
      if (!record) fail("Media not found.",404);
      const {type,parts}=JSON.parse(record);
      const pieces=await Promise.all(Array.from({length:parts},(_,i)=>redis("GET",key+":"+i)));
      if (pieces.some(part=>typeof part!=="string")) fail("Media unavailable.",503);
      const bytes=Buffer.concat(pieces.map(part=>Buffer.from(part,"base64")));
      if (crypto.createHash("sha256").update(bytes).digest("base64url")!==req.query.id) fail("Media integrity check failed.",503);
      res.setHeader("Content-Type",type); res.setHeader("X-Content-Type-Options","nosniff");
      res.setHeader("Access-Control-Allow-Origin","*");
      res.setHeader("Cache-Control","public, max-age=31536000, immutable");
      return res.status(200).send(bytes);
    }
    if (action==="reserve" && req.method==="GET") {
      const rpc=new Connection(env.SOLANA_RPC_URL || "https://solana-rpc.publicnode.com","confirmed");
      if (await rpc.getGenesisHash()!==chain) fail("Reserve data unavailable.",503);
      const address=await buybackReserve();
      if(address.toBase58()!==identity.buybackReserve) fail("Reserve identity mismatch.",503);
      const {context,value}=await rpc.getBalanceAndContext(address,"confirmed");
      res.setHeader("Cache-Control","public, s-maxage=20, stale-while-revalidate=40");
      return res.json({address:address.toBase58(),lamports:String(value),slot:context.slot,
        officialMint:(await require("../lib/official.cjs").read(redis)).officialMint});
    }
    if (action==="info" && req.method==="GET") {
      const {officialMint}=await require("../lib/official.cjs").read(redis);
      return res.json({open:!missing(),buybackReserve:identity.buybackReserve,buybackMint:officialMint,buybackState:officialMint?"awaiting_verified_market":"reserve_only"});
    }
    if (origin && !allowedOrigins.has(origin)) fail("Invalid origin.",403);
    if (action==="wallet" && req.method==="POST") {
      await rate("wallet:"+String(req.headers["x-vercel-forwarded-for"] || req.socket.remoteAddress),20);
      const id=requestId(req.body?.id);
      const address=await reserve("direct",id);
      return res.json({address:address.toBase58()});
    }
    const rpc = new Connection(env.SOLANA_RPC_URL || "https://solana-rpc.publicnode.com","confirmed");
    if (await rpc.getGenesisHash()!==chain) fail("Mainnet RPC unavailable.",503);
    if (action==="direct-check" && req.method==="POST") {
      const namespace="direct/"+requestId(req.body?.id);
      const saved=await redis("GET","hz:wallet:"+namespace);
      if (!saved) fail("Request a project wallet first.",404);
      const {address}=JSON.parse(saved);
      const mint=new PublicKey(req.body.mint);
      const accounts=await rpc.getMultipleAccountsInfo(ruleAddresses(mint),"confirmed");
      if (!accounts[2]) return res.json({locked:false});
      verifyMarket(accounts,mint);
      if (!accounts[2].owner.equals(PUMP_FEE_PROGRAM_ID)) fail("Unexpected fee program.");
      const config=PUMP_SDK.decodeSharingConfig(accounts[2]);
      if (!config.mint.equals(mint) || !config.adminRevoked || config.shareholders.length!==1 ||
          config.shareholders[0].shareBps!==10000 || config.shareholders[0].address.toBase58()!==address) {
        return res.json({locked:false});
      }
      await redis("SET","hz:direct-mint:"+address,mint.toBase58(),"NX");
      if (await redis("GET","hz:direct-mint:"+address)!==mint.toBase58()) fail("This wallet already belongs to another project.",409);
      await redis("SET","hz:direct-project:"+mint.toBase58(),JSON.stringify({address}),"NX");
      await require("../lib/coins.cjs").observe(rpc,redis,mint).catch(()=>{});
      return res.json({locked:true,mint:mint.toBase58()});
    }
    if (action==="build" && req.method==="POST") {
      if (missing()) fail("Mainnet issuance is awaiting activation.",503);
      return res.json(await build(req,rpc));
    }
    if (action==="confirm" && req.method==="GET") {
      const mint=new PublicKey(req.query.mint);
      const record=await redis("GET","hz:mint:"+mint.toBase58());
      if (!record) fail("Unknown launch.",404);
      const infos=await rpc.getMultipleAccountsInfo(ruleAddresses(mint),"confirmed");
      if(!infos[0]){
        const sig=req.query.signature;
        if(!sig)return res.json({confirmed:false});
        if(!/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(sig))fail("Invalid transaction signature.");
        const [statuses,height]=await Promise.all([rpc.getSignatureStatuses([sig],{searchTransactionHistory:true}),rpc.getBlockHeight("finalized")]);
        return res.json({confirmed:false,found:!!statuses.value[0],failed:!!statuses.value[0]?.err,height});
      }
      verifyMarket(infos,mint);
      verifyLock(infos[2],mint,new PublicKey(JSON.parse(record).address),await buybackReserve());
      await redis("SET","hz:confirmed:"+mint.toBase58(),JSON.stringify({mint:mint.toBase58(),projectWallet:JSON.parse(record).address,reserve:identity.buybackReserve}),"NX");
      await require("../lib/coins.cjs").observe(rpc,redis,mint).catch(()=>{});
      return res.json({confirmed:true,mint:mint.toBase58(),listed:!!await redis("EXISTS","hz:coin:"+mint.toBase58())});
    }
    fail("Unknown request.",404);
  } catch(error) {
    return res.status(error.status || 503).json({error:error.status ? error.message : "Could not complete the launch request. No confirmation recorded."});
  }
};
