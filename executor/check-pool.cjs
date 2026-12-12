// Read-only mainnet regression. A public fee payer is used in an unsigned simulation.
const {randomBytes}=require("node:crypto");
const fetch=require("node-fetch");
const {HttpsProxyAgent}=require("https-proxy-agent");
const {PublicKey,Connection,SystemProgram,TransactionMessage,VersionedTransaction,ComputeBudgetProgram}=require("@solana/web3.js");
const {planTrade}=require("./pool.cjs");
async function check() {
  const agent=process.env.HTTPS_PROXY ? new HttpsProxyAgent(process.env.HTTPS_PROXY) : undefined;
  const rpc=new Connection("https://solana-rpc.publicnode.com",{commitment:"confirmed",fetch:(url,opts)=>fetch(url,{...opts,agent,timeout:20000})});
  const payer=new PublicKey("UqN2p5bAzBqYdHXcgB6WLtuVrdvmy9JSAtgqZb3CMKw");
  const mint=new PublicKey("3yEaiiDXzAsvSkEpoksMH6UPMhoMym1bwDTfqyd4pump");
  const seed=randomBytes(12).toString("hex"), amount=30000000;
  const source=await PublicKey.createWithSeed(payer,seed,SystemProgram.programId);
  const mm={publicKey:payer,secretKey:randomBytes(32)};
  const tables=(await Promise.all(["Hyif6eWb8x88RVrvjPfabsgRYnwkVnyByEXTVTXbUcyP","A4yiwQvqAwKxfMqHQhJS8r5iB6yhWs2RsN7tiewjhCtH"].map(async k=>(await rpc.getAddressLookupTable(new PublicKey(k))).value))).filter(Boolean);
  for(const burn of [false,true]) {
    const plan=await planTrade(rpc,mm,mint,source,seed,burn,amount);
    if(typeof plan==="string") throw Error(plan);
    const {blockhash}=await rpc.getLatestBlockhash();
    const funding=SystemProgram.transfer({fromPubkey:payer,toPubkey:source,lamports:amount});
    const tx=new VersionedTransaction(new TransactionMessage({payerKey:payer,recentBlockhash:blockhash,instructions:[
      ComputeBudgetProgram.setComputeUnitLimit({units:1200000}),funding,...plan.instructions]}).compileToV0Message(tables));
    const check=plan.checks[1], before=await rpc.getAccountInfo(check.address);
    const {value}=await rpc.simulateTransaction(tx,{sigVerify:false,accounts:{encoding:"base64",addresses:[check.address.toBase58()]}});
    if(value.err) throw Error(JSON.stringify(value.err)+" "+value.logs.slice(-4).join(" "));
    if(!check.ok(before,value.accounts[0])) throw Error("Wrong chain result");
    console.log(plan.kind+" simulation passed ("+tx.serialize().length+" bytes)");
  }
}
check().catch(e=>{console.error(e.message);process.exitCode=1;});
