const BN=require("bn.js");
const {PublicKey,TransactionInstruction}=require("@solana/web3.js");
const {NATIVE_MINT,TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID,unpackMint,getExtensionTypes,ExtensionType,createBurnCheckedInstruction,
  getAssociatedTokenAddressSync,createAssociatedTokenAccountIdempotentInstruction}=require("@solana/spl-token");
const {PUMP_PROGRAM_ID,PUMP_SDK,OnlinePumpSdk,bondingCurvePda,getBuyTokenAmountFromSolAmount,getSellSolAmountFromTokenAmount}=require("@pump-fun/pump-sdk");
const {OnlinePumpAmmSdk,PUMP_AMM_SDK,PUMP_AMM_PROGRAM_ID,canonicalPumpPoolPda,buyQuoteInput,sellBaseInput}=require("@pump-fun/pump-swap-sdk");
const {submit,readReceipts,officialBuyCapLamports,officialSellCapLamports}=require("./transactions.cjs");
const memo=new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const buyCap=BigInt(officialBuyCapLamports), sellCap=BigInt(officialSellCapLamports);
const singleBuyMint="BdUyeYPWcSBSu2ikqtn8MmaNBNjWEbe6mjnUw5FGpump";
const singleBuyBudget=900_000_000n;
const singleBuyMinNetSale=2n*singleBuyBudget, singleBuyMinDepth=20n*singleBuyBudget;
const singleBuyMaxShare=99n;
const burnDivisor=2n; // Half of each new purchase, rounded down in base units.
const burnCap=30000000n, keep=20000000n, floor=5000000n;
const min=(...a)=>a.reduce((v,n)=>n<v?n:v);
const big=v=>BigInt(v.toString());
const bn=v=>new BN(v.toString());
const raw=a=>Array.isArray(a.data)?Buffer.from(a.data[0],"base64"):a.data;
const amount=a=>a?raw(a).readBigUInt64LE(64):0n;
async function market(rpc,mint,user){
  const key=canonicalPumpPoolPda(mint);
  const [mi,pi]=await rpc.getMultipleAccountsInfo([mint,key],"confirmed");
  if(!mi||![TOKEN_2022_PROGRAM_ID,TOKEN_PROGRAM_ID].some(k=>k.equals(mi.owner)))throw Error("Unexpected mint owner");
  const token=unpackMint(mint,mi,mi.owner);
  if(token.mintAuthority||token.freezeAuthority||
    getExtensionTypes(token.tlvData).some(t=>![ExtensionType.MetadataPointer,ExtensionType.TokenMetadata].includes(t)))throw Error("Unsupported official mint");
  if(!pi){
    const ata=getAssociatedTokenAddressSync(mint,user,false,mi.owner);
    const [ci,ai]=await rpc.getMultipleAccountsInfo([bondingCurvePda(mint),ata]);
    if(!ci?.owner.equals(PUMP_PROGRAM_ID))return null;
    const curve=PUMP_SDK.decodeBondingCurve(ci);
    if(curve.complete||curve.isMayhemMode||!(curve.quoteMint.equals(NATIVE_MINT)||curve.quoteMint.equals(PublicKey.default)))return null;
    const sdk=new OnlinePumpSdk(rpc);
    const [global,feeConfig]=await Promise.all([sdk.fetchGlobal(),sdk.fetchFeeConfig()]);
    const fees={feeRecipient:global.feeRecipient,buybackFeeRecipient:global.buybackFeeRecipients.find(k=>!k.equals(PublicKey.default))};
    if(!fees.buybackFeeRecipient)throw Error("Missing fee recipient");
    const effective=big(curve.virtualQuoteReserves),base=big(curve.virtualTokenReserves);
    if(effective<=0n||base<=0n)return null;
    return {curve,fees,params:{global,feeConfig,bondingCurve:curve,mintSupply:bn(token.supply),quoteMint:NATIVE_MINT},
      token,mint,user,tokenProgram:mi.owner,ata,base,effective,depth:effective,inventory:amount(ai)};
  }
  if(!pi.owner.equals(PUMP_AMM_PROGRAM_ID))throw Error("Unexpected pool owner");
  const pool=PUMP_AMM_SDK.decodePool(pi);
  if(!pool.baseMint.equals(mint)||!pool.quoteMint.equals(NATIVE_MINT)||pool.isMayhemMode)throw Error("Unsupported pool");
  const s=await new OnlinePumpAmmSdk(rpc).swapSolanaState(key,user);
  const base=big(s.poolBaseAmount),effective=big(s.poolQuoteAmount)+big(s.pool.virtualQuoteReserves);
  const depth=min(big(s.poolQuoteAmount),effective);
  if(amount(s.userQuoteAccountInfo)>0n)throw Error("Existing wrapped SOL position");
  if(base<=0n||depth<=0n)throw Error("Empty market");
  return {s,token,mint,user,base,effective,depth,ata:s.userBaseTokenAccount,tokenProgram:mi.owner,inventory:amount(s.userBaseAccountInfo)};
}
function singleBuyAvailable(mint,receipts){
  return mint===singleBuyMint && !receipts.some(r=>r.mint===mint && !r.failed &&
    (r.kind==="official_buy"||r.kind==="official_support") && r.budget>=Number(singleBuyBudget));
}
function withinSingleBuyShare(value,cash){
  return cash>=0n && value*100n<=(value+cash)*singleBuyMaxShare;
}
function singleBuySettlementFits(retained,virtualQuote,wallet,[baseVault,quoteVault]){
  const baseAfter=amount(baseVault);
  if(!wallet||!quoteVault||baseAfter<=0n)return false;
  const quoteAfter=amount(quoteVault)+virtualQuote;
  // Compare using the simulated closing price and cash after fees, without rounding the share.
  return quoteAfter>0n && withinSingleBuyShare(retained*quoteAfter,(BigInt(wallet.lamports)-keep)*baseAfter);
}
function choose(m,cash,earmarked,signal,report={},singleBuy=false){
  const {inventory,base,effective,depth}=m;
  const value=inventory*effective/base;
  const spendable=cash>keep?cash-keep:0n;
  const total=spendable+value;
  Object.assign(report,{value:String(value),cash:String(spendable),inventory:String(inventory),earmarked:String(earmarked),
    share:total?Number(value*1000000n/total)/10000:null,target:45,flow:signal?(signal.drained?"net selling":"net buying"):null});
  if(!total){report.reason="No available inventory or cash";return null;}
  if(earmarked>0n&&inventory>=earmarked&&earmarked*effective/base>=100000n) {
    const rawAmount=min(earmarked,burnCap*base/effective);
    if(rawAmount*effective/base>=100000n)return {action:"burn",amount:rawAmount};
  }
  if(!signal){report.reason="No qualifying external flow";return null;}
  const inventoryTarget=45n;
  const below=signal.drained && value*100n<total*inventoryTarget;
  const above=!signal.drained && value*100n>total*inventoryTarget;
  const isReturn=above && value*100n>total*75n;
  if(!below&&!above){report.reason="Signal direction does not match the inventory target";return null;}
  const targetPercent=isReturn?50n:inventoryTarget;
  const deficit=total*targetPercent-value*100n;
  // A buy spends its full quote and retains only the unburned tokens. A sale
  // shifts value from tokens into SOL. Round the resulting notional down.
  const gap=below
    ? min(spendable,deficit*burnDivisor/(100n*(burnDivisor-1n)+targetPercent))
    : -deficit/100n;
  // Limit the purchase to half of verified net selling and 5% of remaining SOL depth.
  const fullSizeBuy=singleBuy && below && buyCap>=singleBuyBudget &&
    signal.displacement>=singleBuyMinNetSale && depth>=singleBuyMinDepth &&
    withinSingleBuyShare(value+singleBuyBudget-singleBuyBudget/burnDivisor,spendable-singleBuyBudget);
  const buyAction=inventory>0n&&value*100n<total*15n?"support":"buy";
  if(fullSizeBuy)return {action:buyAction,amount:singleBuyBudget,singleBuy:true};
  const size=min(gap,signal.displacement/10n,below?buyCap:sellCap,depth/400n);
  if(size<floor){report.reason=gap<floor?"Inventory adjustment below minimum size":"External flow or pool depth limits size";return null;}
  if(below)return {action:buyAction,amount:size};
  const free=inventory>earmarked?inventory-earmarked:0n;
  const rawAmount=min(size*base/effective,free);
  if(rawAmount<=0n||rawAmount*effective/base<floor){report.reason="Sellable inventory below minimum size";return null;}
  return {action:isReturn?"return":"step",amount:rawAmount};
}
async function plan(m,action,size,singleBuy=false){
  const {s,user,mint,token,tokenProgram}=m;
  const params=s&&{slippage:0.5,quoteTransferFee:s.quoteTransferFee,tradeV2:false,baseReserve:s.poolBaseAmount,quoteReserve:s.poolQuoteAmount,
    virtualQuoteReserves:s.pool.virtualQuoteReserves,baseMintAccount:s.baseMintAccount,baseMint:mint,coinCreator:s.pool.coinCreator,creator:s.pool.creator,
    feeConfig:s.feeConfig,globalConfig:s.globalConfig,quoteMint:NATIVE_MINT,isMayhemMode:false,creatorFeeBps:s.pool.creatorFeeBps};
  const ata=m.ata,instructions=[],checks=[];
  const curveIx=m.curve&&{user,mint,creator:m.curve.creator,tokenProgram,...m.fees};
  let tokenDelta=0n,burn=0n,accrued=0n;
  let budget=size*m.effective/m.base,debit=0n;
  if(action==="buy"||action==="support"){
    const quote=bn(size*1000n/1005n);
    const q=m.curve?{base:getBuyTokenAmountFromSolAmount({...m.params,amount:quote}),maxQuote:bn(size)}:buyQuoteInput({...params,quote});
    tokenDelta=big(q.base);debit=big(q.maxQuote);
    if(debit>size||tokenDelta<=0n)throw Error("Buy quote exceeded budget");
    budget=size;
    if(m.curve)instructions.push(createAssociatedTokenAccountIdempotentInstruction(user,ata,user,mint,tokenProgram),
      await PUMP_SDK.getBuyInstructionRaw({...curveIx,amount:q.base,solAmount:q.maxQuote}));
    else instructions.push(...await PUMP_AMM_SDK.buyInstructions(s,q.base,q.maxQuote));
    if(action==="support")burn=tokenDelta/burnDivisor;
    else accrued=tokenDelta/burnDivisor;
  }else if(action==="step"||action==="return"){
    if(size>m.inventory)throw Error("Insufficient inventory");
    const curveOut=m.curve&&getSellSolAmountFromTokenAmount({...m.params,amount:bn(size)});
    const q=m.curve?{uiQuote:curveOut,minQuote:curveOut.muln(995).divn(1000)}:
      sellBaseInput({...params,base:bn(size),feeBucketsTotal:s.pool.protocolFees.add(s.pool.creatorFees)});
    if(q.minQuote.lten(0)||m.curve&&big(q.uiQuote)>big(m.curve.realQuoteReserves))throw Error("Insufficient market proceeds");
    budget=big(q.uiQuote)>budget?big(q.uiQuote):budget;
    if(m.curve)instructions.push(await PUMP_SDK.getSellInstructionRaw({...curveIx,amount:bn(size),solAmount:q.minQuote,cashback:m.curve.isCashbackCoin}));
    else instructions.push(...await PUMP_AMM_SDK.sellInstructions(s,bn(size),q.minQuote));
    tokenDelta=-size;
    // The SDK unwraps the native quote. Require the simulated MM balance to receive the sale.
    checks.push({address:user,ok:(a,b)=>a&&b&&BigInt(b.lamports-a.lamports)+30000n>=big(q.minQuote)});
  }else if(action==="burn"){if(size>m.inventory)throw Error("Insufficient burn balance");burn=size;}
  else throw Error("Unknown official action");
  const orderCap=action==="burn"?burnCap:(action==="buy"||action==="support"?buyCap:sellCap);
  if(!size||budget>orderCap)throw Error("Order outside cap");
  if(burn){
    instructions.push(createBurnCheckedInstruction(ata,mint,user,burn,token.decimals,[],tokenProgram));
    tokenDelta-=burn;
    checks.push({address:mint,ok:(a,b)=>a&&b&&raw(a).readBigUInt64LE(36)-raw(b).readBigUInt64LE(36)===burn});
  }
  checks.push({address:ata,ok:(a,b)=>b&&raw(b).subarray(0,32).equals(mint.toBuffer())&&raw(b).subarray(32,64).equals(user.toBuffer())&&amount(b)-amount(a)===tokenDelta});
  checks.push({address:user,ok:(_a,b)=>b&&BigInt(b.lamports)>=keep});
  instructions.push(new TransactionInstruction({programId:memo,keys:[],data:Buffer.from("Hertzline/v1/"+action+"/"+mint.toString())}));
  const order={kind:"official_"+action,mint,budget:Number(budget),instructions,checks,officialDebit:Number(debit),tokenDelta:tokenDelta.toString(),
    burnLedger:(action==="burn"?-burn:accrued).toString()};
  if(singleBuy){
    const retained=m.inventory+tokenDelta-accrued;
    order.simulationLimit={
      addresses:[s.pool.poolBaseTokenAccount,s.pool.poolQuoteTokenAccount],
      ok:(wallet,vaults)=>singleBuySettlementFits(retained,big(s.pool.virtualQuoteReserves),wallet,vaults)
    };
  }
  return order;
}
async function runOfficial(rpc,mm,mint,cash,guard,report={}){
  if(BigInt(cash)<=keep)return "waiting_fee_payer";
  const m=await market(rpc,mint,mm.publicKey);if(!m)return "waiting_market";
  const history=readReceipts();
  const receipts=history.filter(r=>!r.failed&&r.mint===mint.toBase58()&&r.kind.startsWith("official_"));
  const accrued=receipts.reduce((sum,r)=>sum+BigInt(r.burnLedger||0),0n);
  const owned=receipts.reduce((sum,r)=>sum+BigInt(r.tokenDelta||0),0n);
  m.inventory=min(m.inventory,owned);
  let choice=choose(m,BigInt(cash),accrued,null,report);
  let signal=null;
  const flow=require("./external-flow.cjs");
  if(!choice){
    signal=await flow.latestSignal(rpc,m,history);
    choice=choose(m,BigInt(cash),accrued,signal,report,singleBuyAvailable(mint.toBase58(),receipts));
  }
  if(!choice)return "idle";
  report.reason="Selected "+choice.action;
  const order=await plan(m,choice.action,choice.amount,choice.singleBuy);
  if(!signal)return submit(rpc,mm,{...order,guard});
  const result=await submit(rpc,mm,{...order,guard,sourceSignature:signal.signature,sourceSignatures:signal.sourceSignatures,
    checkSignal:async()=>{const valid=await flow.stillCurrent(rpc,m,signal);if(!valid)report.reason='Pool changed or signal expired before submission';return valid;}});
  if(result==="inventory_limit"){report.reason=`Simulated single-buy inventory exceeds ${singleBuyMaxShare}%`;return "idle";}
  return result;
}
module.exports={market,choose,plan,runOfficial,singleBuyAvailable,singleBuySettlementFits};
