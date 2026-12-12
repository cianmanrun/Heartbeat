const byId = id => document.getElementById(id);
const button = byId("connectWallet");
const list = byId("walletList");
const status = byId("st");
const accountLabel = byId("walletAccount");
const switchButton = byId("changeWallet");
const wallets = new Set();
let selected = null;
let account = null;
let stopWatching;
let busy = false;
const service = "https://hertzline-market-feed.vercel.app/api/creator";
const mainnet = "solana:mainnet";
async function request(action, options, extra = "") {
  const response = await fetch(service + "?action=" + action + extra, { ...options, cache:"no-store", signal:AbortSignal.timeout(45000) });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Hertzline service unavailable.");
  return result;
}
function launchReady(wallet) {
  return wallet.features["solana:signMessage"] && wallet.features["solana:signAndSendTransaction"];
}
async function checkAvailability() {
  const current = selected;
  button.disabled = true;
  button.textContent = "Checking launch";
  try {
    const {open} = await request("info");
    if (!selected || selected !== current) return;
    if (!open) throw Error("Mainnet launch awaits the Hertzline fee service.");
    if (!launchReady(selected)) throw Error("Choose a Solana wallet that supports message approval and transaction signing.");
    button.disabled = false;
    button.textContent = "Launch coin";
    status.textContent = "";
  } catch (error) {
    if (current !== selected) return;
    button.disabled = false;
    button.textContent = "Check availability";
    status.textContent = error.message || "Service unavailable.";
  }
}


