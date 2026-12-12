const crypto = require("node:crypto");
const { PublicKey } = require("@solana/web3.js");
const identity = require("../authority.json");

const key = crypto.createPublicKey({ format: "der", type: "spki",
  key: Buffer.concat([Buffer.from("302a300506032b6570032100","hex"), new PublicKey(identity.authority).toBuffer()]) });
const states = ["waiting_fees","waiting_market","waiting_fee_payer","waiting_confirmation","review_required","awaiting_mint","checked","submitted","idle","budget_limit"];
module.exports = async function operations(req, res, redis) {
  if (req.query.action === "execution" && req.method === "GET") {
    const latest = JSON.parse(await redis("GET","hz:executor:latest") || "null");
    return res.json({ latest, fresh: !!latest && Date.now()-(latest.projectsCheckedAt??latest.checkedAt) < 900000 });
  }
  const body = req.body;
  if (req.method !== "POST" || !body || !Number.isSafeInteger(body.time) || Math.abs(Date.now()-body.time)>90000 ||
      !crypto.verify(null,Buffer.from("Hertzline executor v1\n"+JSON.stringify(body)),key,Buffer.from(req.headers["x-hertz-signature"] || "","base64"))) {
    return res.status(403).json({error:"Operator signature required."});
  }
  if (body.op==="publish-official-ca") return require("./official.cjs").publish(res,body,redis);
  if(body.op==="scan-start"){
    await redis("SET","hz:executor:active",JSON.stringify({id:body.scanId,at:body.time}),"EX",480);
    return res.json({ok:true});
  }
  if(body.op==="archive"){
    const rows=body.batch;
    if(!Array.isArray(rows)||rows.length>48||rows.some(r=>!Number.isSafeInteger(r.slot)||!Number.isSafeInteger(r.time)||
        !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(r.mint)||!/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(r.signature)))return res.status(400).end();
    const script="for _,r in ipairs(cjson.decode(ARGV[1])) do redis.call('HSET','hz:journal:'..r.mint,r.signature,cjson.encode(r));redis.call('ZADD','hz:journal-order:'..r.mint,r.slot,r.signature) end return 1";
    await redis("EVAL",script,0,JSON.stringify(rows));
    return res.json({ok:true});
  }
  if (body.op === "status") {
    if (!states.includes(body.buyback) || !states.includes(body.projectsState) ||
        ![body.registered,body.verified,body.errors].every(n=>Number.isSafeInteger(n)&&n>=0) ||
        ![body.mmLamports,body.reserveLamports].every(n=>/^\d{1,20}$/.test(n))) return res.status(400).end();
    const status = {checkedAt:Date.now(), registered:body.registered,verified:body.verified,errors:body.errors,
      projectsState:body.projectsState,buyback:body.buyback,mmLamports:body.mmLamports,reserveLamports:body.reserveLamports};
    if(Number.isSafeInteger(body.nextCheckAt)&&Math.abs(body.nextCheckAt-status.checkedAt)<120000)
      status.nextCheckAt=body.nextCheckAt;
    if(Number.isSafeInteger(body.projectsCheckedAt)&&body.projectsCheckedAt>0&&body.projectsCheckedAt<=status.checkedAt+90000)
      status.projectsCheckedAt=body.projectsCheckedAt;
    const receipts=body.receipts || [];
    if(body.officialState!==undefined){
      if(!states.includes(body.officialState))return res.status(400).end();
      status.officialState=body.officialState;
      if(typeof body.officialMint==="string"&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(body.officialMint))status.officialMint=body.officialMint;
    }
    if (!Array.isArray(receipts) || receipts.length>5 || !receipts.every(r=>r &&
        ["fee_distribution","fee_split","liquidity","buyback_burn","official_buy","official_support","official_step","official_return","official_burn"].includes(r.kind) &&
        /^[1-9A-HJ-NP-Za-km-z]{80,88}$/.test(r.signature) && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(r.mint) &&
        Number.isSafeInteger(r.slot) && r.slot>0)) return res.status(400).end();
    if(body.marketSources!==undefined){
      if(!Array.isArray(body.marketSources)||body.marketSources.length>120||!body.marketSources.every(r=>r &&
        /^[1-9A-HJ-NP-Za-km-z]{80,88}$/.test(r.signature)&&["reserve","inventory"].includes(r.source)))return res.status(400).end();
      status.marketSources=body.marketSources.map(({signature,source})=>({signature,source}));
    }
    status.scanId=body.scanId;
    status.projects=body.projects;
    status.decision=body.decision;
    status.pending=body.pending;
    status.budget=body.budget;
    status.receipts=receipts.map(({signature,kind,mint,slot})=>({signature,kind,mint,slot}));
    await redis("SET","hz:executor:latest",JSON.stringify(status));
    return res.json({ok:true});
  }
  if(body.op==="observe") {
    const {Connection}=require("@solana/web3.js");
    const rpc=new Connection(process.env.SOLANA_RPC_URL,"confirmed");
    if(await rpc.getGenesisHash()!=="5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d") throw Error("Mainnet unavailable");
    const mint=new PublicKey(body.mint);
    if(body.kind==="direct" && await redis("GET","hz:direct-mint:"+body.address)===mint.toBase58())
      await redis("SET","hz:direct-project:"+body.mint,JSON.stringify({address:body.address}),"NX");
    return res.json({observed:await require("./coins.cjs").observe(rpc,redis,mint)});
  }
  const prefix = { launch:"hz:mint:", direct:"hz:direct-mint:" }[body.kind];
  if (body.op!=="registry" || typeof prefix!=="string" || !/^\d{1,20}$/.test(body.cursor)) return res.status(400).end();
  const [cursor, keys] = await redis("SCAN",body.cursor,"MATCH",prefix+"*","COUNT",100);
  const values = keys.length ? await redis("MGET",...keys) : [];
  const records = [];
  for (const [i,key] of keys.entries()) {
    if (!values[i]) continue;
    const site = body.kind==="launch" ? JSON.parse(values[i]) : null;
    const address = site ? site.address : key.slice(prefix.length);
    const ns = site ? site.namespace : await redis("GET","hz:address:"+address);
    const wallet = JSON.parse(await redis("GET","hz:wallet:"+ns) || "null");
    if (!wallet || wallet.address!==address || wallet.authority!==identity.authority) throw Error("Registry mismatch");
    records.push({kind:body.kind,mint:site ? key.slice(prefix.length) : values[i],address,seed:wallet.seed});
  }
  return res.json({cursor:String(cursor),records});
};
