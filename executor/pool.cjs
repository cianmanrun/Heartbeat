const crypto=require("node:crypto");
const BN=require("bn.js");
const {Keypair,SystemProgram}=require("@solana/web3.js");
const {NATIVE_MINT,unpackMint,getExtensionTypes,ExtensionType,TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID,
  getAssociatedTokenAddressSync,createBurnCheckedInstruction}=require("@solana/spl-token");
const {OnlinePumpAmmSdk,PUMP_AMM_SDK,PUMP_AMM_PROGRAM_ID,canonicalPumpPoolPda,buyQuoteInput,lpMintPda}=require("@pump-fun/pump-swap-sdk");
const {submit}=require("./transactions.cjs");
const spend=(mm,source,seed,to,amount)=>SystemProgram.transfer({fromPubkey:source,basePubkey:mm.publicKey,
  seed,programId:SystemProgram.programId,toPubkey:to,lamports:amount});
const delta=(before,after)=>(after?.lamports||0)-(before?.lamports||0);
const raw=(account)=>Array.isArray(account.data)?Buffer.from(account.data[0],"base64"):account.data;
async function planTrade(rpc,mm,mint,source,seed,burn,available) {
  if (available<20000000) return "waiting_fees";
  const poolKey=canonicalPumpPoolPda(mint);
  const [poolInfo,mintInfo]=await rpc.getMultipleAccountsInfo([poolKey,mint]);
  if (!poolInfo) return "waiting_market";
  if (!poolInfo.owner.equals(PUMP_AMM_PROGRAM_ID) || !mintInfo ||
      ![TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID].some(id=>id.equals(mintInfo.owner))) throw Error("Invalid pool or mint owner");
  const pool=PUMP_AMM_SDK.decodePool(poolInfo);
  if (!pool.baseMint.equals(mint)||!pool.quoteMint.equals(NATIVE_MINT)||!pool.lpMint.equals(lpMintPda(poolKey))||
      pool.isMayhemMode) throw Error("Unsupported pool configuration");
  const token=unpackMint(mint,mintInfo,mintInfo.owner);
  if(token.freezeAuthority || token.mintAuthority || getExtensionTypes(token.tlvData).some(t=>![ExtensionType.MetadataPointer,ExtensionType.TokenMetadata].includes(t))) throw Error("Unsupported mint configuration");
  const domain=(burn?"Hertzline/burn/v1/":"Hertzline/project-lp/v1/")+mint.toBase58();
  const wallet=Keypair.fromSeed(crypto.createHmac("sha256",mm.secretKey.subarray(0,32)).update(domain).digest());
  const user=wallet.publicKey;
  // Preserve enough SOL for the funded source account to remain rent exempt.
  const rent=await rpc.getMinimumBalanceForRentExemption(0);
  const budget=Math.min(30000000,available-rent);
  const online=new OnlinePumpAmmSdk(rpc);
  const s=await online.swapSolanaState(poolKey,user);
  const retained=await rpc.getBalance(user);
  const trading=new BN(budget-Math.max(0,10000000-retained));
  const quote=burn?trading.muln(99).divn(100):trading.muln(48).divn(100);
  if(quote.lten(0)||quote.muln(400).gt(BN.min(s.poolQuoteAmount,s.poolQuoteAmount.add(pool.virtualQuoteReserves)))) return "waiting_market";
  const {base,maxQuote}=buyQuoteInput({quote,slippage:0.5,quoteTransferFee:s.quoteTransferFee,tradeV2:false,baseReserve:s.poolBaseAmount,
    quoteReserve:s.poolQuoteAmount,virtualQuoteReserves:pool.virtualQuoteReserves,baseMintAccount:s.baseMintAccount,baseMint:mint,
    coinCreator:pool.coinCreator,creator:pool.creator,feeConfig:s.feeConfig,globalConfig:s.globalConfig,quoteMint:NATIVE_MINT,
    isMayhemMode:false,creatorFeeBps:pool.creatorFeeBps});
  if(base.lten(0)||maxQuote.gt(trading)) throw Error("Invalid quote");
  const instructions=[spend(mm,source,seed,user,budget),...await PUMP_AMM_SDK.buyInstructions(s,base,maxQuote)];
  const checks=[{address:source,ok:(a,b)=>delta(a,b)===-budget}];
  if (burn) {
    const ata=getAssociatedTokenAddressSync(mint,user,false,mintInfo.owner);
    instructions.push(createBurnCheckedInstruction(ata,mint,user,BigInt(base.toString()),token.decimals,[],mintInfo.owner));
    checks.push({address:mint,ok:(a,b)=>a&&b&&raw(a).readBigUInt64LE(36)-raw(b).readBigUInt64LE(36)===BigInt(base.toString())});
  } else {
    const l=await online.liquiditySolanaState(poolKey,user);
    const lp=BN.min(base.mul(pool.lpSupply).div(s.poolBaseAmount),trading.sub(maxQuote).mul(pool.lpSupply).div(s.poolQuoteAmount)).muln(96).divn(100);
    if(lp.lten(0)) return "waiting_market";
    instructions.push(...await PUMP_AMM_SDK.depositInstructions(l,lp,0.5));
    checks.push({address:l.userPoolTokenAccount,ok:(a,b)=>b&&raw(b).subarray(0,32).equals(pool.lpMint.toBuffer())&&
      raw(b).subarray(32,64).equals(user.toBuffer())&&raw(b).readBigUInt64LE(64)-(a?raw(a).readBigUInt64LE(64):0n)===BigInt(lp.toString())});
  }
  return {instructions,checks,signers:[wallet],kind:burn?"buyback_burn":"liquidity",mint,budget,owner:user.toBase58()};
}
async function trade(rpc,mm,mint,source,seed,burn,guard) {
  const plan=await planTrade(rpc,mm,mint,source,seed,burn,await rpc.getBalance(source));
  return typeof plan==="string" ? plan : submit(rpc,mm,{...plan,guard});
}
module.exports={trade,planTrade,spend,delta};