function disconnectView() {
  stopWatching?.();
  stopWatching = null;
  selected = account = null;
  accountLabel.hidden = switchButton.hidden = true;
  button.textContent = "Connect wallet";
  button.disabled = false;
}
function selectAccount(wallet, accounts) {
  const found = accounts.find(item => item.chains.includes("solana:mainnet"));
  if (!found) { disconnectView(); return false; }
  selected = wallet;
  account = found;
  accountLabel.textContent = found.address.slice(0, 5) + "..." + found.address.slice(-5);
  accountLabel.title = found.address;
  accountLabel.hidden = switchButton.hidden = false;
  return true;
}
function walletOptions() {
  list.replaceChildren();
  list.hidden = false;
  const compatible = [...wallets].filter(wallet =>
    wallet.chains?.includes("solana:mainnet") && wallet.features?.["standard:connect"]);
  if (!compatible.length) {
    list.append("Open this page in a Solana wallet browser, or install ");
    for (const [name,url] of [["Phantom","https://phantom.com/download"],["Solflare","https://www.solflare.com/download/"]]) {
      const link = document.createElement("a");
      link.href = url; link.textContent = name; link.target = "_blank"; link.rel = "noopener noreferrer";
      list.append(link, " ");
    }
    return;
  }
  for (const wallet of compatible) {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "btn q";
    option.textContent = wallet.name;
    option.onclick = async () => {
      if (busy) return;
      busy = true;
      try {
        const { accounts } = await wallet.features["standard:connect"].connect();
        if (!selectAccount(wallet, accounts)) throw Error("Choose a Solana mainnet account.");
        list.hidden = true;
        await checkAvailability();
        stopWatching = wallet.features["standard:events"]?.on("change", changes => {
          if (changes.accounts && !selectAccount(wallet, changes.accounts)) status.textContent = "Wallet disconnected.";
        });
      } catch (error) { status.textContent = error.message || "Connection declined."; }
      finally { busy = false; }
    };
    list.append(option);
  }
}
const api = Object.freeze({ register(...items) {
  items.forEach(wallet => wallets.add(wallet));
  if (!list.hidden && !selected) walletOptions();
  return () => { items.forEach(wallet => wallets.delete(wallet)); if (!list.hidden) walletOptions(); };
}});
window.addEventListener("wallet-standard:register-wallet", event => event.detail(api));
window.dispatchEvent(new CustomEvent("wallet-standard:app-ready", {detail:api}));
button.onclick = () => {
  if (!account) return walletOptions();
  if (button.textContent !== "Launch coin") return checkAvailability();
  return launch();
};
switchButton.onclick = async () => {
  const wallet = selected;
  disconnectView();
  try { await wallet?.features["standard:disconnect"]?.disconnect(); } catch {}
  status.textContent = "";
  walletOptions();
};
function bytes64(bytes) {
  return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(""));
}
async function digest(input) {
  const bytes = await crypto.subtle.digest("SHA-256",input);
  return Array.from(new Uint8Array(bytes),byte => byte.toString(16).padStart(2,"0")).join("");
}
function lamports() {
  const preset = document.querySelector("#buys [aria-pressed=true]");
  const text = byId("fBuy").value.trim() || preset?.dataset.buy || "0";
  if (!/^\d+(?:\.\d{1,9})?$/.test(text)) throw Error("Enter a SOL amount with up to nine decimals.");
  const [sol, fraction=""] = text.split(".");
  const value = BigInt(sol)*1000000000n + BigInt(fraction.padEnd(9,"0"));
  if (value>50000000000n) throw Error("First buy is limited to 50 SOL.");
  return String(value);
}
function receipt(mint) {
  const link = document.createElement("a");
  link.href = "https://pump.fun/coin/" + mint; link.target = "_blank"; link.rel="noopener noreferrer";
  link.textContent = "View coin on pump.fun";
  const directory=document.createElement("a");
  directory.href=new URL("../c/?mint="+encodeURIComponent(mint),location.href).href;
  directory.textContent="View on Hertzline";
  status.replaceChildren("Launch and creator-fee lock confirmed. ",directory," · ",link);
}
async function launch() {
  if (busy || !byId("lf").reportValidity()) return;
  const current = account, wallet = selected;
  busy = true;
  button.disabled = switchButton.disabled = true;
  try {
    const file = byId("fImg").files[0];
    if (!file || file.size > 4*1024*1024) throw Error("Choose a token image up to 4 MB.");
    const encoder = new TextEncoder();
    const data = { owner:current.address, name:byId("fName").value.trim(),
      symbol:byId("fSym").value.trim().toUpperCase(), description:byId("fDesc").value.trim(),
      website:byId("fWeb").value.trim(), twitter:byId("fX").value.trim(), telegram:byId("fTg").value.trim(),
      firstBuy:lamports(), mediaType:file.type, imageHash:await digest(await file.arrayBuffer()) };
    if (!data.name || encoder.encode(data.name).length>32 || !/^[A-Z0-9]{1,10}$/.test(data.symbol)) throw Error("Use a name up to 32 bytes and a 1-10 character alphanumeric ticker.");
    const key = "hertzline:launch:" + await digest(encoder.encode(JSON.stringify(data)));
    const state = JSON.parse(localStorage.getItem(key) || "null") || {id:crypto.randomUUID()};
    localStorage.setItem(key,JSON.stringify(state));
    if (state.mint) {
      const checked = await request("confirm", {}, "&mint=" + encodeURIComponent(state.mint));
      if (checked.confirmed) { receipt(state.mint); return; }
    }
    const details = {...data,id:state.id,time:Date.now()};
    const json = JSON.stringify(details);
    status.textContent = "Approve the token details in your wallet.";
    const [approved] = await wallet.features["solana:signMessage"].signMessage({account:current,
      message:encoder.encode("Hertzline launch preparation\n" + json)});
    status.textContent = "Checking the launch and permanent 80/20 fee lock on Solana.";
    const prepared = await request("build",{method:"POST",headers:{"Content-Type":"application/octet-stream",
      "X-Hertz-Details":bytes64(encoder.encode(json)),"X-Hertz-Signature":bytes64(approved.signature)},body:file});
    if (prepared.confirmed) { receipt(prepared.mint); return; }
    if (account?.address !== current.address || selected !== wallet) throw Error("Wallet changed. Reconnect before signing.");
    state.mint=prepared.mint; localStorage.setItem(key,JSON.stringify(state));
    status.textContent = "Review the creation transaction in your wallet.";
    await wallet.features["solana:signAndSendTransaction"].signAndSendTransaction({account:current,chain:mainnet,
      transaction:Uint8Array.from(atob(prepared.transaction),char=>char.charCodeAt(0))});
    status.textContent = "Waiting for the mint and locked fee recipients to confirm.";
    for (let attempt=0;attempt<15;attempt++) {
      await new Promise(done=>setTimeout(done,2000));
      const checked=await request("confirm",{},"&mint="+encodeURIComponent(state.mint));
      if (checked.confirmed) { receipt(state.mint); return; }
    }
    status.textContent = "Confirmation pending for " + state.mint + ". Retry to check this same mint.";
  } catch(error) { status.textContent=error.message || "Launch interrupted. Retry with the same token details."; }
  finally { busy=false;button.disabled=switchButton.disabled=false; }
}
const getWallet = byId("getProjectWallet");
function renderProjects() {
  const projects = JSON.parse(localStorage.getItem("hertzline:direct") || "[]");
  getWallet.textContent = projects.length ? "Get a wallet for another project" : "Get a wallet";
  byId("projectWallets").replaceChildren(...projects.map(({id,address},index) => {
    const section=document.createElement("div");
    section.className="proj";
    const label=document.createElement("div");
    label.className="k";label.textContent="Project " + (index+1) + " fee wallet";
    const mark=document.createElement("img");mark.width=16;mark.height=8;mark.className="wallet-mark";mark.alt="";mark.src=new URL("./wallet-mark.svg?v=pulse1",import.meta.url);label.prepend(mark);
    const copy=document.createElement("button");
    copy.type="button";copy.className="addr";copy.textContent=address;copy.title="Copy address";
    copy.onclick=async()=>{try{await navigator.clipboard.writeText(address);byId("directStatus").textContent="Address copied.";}catch{byId("directStatus").textContent="Copy the address shown below.";}};
    const form = document.createElement("form"), input = document.createElement("input");
    form.className = "paste";
    input.placeholder = "Token mint"; input.required = true; input.setAttribute("aria-label","Token mint");
    const check = document.createElement("button"); check.type = "submit"; check.className = "btn q"; check.textContent = "Check fee lock";
    form.append(input,check);
    const result = document.createElement("p"); result.className="st"; result.setAttribute("role","status");
    form.onsubmit = async event => {
      event.preventDefault();
      check.disabled = true;
      try {
        const state = await request("direct-check",{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({id,mint:input.value.trim()})});
        result.textContent = state.locked ? "Confirmed: 100% locked to this project wallet." : "Waiting for the on-chain fee lock.";
      } catch(error) { result.textContent=error.message; }
      finally { check.disabled=false; }
    };
    section.append(label,copy,form,result);return section;
  }));
}
getWallet.onclick = async () => {
  getWallet.disabled=true;
  try {
    const pendingKey="hertzline:direct:pending";
    const id=localStorage.getItem(pendingKey) || crypto.randomUUID();
    localStorage.setItem(pendingKey,id);
    const {address}=await request("wallet",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id})});
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) throw Error("Invalid project wallet response.");
    const projects=JSON.parse(localStorage.getItem("hertzline:direct") || "[]");
    if (!projects.some(item=>item.address===address)) projects.push({id,address});
    localStorage.setItem("hertzline:direct",JSON.stringify(projects));localStorage.removeItem(pendingKey);
    renderProjects();byId("directStatus").textContent="Dedicated wallet allocated.";
  } catch(error) { byId("directStatus").textContent=error.message || "Project wallet service unavailable."; }
  finally {getWallet.disabled=false;}
};
try { renderProjects(); } catch { byId("directStatus").textContent="Browser storage is unavailable."; }

