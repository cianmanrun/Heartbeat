// Read-only regression checks. No wallet keys or RPC connection are required.
const assert=require("node:assert/strict");
const bs58=require("bs58").default;
const {PUMP_AMM_PROGRAM_ID,pumpAmmJson}=require("@pump-fun/pump-swap-sdk");
const {NATIVE_MINT}=require("@solana/spl-token");
const {signalFromSwap,stillCurrent}=require("./external-flow.cjs");
const {choose}=require("./official-mm.cjs");
const identity=require("../beat-feed/authority.json");
const before=20000000000n, size=300000000n, now=1700000000000;
function fixture(buy,user="outside"){
  const mint="mint",pool="pool",quoteVault="quoteVault",baseVault="baseVault";
  const quote=before+(buy?size:-size), base=before+(buy?-size:size);
  const accounts=[pool,user,"config",mint,NATIVE_MINT.toString(),"userBase","userQuote",baseVault,quoteVault];
  const def=pumpAmmJson.instructions.find(ix=>ix.name===(buy?"buy":"sell"));
  const swap={accounts,programId:PUMP_AMM_PROGRAM_ID,data:bs58.encode(Uint8Array.from(def.discriminator))};
  const balances=(b,q)=>[b,q].map((n,i)=>({mint:accounts[3+i],accountIndex:7+i,owner:pool,uiTokenAmount:{amount:String(n)}}));
  const tx={slot:123,blockTime:now/1000,transaction:{signatures:["source"],message:{
    accountKeys:accounts.map((pubkey,i)=>({pubkey,signer:i===1})),instructions:[swap]}},
    meta:{err:null,preTokenBalances:balances(before,before),postTokenBalances:balances(base,quote)}};
  const m={mint,base,effective:quote,depth:quote,s:{poolKey:pool,poolQuoteAmount:quote,pool:{
    poolBaseTokenAccount:baseVault,poolQuoteTokenAccount:quoteVault,creator:"poolCreator",coinCreator:"issuer"}}};
  return {m,tx};
}
async function check(){
  for(const [buy,inventory,action] of [[false,0n,"buy"],[false,5000000n,"support"],[true,160000000n,"step"],[true,500000000n,"return"]]){
    const {tx,m}=fixture(buy);m.inventory=inventory;
    const sig=signalFromSwap(tx,m,[],now);
    assert.equal(sig.drained,!buy);
    assert.equal(choose(m,130000000n,0n,sig)?.action,action);
    assert.equal(choose(m,130000000n,0n),null);
    assert.equal(signalFromSwap(tx,m,[{sourceSignature:"source"}],now),null);
    assert.equal(signalFromSwap(tx,m,[],now+90000),null);
    assert.equal(signalFromSwap(tx,m,[],now-1),null);
    const buffer=n=>{const data=Buffer.alloc(72);data.writeBigUInt64LE(n,64);return {data};};
    const rpc={getSignaturesForAddress:async()=>[{signature:"source"}],
      getMultipleAccountsInfo:async()=>[buffer(sig.after),buffer(sig.baseAfter)]};
    const current={...sig,expiresAt:Date.now()+60000};
    assert.equal(await stillCurrent(rpc,m,current),true);
    rpc.getSignaturesForAddress=async()=>[{signature:"replacement"}];
    assert.equal(await stillCurrent(rpc,m,current),false);
    assert.equal(await stillCurrent(rpc,m,sig),false);
    m.base++;assert.equal(signalFromSwap(tx,m,[],now),null);
  }
  for(const actor of [identity.authority,identity.buybackReserve,"issuer","poolCreator","known"]){
    const {tx,m}=fixture(true,actor);
    assert.equal(signalFromSwap(tx,m,[{owner:"known"}],now),null);
  }
  const {tx,m}=fixture(true);
  tx.transaction.message.instructions.push({parsed:{info:{source:"quoteVault"}}});
  assert.equal(signalFromSwap(tx,m,[],now),null);
  tx.transaction.message.instructions.pop();
  tx.meta.preTokenBalances=tx.meta.postTokenBalances;
  assert.equal(signalFromSwap(tx,m,[],now),null);
  console.log("Verified both trade directions, inventory labels, independent-signer checks, vault deltas, expiry and replay rejection.");
}
check().catch(e=>{console.error(e);process.exitCode=1;});
