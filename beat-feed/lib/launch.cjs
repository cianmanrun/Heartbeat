const { ComputeBudgetProgram, TransactionMessage, VersionedTransaction, PublicKey } = require("@solana/web3.js");
const { TOKEN_2022_PROGRAM_ID, NATIVE_MINT, getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction } = require("@solana/spl-token");
const { OnlinePumpSdk, PUMP_SDK, PUMP_FEE_PROGRAM_ID, PUMP_PROGRAM_ID, bondingCurvePda, feeSharingConfigPda,
  getBuyTokenAmountFromSolAmount } = require("@pump-fun/pump-sdk");
const BN = require("bn.js");

function verifyLock(info, mint, liquidity, burn) {
  if (!info || !info.owner.equals(PUMP_FEE_PROGRAM_ID)) throw Error("Creator fee configuration is missing.");
  const config = PUMP_SDK.decodeSharingConfig(info);
  const expected = new Map([[liquidity.toBase58(), 8000], [burn.toBase58(), 2000]]);
  if (!config.mint.equals(mint) || !config.adminRevoked || config.shareholders.length !== 2 ||
      expected.size !== 2 || new Set(config.shareholders.map(s => s.address.toBase58())).size !== 2 ||
      !config.shareholders.every(s => expected.get(s.address.toBase58()) === s.shareBps)) {
    throw Error("On-chain fee lock does not match the Hertzline recipients.");
  }
}

function verifyMarket(infos, mint) {
  const [mintInfo, curveInfo] = infos;
  if (!mintInfo?.owner.equals(TOKEN_2022_PROGRAM_ID) || !curveInfo?.owner.equals(PUMP_PROGRAM_ID)) {
    throw Error("Mint or curve is not owned by the expected token and pump programs.");
  }
  const curve = PUMP_SDK.decodeBondingCurve(curveInfo);
  if (!curve.creator.equals(feeSharingConfigPda(mint)) ||
      !(curve.quoteMint.equals(PublicKey.default) || curve.quoteMint.equals(NATIVE_MINT))) {
    throw Error("Market does not have the expected SOL quote and creator vault.");
  }
}
function ruleAddresses(mint) {
  return [mint, bondingCurvePda(mint), feeSharingConfigPda(mint)];
}
async function instructions({ payer, mint, name, symbol, uri, liquidity, burn, firstBuy, rpc }) {
  const result = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1200000 }),
    await PUMP_SDK.createV2Instruction({ mint, name, symbol, uri, creator: payer, user: payer, mayhemMode: false }),
    await PUMP_SDK.createFeeSharingConfig({ creator: payer, mint, pool: null }),
    await PUMP_SDK.updateFeeShares({ authority: payer, mint, currentShareholders: [payer],
      newShareholders: [{ address: liquidity, shareBps: 8000 }, { address: burn, shareBps: 2000 }],
      bondingCurveComplete: false }),
  ];
  if (firstBuy === "0") return result;
  const sdk = new OnlinePumpSdk(rpc);
  const [global, feeConfig] = await Promise.all([sdk.fetchGlobal(), sdk.fetchFeeConfig()]);
  const solAmount = new BN(firstBuy);
  const amount = getBuyTokenAmountFromSolAmount({ global, feeConfig, mintSupply: null,
    bondingCurve: null, amount: solAmount, quoteMint: NATIVE_MINT });
  const tokenProgram = TOKEN_2022_PROGRAM_ID;
  const associated = getAssociatedTokenAddressSync(mint,payer,false,tokenProgram);
  const feeRecipient = [global.feeRecipient,...global.feeRecipients].find(key => !key.equals(PublicKey.default));
  const buybackFeeRecipient = global.buybackFeeRecipients.find(key => !key.equals(PublicKey.default));
  if (!feeRecipient || !buybackFeeRecipient) throw Error("Pump protocol fee settings are unavailable.");
  return result.concat(
    createAssociatedTokenAccountIdempotentInstruction(payer,associated,payer,mint,tokenProgram),
    await PUMP_SDK.getBuyInstructionRaw({user:payer,mint,creator:feeSharingConfigPda(mint),
      amount,solAmount,feeRecipient,buybackFeeRecipient,tokenProgram})
  );
}

async function prepare({ rpc, mintSigner, payer, lookupTables = [], ...form }) {
  const mint = mintSigner.publicKey;
  const ix = await instructions({ rpc, payer, mint, ...form });
  const { blockhash, lastValidBlockHeight } = await rpc.getLatestBlockhash("confirmed");
  const message = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: ix })
    .compileToV0Message(lookupTables);
  const tx = new VersionedTransaction(message);
  tx.sign([mintSigner]);
  const bytes = tx.serialize();
  if (bytes.length > 1232) throw Error("Launch transaction exceeds the packet limit. Check the address lookup table.");
  const addresses = [...ruleAddresses(mint),payer].map(key => key.toBase58());
  const balance=await rpc.getBalance(payer,"confirmed");
  const { value } = await rpc.simulateTransaction(tx, { commitment: "confirmed", sigVerify: false,
    accounts: { encoding: "base64", addresses } });
  if (value.err) throw Error("Solana rejected the launch simulation. Check the wallet balance and launch settings.");
  const infos = (value.accounts || []).map(info => info && ({
    ...info, owner: new PublicKey(info.owner), data: Buffer.from(info.data[0], "base64")
  }));
  verifyMarket(infos, mint);
  verifyLock(infos[2], mint, form.liquidity, form.burn);
  const estimatedDebit=balance-infos[3]?.lamports;
  return { liquidity:form.liquidity.toBase58(),reserve:form.burn.toBase58(),
    estimatedDebit:Number.isSafeInteger(estimatedDebit)&&estimatedDebit>=0?estimatedDebit:null,transaction: Buffer.from(bytes).toString("base64"), mint: mint.toBase58(), lastValidBlockHeight };
}

module.exports = { instructions, prepare, verifyLock, verifyMarket, ruleAddresses };