request("reserve").then(data => {
  if (!/^\d+$/.test(data.lamports)) return;
  const sol = new Intl.NumberFormat("en-US",{maximumFractionDigits:9}).format(Number(data.lamports)/1e9);
  byId("reserveState").textContent = "Reserve balance: " + sol + " SOL. " +
    (data.officialMint ? "Burn receipts pending verification." : "Verified HERTZLINE burns: 0. Official mint pending.");
}).catch(() => { byId("reserveState").textContent="Reserve balance unavailable. View the reserve address on Solscan."; });

async function showExecution() {
  const panel=byId("executionState");
  try {
    const {latest,fresh}=await request("execution");
    if(!latest) {panel.textContent="Waiting for the first mainnet scan.";return;}
    const labels={idle:"Waiting for an eligible launch.", waiting_fees:"Waiting for project fees.",
      waiting_market:"Waiting for an eligible PumpSwap pool.",waiting_fee_payer:"Waiting for network fee funding.",
      waiting_confirmation:"Awaiting onchain confirmation.",review_required:"Execution needs review.",
      submitted:"Transaction submitted.",checked:"Mainnet checks completed."};
    const time=new Date(latest.projectsCheckedAt??latest.checkedAt).toLocaleString();
    panel.textContent=(fresh?"Last mainnet check: ":"Last recorded check (updates delayed): ")+time+". "+
      latest.verified+" verified "+(latest.verified===1?"launch. ":"launches. ")+(labels[latest.projectsState] || "");
    if(latest.officialState){
      const official={awaiting_mint:"Waiting for the official mint.",idle:"Monitoring inventory.",waiting_market:"Waiting for a supported SOL market."};
      panel.append(" HERTZLINE MM · "+(official[latest.officialState]||labels[latest.officialState]));
    }
    for(const receipt of latest.receipts || []) {
      const link=document.createElement("a");
      link.href="https://solscan.io/tx/"+receipt.signature;link.target="_blank";link.rel="noopener noreferrer";
      link.textContent=({fee_distribution:"Fee distribution",fee_split:"Fee split",liquidity:"Liquidity deposit",buyback_burn:"Buyback and burn",
        official_buy:"Buy",official_support:"Support",official_step:"Step",official_return:"Return",official_burn:"Burn"})[receipt.kind];
      panel.append(" · ",link);
    }
  } catch {panel.textContent="Mainnet execution status is currently unavailable.";}
}
showExecution();
setInterval(()=>{if(!document.hidden)showExecution();},60000);
