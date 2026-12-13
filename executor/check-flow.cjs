// Read-only regression checks. No wallet keys or RPC connection are required.
const assert=require("node:assert/strict");
const bs58=require("bs58").default;
const {PUMP_AMM_PROGRAM_ID,pumpAmmJson}=require("@pump-fun/pump-swap-sdk");
const {NATIVE_MINT,TOKEN_PROGRAM_ID}=require("@solana/spl-token");
const {netSignal,stillCurrent}=require("./external-flow.cjs");
const {choose,singleBuyAvailable,singleBuySettlementFits}=require("./official-mm.cjs");
const identity=require("../beat-feed/authority.json");
const before=20000000000n, size=300000000n, now=1700000000000;
function signalFromSwap(tx,m,receipts,when){ return netSignal([tx],m,receipts,when); }
function fixture(buy,user="outside",startQuote=before,startBase=before,move=size){
  const mint="mint",pool="pool",quoteVault="quoteVault",baseVault="baseVault";
  const quote=startQuote+(buy?move:-move), base=startBase+(buy?-move:move);
  const accounts=[pool,user,"config",mint,NATIVE_MINT.toString(),"userBase","userQuote",baseVault,quoteVault];
  const def=pumpAmmJson.instructions.find(ix=>ix.name===(buy?"buy_v2":"sell_v2"));
  const swap={accounts,programId:PUMP_AMM_PROGRAM_ID,data:bs58.encode(Uint8Array.from(def.discriminator))};
  const balances=(b,q)=>[b,q].map((n,i)=>({mint:accounts[3+i],accountIndex:7+i,owner:pool,uiTokenAmount:{amount:String(n)}}))
    .concat({mint,accountIndex:5,owner:user,uiTokenAmount:{amount:String(2n*before-b)}});
  const transfer=(from,to)=>({programId:TOKEN_PROGRAM_ID,stackHeight:2,parsed:{type:"transfer",
    info:{source:from,destination:to,amount:String(move)}}});
  const legs=[transfer(buy?baseVault:"userBase",buy?"userBase":baseVault),
    transfer(buy?"userQuote":quoteVault,buy?quoteVault:"userQuote")];
  const tx={slot:123,blockTime:now/1000,transaction:{signatures:["source"],message:{
    accountKeys:accounts.map((pubkey,i)=>({pubkey,signer:i===1})),instructions:[swap]}},
    meta:{err:null,innerInstructions:[{index:0,instructions:legs}],preTokenBalances:balances(startBase,startQuote),postTokenBalances:balances(base,quote)}};
  const m={mint,base,effective:quote,depth:quote,s:{poolKey:pool,poolQuoteAmount:quote,pool:{
    poolBaseTokenAccount:baseVault,poolQuoteTokenAccount:quoteVault,creator:"poolCreator",coinCreator:"issuer"}}};
  return {m,tx};
}
async function check(){
  const unit={base:100000000000n,effective:100000000000n,depth:100000000000n};
  const incoming={drained:false,displacement:300000000n};
  const outgoing={drained:true,displacement:300000000n};
  function response(value,cash,signal){
    return choose({...unit,inventory:value},cash,0n,signal);
  }
  // With the same tokens, a wallet top-up can change a sell opportunity to support.
  assert.equal(response(104000000n,120000000n,incoming).action,"step");
  assert.equal(response(104000000n,2959000000n,incoming),null);
  assert.equal(response(104000000n,2959000000n,outgoing).action,"support");
  assert.equal(response(104000000n,2959000000n,null),null);
  // Keep 0.02 SOL for fees. The 45% target and minimum trade use all remaining SOL.
  assert.equal(response(90000000n,130000000n,incoming),null);
  assert.equal(response(90000000n,130000000n,outgoing),null);
  assert.equal(response(94999999n,125000000n,incoming),null);
  assert.deepEqual(response(95000000n,125000000n,incoming),{action:"step",amount:5000000n});
  assert.equal(response(360000000n,140000000n,incoming).action,"step"); // exactly 75%
  assert.equal(response(360000001n,140000000n,incoming).action,"return");
  assert.equal(response(0n,20000000n,outgoing),null);
  assert.equal(response(0n,19000000n,outgoing),null);
  assert.equal(response(92000000n,144000000n,outgoing).amount,7172413n);
  assert.equal(response(66000000n,84000000n,incoming).amount,7500000n);
  assert.deepEqual(response(400000000n,140000000n,incoming),{action:"return",amount:10000000n});

  const strongSale={drained:true,displacement:3000000000n};
  // The 100 SOL fixture is depth-limited to 0.25 SOL even with a larger buy cap.
  assert.equal(response(0n,2959000000n,strongSale).amount,250000000n);
  const deepPool={base:4_000_000_000_000n,effective:4_000_000_000_000n,depth:4_000_000_000_000n};
  const largeSale={drained:true,displacement:60_000_000_000n};
  for(const [inventory,action] of [[0n,"buy"],[1_000_000_000n,"support"]]){
    const pool={...deepPool,inventory};
    assert.equal(choose(pool,20_000_000_000n,0n,null),null);
    assert.deepEqual(choose(pool,20_000_000_000n,0n,largeSale),{action,amount:5_000_000_000n});
  }
  assert.equal(response(0n,40000000n,strongSale).amount,12413793n);
  assert.equal(response(0n,2959000000n,outgoing).amount,30000000n);
  const shallow={...unit,depth:8000000000n,inventory:0n};
  assert.equal(choose(shallow,2959000000n,0n,strongSale).amount,20000000n);

  // Run the flow parser and decision together at the 18 SOL remaining depth boundary.
  const sol=1_000_000_000n;
  const budget=900_000_000n;
  const minDepth=18n*sol;
  const externalSale=fixture(false,"outside",20n*sol,20n*sol,2n*sol);
  const verifiedSale=signalFromSwap(externalSale.tx,externalSale.m,[],now);
  const pool={...externalSale.m,inventory:0n};
  const decide=(m,cash,signal,available=true)=>choose(m,cash,0n,signal,{},available);
  assert.deepEqual(decide(pool,2n*sol,verifiedSale),{action:"buy",amount:budget,singleBuy:true});
  assert.deepEqual(decide({...pool,inventory:10000000n},2n*sol,verifiedSale),{action:"support",amount:budget,singleBuy:true});
  // The sizing check conservatively budgets as if 0.45 SOL remained in inventory.
  // One lamport separates the two sides of its 99% limit here.
  assert.equal(decide(pool,924_545_455n,verifiedSale).amount,budget);
  assert.equal(decide(pool,924_545_454n,verifiedSale).amount,45000000n);
  assert.equal(decide(pool,2n*sol,null),null);
  assert.equal(decide(pool,2n*sol,{...verifiedSale,drained:false}),null);
  assert.equal(decide(pool,2n*sol,verifiedSale,false).amount,45000000n);
  // Separate signal detection, the minimum executable ordinary order, and the fixed-budget threshold.
  for(const [sold,detected,expected] of [
    [199_999n,false,undefined],[200_000n,true,undefined],
    [49_999_999n,true,undefined],[50_000_000n,true,5_000_000n],
    [125_100_000n,true,12_510_000n],[199_999_999n,true,19_999_999n],[200_000_000n,true,budget]
  ]){
    const small=fixture(false,"outside",20n*sol,20n*sol,sold);
    const signal=signalFromSwap(small.tx,small.m,[],now);
    assert.equal(Boolean(signal),detected);
    assert.equal(decide({...small.m,inventory:0n},2n*sol,signal)?.amount,expected);
    if(expected && sold<200_000_000n){
      const support=decide({...small.m,inventory:10_000_000n},2n*sol,signal);
      assert.deepEqual(support,{action:"support",amount:expected});
    }
  }
  for(const [bought,valid] of [[199_999_999n,false],[200_000_000n,true]]){
    const small=fixture(true,"outside",20n*sol,20n*sol,bought);
    assert.equal(Boolean(signalFromSwap(small.tx,small.m,[],now)),valid);
  }
  assert.equal(decide({...pool,depth:minDepth-1n},2n*sol,verifiedSale).amount,44999999n);
  assert.equal(decide(pool,919_999_999n,verifiedSale).amount,45000000n);
  const nearTarget={...pool,base:sol,effective:sol,inventory:779_033_057n};
  assert.equal(decide(nearTarget,1_001_834_577n,verifiedSale).amount,budget);
  assert(decide(nearTarget,1_001_834_577n,verifiedSale,false).amount<20_000_000n);
  assert.equal(decide({...nearTarget,inventory:900000000n},1_001_834_577n,verifiedSale),null);
  // Exactly 99% in the signed simulation. One extra lamport of fees or pool SOL must reject it.
  function vault(units){
    const data=Buffer.alloc(72);
    data.writeBigUInt64LE(units,64);
    return {data:[data.toString("base64"),"base64"]};
  }
  const walletAfter={lamports:30_000_000};
  const retained=990_000_000n;
  const marked=(wallet,base,quote)=>singleBuySettlementFits(retained,sol,wallet,[base,quote]);
  assert.equal(marked(walletAfter,vault(20n*sol),vault(19n*sol)),true);
  assert.equal(marked({lamports:29_999_999},vault(20n*sol),vault(19n*sol)),false);
  assert.equal(marked(walletAfter,vault(20n*sol),vault(19n*sol+1n)),false);
  assert.equal(marked(walletAfter,null,vault(19n*sol)),false);
  assert.equal(marked(walletAfter,vault(20n*sol),null),false);
  // Burn only the outstanding ledger balance even if the wallet has other tokens and trading stops.
  const held={...unit,inventory:100_000_000n};
  assert.deepEqual(choose(held,sol,42_000_000n,null),{action:"burn",amount:30_000_000n});
  assert.deepEqual(choose(held,sol,12_000_000n,null),{action:"burn",amount:12_000_000n});
  assert.equal(choose(held,sol,0n,null),null);
  const hertzMint="BdUyeYPWcSBSu2ikqtn8MmaNBNjWEbe6mjnUw5FGpump";
  const receipt={mint:hertzMint,kind:"official_buy",budget:Number(budget),failed:false};
  assert.equal(singleBuyAvailable(hertzMint,[]),true);
  assert.equal(singleBuyAvailable("other",[]),false);
  for(const change of [{failed:true},{kind:"official_burn"},{mint:"other"},{budget:Number(budget)-1}])
    assert.equal(singleBuyAvailable(hertzMint,[{...receipt,...change}]),true);
  for(const change of [{},{kind:"official_support"},{failed:undefined},{budget:Number(sol)}])
    assert.equal(singleBuyAvailable(hertzMint,[{...receipt,...change}]),false);

  const {usage,withinBudget}=require("./transactions.cjs");
  const full={count:12,used:120000000};
  for(const kind of ["official_buy","official_support","official_step","official_return","official_burn"])
    assert.equal(withinBudget(kind,30000000,full),true);
  assert.equal(withinBudget("fee_split",1,full),false);
  const mixed=["official_buy","official_step","official_burn","liquidity"].map(kind=>({kind,time:42,budget:7000000}));
  assert.deepEqual(usage(mixed,50),{count:1,used:7000000});
  for(const [buy,inventory,action] of [[false,0n,"buy"],[false,5000000n,"support"],[true,160000000n,"step"],[true,500000000n,"return"]]){
    const {tx,m}=fixture(buy);m.inventory=inventory;
    const sig=signalFromSwap(tx,m,[],now);
    assert.equal(sig.drained,!buy);
    const choice=choose(m,130000000n,0n,sig);
    assert.equal(choice?.action,action);
    const notional=buy ? choice.amount*m.effective/m.base : choice.amount;
    assert(notional<=(buy?10000000n:30000000n) && notional>=5000000n);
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
  const first=fixture(false),small=50000000n;
  const second=fixture(true,"outside",before-size,before+size,small);
  second.tx.transaction.signatures[0]="newer"; second.tx.slot++;
  const chain=[second.tx,first.tx];
  const window=netSignal(chain,second.m,[],now);
  assert.equal(window.displacement,size-small);
  assert.deepEqual(window.sourceSignatures,["newer","source"]);
  assert.equal(netSignal(chain,second.m,[{mint:"mint",slot:second.tx.slot,sourceSignature:"newer",sourceSignatures:window.sourceSignatures}],now),null);
  assert.equal(netSignal(chain,second.m,[{sourceSignature:"source"}],now),null);
  for(const recovery of [180000000n,size]){
    const rebound=fixture(true,"outside",before-size,before+size,recovery);
    rebound.tx.transaction.signatures[0]="recovered";
    const net=netSignal([rebound.tx,first.tx],rebound.m,[],now);
    if(recovery===size)assert.equal(net,null);
    else{
      assert.equal(net.displacement,size-recovery);
      assert.equal(net.reachesOnePercent,false);
    }
  }
  const routed=fixture(false);
  const outer=routed.tx.transaction.message.instructions;
  const inner=routed.tx.meta.innerInstructions[0].instructions;
  inner.forEach(ix=>ix.stackHeight=3);
  inner.unshift({...outer[0],stackHeight:2,accounts:outer[0].accounts.map((v,i)=>i===1?"routerPDA":v)});
  outer[0]={programId:"router",accounts:["outside","pool"]};
  assert.equal(netSignal([routed.tx],routed.m,[],now).displacement,size);
  // Same vault movement outside of the authorized swap subtree is ineligible.
  inner[inner.length-1].stackHeight=2;
  assert.equal(netSignal([routed.tx],routed.m,[],now),null);
  console.log("Verified both trade directions, inventory labels, independent-signer checks, vault deltas, expiry and replay rejection.");
}
check().catch(e=>{console.error(e);process.exitCode=1;});
