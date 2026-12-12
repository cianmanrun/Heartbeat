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
  if(body.mint!==null){
    let mint;try{mint=new PublicKey(body.mint);}catch{return res.status(400).json({error:"Invalid mint address"});}
    const rpc=new Connection(process.env.SOLANA_RPC_URL,"confirmed");
    if(mint.toString()!==body.mint || await rpc.getGenesisHash()!=="5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d" || !await validate(rpc,mint))
      return res.status(400).json({error:"Expected a confirmed SOL-paired Pump mint"});
  }
  const next={officialMint:body.mint,revision:body.expectedRevision+1};
  const cas="local p=redis.call('GET',KEYS[1]);local v=0;if p then v=cjson.decode(p).revision end;if v~=tonumber(ARGV[1]) then return 0 end;redis.call('SET',KEYS[1],ARGV[2]);return 1";
  if(!await redis("EVAL",cas,1,configKey,body.expectedRevision,JSON.stringify(next)))return res.status(409).json({error:"Revision changed"});
  return res.json(next);
}
module.exports={read,publish,validate};
