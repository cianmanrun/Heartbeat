const {Connection,PublicKey}=require("@solana/web3.js");
const {TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID,NATIVE_MINT,unpackMint}=require("@solana/spl-token");
const {bondingCurvePda,PUMP_PROGRAM_ID,PUMP_SDK}=require("@pump-fun/pump-sdk");
const configKey="hz:official:config:v1";
const initial={officialMint:null,revision:0};
async function read(redis){return JSON.parse(await redis("GET",configKey)||JSON.stringify(initial));}
async function validate(rpc,mint){
  const [token,curve]=await rpc.getMultipleAccountsInfo([mint,bondingCurvePda(mint)],"confirmed");
  if(!token||![TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID].some(k=>k.equals(token.owner))||!curve?.owner.equals(PUMP_PROGRAM_ID))return false;
  const q=PUMP_SDK.decodeBondingCurve(curve).quoteMint;
  return unpackMint(mint,token,token.owner).isInitialized&&(q.equals(NATIVE_MINT)||q.equals(PublicKey.default));
}
async function publish(res,body,redis) {
  if(!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<0)return res.status(400).json({error:"Revision required"});
  let snapshot=null;
  if(body.mint!==null){
    let mint;try{mint=new PublicKey(body.mint);}catch{return res.status(400).json({error:"Invalid mint address"});}
    const rpc=new Connection(process.env.SOLANA_RPC_URL,"confirmed");
    if(mint.toString()!==body.mint || await rpc.getGenesisHash()!=="5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d" || !await validate(rpc,mint))
      return res.status(400).json({error:"Expected a confirmed SOL-paired Pump mint"});
    snapshot=await require("./official-market.cjs").initialSnapshot(rpc,redis,mint);
  }
  const next={officialMint:body.mint,revision:body.expectedRevision+1};
  const cas="local p=redis.call('GET',KEYS[1]);local v=0;if p then v=cjson.decode(p).revision end;if v~=tonumber(ARGV[1]) then return 0 end;if ARGV[3]~='' then redis.call('SET',KEYS[2],ARGV[3],'EX',90) else redis.call('DEL',KEYS[2]) end;redis.call('SET',KEYS[1],ARGV[2]);return 1";
  if(!await redis("EVAL",cas,2,configKey,configKey+":snapshot",body.expectedRevision,JSON.stringify(next),snapshot?JSON.stringify({...snapshot,revision:next.revision}):""))return res.status(409).json({error:"Revision changed"});
  return res.json(next);
}
async function forDisplay(redis,revision){
  const config=await read(redis);
  if(!config.officialMint||String(config.revision)===revision)return config;
  const snapshot=JSON.parse(await redis("GET",configKey+":snapshot")||"null");
  return snapshot?.revision===config.revision&&snapshot.mint===config.officialMint?{...config,snapshot}:config;
}
module.exports={read,forDisplay,publish,validate};
