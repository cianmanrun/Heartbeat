const fs=require("node:fs");
const crypto=require("node:crypto");
const path=require("node:path");
const nacl=require("tweetnacl");
const {transport}=require("./network.cjs");
const {Connection,Keypair,PublicKey,SystemProgram}=require("@solana/web3.js");
const {PUMP_FEE_PROGRAM_ID,PUMP_SDK,OnlinePumpSdk}=require("@pump-fun/pump-sdk");
const {verifyMarket,verifyLock,ruleAddresses}=require("../beat-feed/lib/launch.cjs");
const identity=require("../beat-feed/authority.json");
const {submit,reconcile,readReceipts,usage}=require("./transactions.cjs");
const {trade,spend,delta}=require("./pool.cjs");
const endpoint="https://hertzline-market-feed.vercel.app/api/creator?action=";
async function request(action,body,mm) {
  const payload=body ? JSON.stringify({...body,time:Date.now()}) : undefined;
  const headers=payload ? {"Content-Type":"application/json","x-hertz-signature":Buffer.from(
    nacl.sign.detached(Buffer.from("Hertzline executor v1\n"+payload),mm.secretKey)).toString("base64")} : {};
  const response=await transport(endpoint+action,{method:payload?"POST":"GET",headers,body:payload});
  if (!response.ok) throw Error("Service "+action+" returned "+response.status);
  return response.json();
}
async function registry(mm) {
  const found=new Map();
  for (const kind of ["launch","direct"]) {
    let cursor="0";
    do {
      const page=await request("operator",{op:"registry",kind,cursor},mm);
      for (const r of page.records) found.set(r.kind+":"+r.mint,r);
      cursor=page.cursor;
    } while (cursor!=="0");
  }
  return [...found.values()];
}
async function inspect(rpc,r,mm,reserve) {
  const mint=new PublicKey(r.mint);
  const address=await PublicKey.createWithSeed(mm.publicKey,r.seed,SystemProgram.programId);
  if (!/^[0-9a-f]{32}$/.test(r.seed) || address.toBase58()!==r.address || address.equals(reserve)) throw Error("Custody mismatch");
  const accounts=await rpc.getMultipleAccountsInfo(ruleAddresses(mint),"finalized");
  if (!accounts[0]) return null;
  verifyMarket(accounts,mint);
  if(r.kind==="launch") verifyLock(accounts[2],mint,address,reserve);
  else {
    if(!accounts[2]?.owner.equals(PUMP_FEE_PROGRAM_ID)) throw Error("Invalid fee program");
    const c=PUMP_SDK.decodeSharingConfig(accounts[2]);
    if(!c.mint.equals(mint)||!c.adminRevoked||c.shareholders.length!==1||c.shareholders[0].shareBps!==10000||
        !c.shareholders[0].address.equals(address)) throw Error("Invalid direct fee lock");
  }
  return {mint,address,seed:r.seed,direct:r.kind==="direct"};
}
async function project(rpc,mm,reserve,p) {
  const {mint,address,seed,direct}=p;
  let lpSource=address,lpSeed=seed;
  if(direct) {
    lpSeed=crypto.createHash("sha256").update("Hertzline/settled/v1/"+mint.toBase58()).digest("hex").slice(0,32);
    lpSource=await PublicKey.createWithSeed(mm.publicKey,lpSeed,SystemProgram.programId);
    const balance=await rpc.getBalance(address);
    const rent=await rpc.getMinimumBalanceForRentExemption(0);
    const gross=Math.min(balance,30000000);
    const amount=balance>gross && balance-gross<rent ? gross-rent : gross;
    if(amount>=10000000) {
      const part=Math.floor(amount/5);
      return submit(rpc,mm,{kind:"fee_split",mint,budget:amount,instructions:[
        spend(mm,address,seed,reserve,part),spend(mm,address,seed,lpSource,amount-part)],
        checks:[{address,ok:(a,b)=>delta(a,b)===-amount},{address:reserve,ok:(a,b)=>delta(a,b)===part},
          {address:lpSource,ok:(a,b)=>delta(a,b)===amount-part}]});
    }
  }
  const lp=await trade(rpc,mm,mint,lpSource,lpSeed,false);
  if(lp==="submitted") return lp;
  const sdk=new OnlinePumpSdk(rpc);
  const fees=await sdk.getMinimumDistributableFee(mint,mm.publicKey,{payer:mm.publicKey});
  if(!fees.canDistribute||fees.distributableFees.ltn(5000000)) return lp;
  const plan=await sdk.buildDistributeCreatorFeesInstructions(mint,{payer:mm.publicKey});
  const checks=[{address,ok:(a,b)=>delta(a,b)>0}];
  if(!direct) checks.push({address:reserve,ok:(a,b)=>delta(a,b)>0});
  return submit(rpc,mm,{kind:"fee_distribution",mint,instructions:plan.instructions,checks});
}
async function main() {
  const key=fs.readFileSync(0);
  const mm=Keypair.fromSecretKey(Uint8Array.from(key));
  key.fill(0);
  if(mm.publicKey.toBase58()!==identity.authority) throw Error("Operator mismatch");
  const reserve=await PublicKey.createWithSeed(mm.publicKey,"hertz-buyback-v1",SystemProgram.programId);
  if(reserve.toBase58()!==identity.buybackReserve) throw Error("Reserve mismatch");
  const rpc=new Connection("https://solana-rpc.publicnode.com",{commitment:"confirmed",fetch:transport,disableRetryOnRateLimit:true});
  if(await rpc.getGenesisHash()!=="5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d") throw Error("Wrong network");
  // The worker lock covers both cycles. Only the official market runs between full project scans.
  const scanId=crypto.randomUUID();
  await request("operator",{op:"scan-start",scanId},mm).catch(()=>{});
  const cachePath=path.join(__dirname,"state","project-scan.json");
  const previous=fs.existsSync(cachePath)?JSON.parse(fs.readFileSync(cachePath,"utf8")):null;
  const scanStart=Date.now();
  const full=!previous || previous.startedAt>scanStart || scanStart-previous.startedAt>=300000;
  const [records,info,mmBalance,reserveBalance]=await Promise.all([
    full?registry(mm):[],request("info"),rpc.getBalance(mm.publicKey),rpc.getBalance(reserve)]);
  if(info.buybackReserve!==identity.buybackReserve) throw Error("Remote custody mismatch");
  const status={scanId,projects:{},registered:records.length,verified:0,errors:0,projectsState:"idle",buyback:info.buybackMint?"checked":"awaiting_mint",
    mmLamports:String(mmBalance),reserveLamports:String(reserveBalance)};
  const pinned=()=>JSON.parse(fs.readFileSync(path.join(__dirname,"../web/market.json"),"utf8")).officialMint;
  const configured=pinned();
  const approved=configured&&configured===info.buybackMint?configured:null;
  const guard=async()=>!!approved&&approved===pinned()&&approved===(await request("info")).buybackMint;
  status.officialMint=approved;
  const prior=await reconcile(rpc,approved);
  const waiting=prior==="waiting_confirmation"||prior==="review_required";
  const funded=mmBalance>=5000000;
  let submitted=false;
  if(full && info.buybackMint) {
    if(info.buybackMint!==configured) status.buyback="review_required";
    else if(waiting) status.buyback=prior;
    else if(!funded) status.buyback="waiting_fee_payer";
    else {try {status.buyback=await trade(rpc,mm,new PublicKey(configured),reserve,"hertz-buyback-v1",true,guard);}
      catch {status.buyback="review_required";status.errors++;}}
    submitted=status.buyback==="submitted";
  }
  // Rotate the first project across scans to give smaller launches execution time.
  const start=records.length ? Math.floor(Date.now()/300000)%records.length : 0;
  for(let i=0;i<records.length;i++) {
    try {
      const p=await inspect(rpc,records[(start+i)%records.length],mm,reserve);
      if(!p){status.projects[records[(start+i)%records.length].mint]="waiting_market";continue;}
      status.verified++;
      const record=records[(start+i)%records.length];
      try {await request("operator",{op:"observe",mint:record.mint,kind:record.kind,address:record.address},mm);}
      catch {process.stderr.write("Directory observation deferred.\n");}
      if(!submitted) {
        status.projectsState=waiting ? prior : !funded ? "waiting_fee_payer" : await project(rpc,mm,reserve,p);
        status.projects[record.mint]=status.projectsState;
        submitted=status.projectsState==="submitted";
      }else status.projects[record.mint]="waiting_confirmation";
    } catch {status.errors++;status.projects[records[(start+i)%records.length].mint]="review_required";}
  }
  if(status.errors&&!submitted)status.projectsState="review_required";
  if(full && waiting)status.projectsState=prior;
  const projectSnapshot=full?{
    registered:status.registered,verified:status.verified,errors:status.errors,
    projects:status.projects,projectsState:status.projectsState,buyback:status.buyback,projectsCheckedAt:Date.now()
  }:previous.snapshot;
  Object.assign(status,projectSnapshot);
  status.officialState=!info.buybackMint?"awaiting_mint":!approved?"review_required":waiting?prior:!funded?"waiting_fee_payer":submitted?"waiting_confirmation":"idle";
  if(approved&&funded&&!waiting&&!submitted){
    status.decision={};
    try {status.officialState=await require("./official-mm.cjs").runOfficial(rpc,mm,new PublicKey(approved),mmBalance,guard,status.decision);}
    catch {status.officialState="review_required";status.errors++;}
  }
  let nextCheckAt=Number(process.env.HERTZ_NEXT_CHECK_MS);
  if(process.platform==="win32" && process.env.HERTZ_PYTHON){
    try{
      const {execFileSync}=require("node:child_process");
      nextCheckAt=Number(execFileSync(process.env.HERTZ_PYTHON,[path.join(__dirname,"schedule.py")],{encoding:"utf8",windowsHide:true,timeout:3500}).trim());
    }catch{nextCheckAt=NaN;}
  }
  if(process.platform==="linux" && process.env.CREDENTIALS_DIRECTORY){
    try{
      const {execFileSync}=require("node:child_process");
      const next=execFileSync("systemctl",["show","hertzline-mm.timer","--property=NextElapseUSecRealtime","--value"],{encoding:"utf8",timeout:1500});
      nextCheckAt=Date.parse(next.trim());
    }catch{nextCheckAt=NaN;}
  }
  if(Number.isSafeInteger(nextCheckAt)&&nextCheckAt>Date.now()){
    status.nextCheckAt=nextCheckAt;
  }
  const pendingPath=path.join(__dirname,"state","pending.json");
  if(fs.existsSync(pendingPath)){
    const {signature,mint,kind}=JSON.parse(fs.readFileSync(pendingPath,"utf8"));
    status.pending={signature,mint,kind};
  }
  const all=readReceipts();
  status.budget=usage(all);
  status.budget.groups={};
  for(const r of all.filter(r=>r.time>Date.now()-86400000)){
    const group=status.budget.groups[r.kind]??={count:0,used:0};
    group.count++;group.used+=r.budget;
  }
  const finalized=all.filter(r=>!r.failed);
  status.marketSources=finalized.filter(r=>r.mint===approved && (r.kind.startsWith("official_")||r.kind==="buyback_burn"))
    .slice(-120).map(r=>({signature:r.signature,source:r.kind==="buyback_burn"?"reserve":"inventory"}));
  status.receipts=finalized.slice(-5).reverse().map(({signature,kind,mint,slot})=>({signature,kind,mint,slot}));
  await request("operator",{op:"status",...status},mm);
  // Send finalized receipt metadata separately. Resume from the local append-only journal on restart.
  const cursorPath=path.join(__dirname,"state","published-receipts.json");
  const priorCursor=fs.existsSync(cursorPath)?JSON.parse(fs.readFileSync(cursorPath,"utf8")):null;
  const first=priorCursor?finalized.findIndex(r=>r.signature===priorCursor)+1:0;
  const batch=finalized.slice(first,first+48).map(({mint,kind,signature,time,slot,burnLedger,tokenDelta})=>
    ({mint,kind,signature,time,slot,burnLedger,tokenDelta}));
  if(batch.length){
    try{
      await request("operator",{op:"archive",batch},mm);
      fs.writeFileSync(cursorPath+".new",JSON.stringify(batch.at(-1).signature),{flush:true});
      fs.renameSync(cursorPath+".new",cursorPath);
    }catch{process.stderr.write("Receipt publication deferred.\n");}
  }
  if(full){
    fs.writeFileSync(cachePath+".new",JSON.stringify({startedAt:scanStart,snapshot:projectSnapshot}),{flush:true});
    fs.renameSync(cachePath+".new",cachePath);
  }
  process.stdout.write(JSON.stringify(status));
}
main().catch(e=>{process.stderr.write("Execution check failed: "+e.message.slice(0,180));process.exitCode=1;});
