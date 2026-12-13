// Unsigned RPC simulations only. This script never loads custody keys or broadcasts.
const {Connection,PublicKey,ComputeBudgetProgram,TransactionMessage,VersionedTransaction}=require("@solana/web3.js");
const {transport}=require("./network.cjs");
const {market,choose,plan}=require("./official-mm.cjs");
const {decodeBurnCheckedInstruction,TokenInstruction}=require("@solana/spl-token");
const assert=require("node:assert/strict");

const rpc=new Connection(process.env.HERTZ_TEST_RPC||"https://api.mainnet.solana.com",{commitment:"confirmed",fetch:transport});
const payer=new PublicKey("GLf5XBmSZDxLFi8jM1FptQjxS3HRTtRRnh9KHJm4x1oK");
const tables=["Hyif6eWb8x88RVrvjPfabsgRYnwkVnyByEXTVTXbUcyP","A4yiwQvqAwKxfMqHQhJS8r5iB6yhWs2RsN7tiewjhCtH"];
async function simulate(ix,addresses,lookup){
  const {blockhash}=await rpc.getLatestBlockhash();
  const msg=new TransactionMessage({payerKey:payer,recentBlockhash:blockhash,instructions:[
    ComputeBudgetProgram.setComputeUnitLimit({units:1200000}),...ix]}).compileToV0Message(lookup);
  const tx=new VersionedTransaction(msg);
  const {value}=await rpc.simulateTransaction(tx,{commitment:"confirmed",sigVerify:false,accounts:{encoding:"base64",addresses:addresses.map(k=>k.toString())}});
  if(value.err)throw Error(JSON.stringify(value.err)+" "+value.logs.slice(-5).join(" "));
  return value.accounts;
}
async function check(){
  const unit={base:1n,effective:1n,depth:20000000000n};
  for(const [holding,cash,earmark,action] of [[0n,90000000n,0n,"buy"],[5000000n,120000000n,0n,"support"],
    [66000000n,54000000n,0n,"step"],[81000000n,39000000n,0n,"return"],[30000000n,50000000n,300000n,"burn"],
    [40000000n,65000000n,0n,undefined],[0n,20000000n,0n,undefined]]){
    const m={...unit,inventory:holding};
    assert.equal(choose(m,cash,earmark)?.action,action==="burn"?"burn":undefined);
    const signal={drained:action==="buy"||action==="support",displacement:500000000n};
    assert.equal(choose(m,cash,earmark,signal)?.action,action);
  }
  const lookup=(await Promise.all(tables.map(async k=>(await rpc.getAddressLookupTable(new PublicKey(k))).value))).filter(t=>t?.isActive());
  for(const addr of ["ELaBaMa6HrG95hhS1RMCuy1UntXmq6q9GDsUkWicf1iX","3yEaiiDXzAsvSkEpoksMH6UPMhoMym1bwDTfqyd4pump"]){
    const mint=new PublicKey(addr);
    for(const action of ["buy","support","step","return","burn"]){
      const m=await market(rpc,mint,payer);
      if(!m)throw Error("Fixture market unavailable");
      const setup=await plan(m,"buy",10000000n), acquired=BigInt(setup.tokenDelta);
      const sellOrBurn=["step","return","burn"].includes(action);
      const planState=sellOrBurn?{...m,inventory:m.inventory+acquired}:m;
      if(sellOrBurn&&m.curve)planState.curve={...m.curve,realQuoteReserves:m.curve.realQuoteReserves.addn(9000000)};
      const order=await plan(planState,action,sellOrBurn?acquired/5n:6000000n);
      if(action==="buy")assert.equal(BigInt(order.burnLedger),BigInt(order.tokenDelta));
      if(action==="support"){
        const gross=BigInt((await plan(m,"buy",6000000n)).tokenDelta);
        const burns=order.instructions.filter(ix=>ix.programId.equals(m.tokenProgram)&&ix.data[0]===TokenInstruction.BurnChecked);
        assert.equal(burns.length,1);
        assert.equal(decodeBurnCheckedInstruction(burns[0],m.tokenProgram).data.amount,gross);
        assert.equal(order.tokenDelta,"0");
        assert.equal(order.burnLedger,"0");
      }
      const keys=order.checks.map(c=>c.address);
      // Prime an unsigned fixture only in the simulated transaction; compare against the same setup.
      const prep=sellOrBurn?setup.instructions.slice(0,-1):[];
      const before=prep.length?await simulate(prep,keys,lookup):await rpc.getMultipleAccountsInfo(keys);
      const after=await simulate([...prep,...order.instructions],keys,lookup);
      for(const [i,c] of order.checks.entries())assert(c.ok(before[i],after[i]),action+" settlement mismatch for "+c.address);
      console.log((m.curve?"curve":"pool"),action,"passed");
    }
  }
}
check().catch(e=>{console.error(e.stack);process.exitCode=1;});
