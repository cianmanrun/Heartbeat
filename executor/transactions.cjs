const fs = require("node:fs");
const path = require("node:path");
const bs58 = require("bs58").default;
const { PublicKey,TransactionMessage,VersionedTransaction,ComputeBudgetProgram }=require("@solana/web3.js");
const directory=path.join(__dirname,"state");
fs.mkdirSync(directory,{recursive:true});
const pending=path.join(directory,"pending.json");
const receipts=path.join(directory,"receipts.ndjson");
function readReceipts() {
  if (!fs.existsSync(receipts)) return [];
  return fs.readFileSync(receipts,"utf8").trim().split("\n").filter(Boolean).map(line=>JSON.parse(line));
}
const officialBuyCapLamports=5_000_000_000, officialSellCapLamports=10000000;
const inventoryActions=new Set(["official_buy","official_support","official_step","official_return","official_burn"]);
function withinBudget(kind,budget,day) {
  if(!Number.isSafeInteger(budget)||budget<0)return false;
  return inventoryActions.has(kind) || (day.count<12 && day.used+budget<=120000000);
}
function usage(receipts=readReceipts(),now=Date.now()) {
  const recent=receipts.filter(r=>r.time>now-86400000 && !inventoryActions.has(r.kind));
  return {count:recent.length,used:recent.reduce((sum,r)=>sum+r.budget,0)};
}
async function reconcile(rpc,approvedMint) {
  if (!fs.existsSync(pending)) return null;
  const p=JSON.parse(fs.readFileSync(pending,"utf8"));
  const {value:[status]}=await rpc.getSignatureStatuses([p.signature],{searchTransactionHistory:true});
  if (status?.confirmationStatus==="finalized") {
    if (!readReceipts().some(r=>r.signature===p.signature)) {
      const {wire,...receipt}=p;
      fs.appendFileSync(receipts,JSON.stringify({...receipt,slot:status.slot,failed:!!status.err,time:Date.now()})+"\n",{flush:true});
    }
    fs.unlinkSync(pending);
    return status.err ? "review_required" : "checked";
  }
  if (!status && await rpc.getBlockHeight("finalized")>p.lastValidBlockHeight) return "review_required";
  if (!status && !p.sourceSignature && (!(p.kind.startsWith("official_")||p.kind==="buyback_burn")||p.mint===approvedMint))
    await rpc.sendRawTransaction(Buffer.from(p.wire,"base64"),{maxRetries:1,preflightCommitment:"confirmed"});
  return "waiting_confirmation";
}
async function submit(rpc,mm,{instructions,signers=[],checks,kind,mint,budget=0,owner=null,officialDebit=0,burnLedger="0",tokenDelta="0",guard,sourceSignature,sourceSignatures,checkSignal,simulationLimit}) {
  if (fs.existsSync(pending)) throw Error("Outstanding transaction");
  const day=usage();
  const buying=kind==="official_buy" || kind==="official_support";
  const selling=kind==="official_step" || kind==="official_return";
  if ((buying && budget>officialBuyCapLamports) || (selling && budget>officialSellCapLamports))throw Error("Official swap exceeds order size");
  if (!withinBudget(kind,budget,day)) return "budget_limit";
  const payer=mm.publicKey;
  const lookupKeys=["Hyif6eWb8x88RVrvjPfabsgRYnwkVnyByEXTVTXbUcyP","A4yiwQvqAwKxfMqHQhJS8r5iB6yhWs2RsN7tiewjhCtH"];
  const tables=(await Promise.all(lookupKeys.map(async k=>(await rpc.getAddressLookupTable(new PublicKey(k))).value))).filter(t=>t?.isActive());
  const {blockhash,lastValidBlockHeight}=await rpc.getLatestBlockhash();
  const message=new TransactionMessage({payerKey:payer,recentBlockhash:blockhash,instructions:[
    ComputeBudgetProgram.setComputeUnitLimit({units:1200000}),...instructions]}).compileToV0Message(tables);
  const tx=new VersionedTransaction(message);
  tx.sign([mm,...signers]);
  const bytes=Buffer.from(tx.serialize());
  if (bytes.length>1232) throw Error("Transaction exceeds network packet limit");
  const addresses=[payer,...checks.map(c=>c.address),...(simulationLimit?.addresses||[])];
  const before=await rpc.getMultipleAccountsInfoAndContext(addresses);
  const fee=(await rpc.getFeeForMessage(message)).value;
  if (!fee || fee>30000) throw Error("Unexpected network fee");
  const {value}=await rpc.simulateTransaction(tx,{commitment:"confirmed",minContextSlot:before.context.slot,sigVerify:true,
    accounts:{encoding:"base64",addresses:addresses.map(a=>a.toBase58())}});
  if (value.err || !value.accounts || !before.value[0] || !value.accounts[0]) throw Error("Transaction simulation failed");
  // Fee sweeps may initialize program accounts. Bound every debit from the operator independently of project funds.
  if(!Number.isSafeInteger(officialDebit)||officialDebit<0||officialDebit>officialBuyCapLamports||
     (officialDebit&&(!buying||officialDebit>budget)))throw Error("Invalid official treasury debit");
  if (before.value[0].lamports-value.accounts[0].lamports>fee+3000000+officialDebit) throw Error("Fee payer debit exceeded");
  checks.forEach((c,i)=>{if (!c.ok(before.value[i+1],value.accounts[i+1])) throw Error("Simulated settlement mismatch");});
  if(simulationLimit&&!simulationLimit.ok(value.accounts[0],value.accounts.slice(1+checks.length)))return "inventory_limit";
  if(guard&&!await guard())throw Error("Official mint changed");
  if(checkSignal && !await checkSignal())return "idle";
  const signature=bs58.encode(tx.signatures[0]);
  const tmp=pending+".new";
  fs.writeFileSync(tmp,JSON.stringify({signature,sourceSignature,sourceSignatures,lastValidBlockHeight,kind,mint:mint.toBase58(),owner,budget,burnLedger,tokenDelta,wire:bytes.toString("base64")}),{flush:true});
  fs.renameSync(tmp,pending);
  const sent=await rpc.sendRawTransaction(bytes,{maxRetries:1,preflightCommitment:"confirmed",minContextSlot:before.context.slot});
  if (sent!==signature) throw Error("Unexpected transaction signature");
  return "submitted";
}
module.exports={submit,reconcile,usage,readReceipts,withinBudget,officialBuyCapLamports,officialSellCapLamports};
