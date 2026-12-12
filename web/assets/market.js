import {setCandles} from "./candles.js";

const api = "https://api.geckoterminal.com/api/v2/networks/solana";
const sol = "So11111111111111111111111111111111111111112";
const usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const referencePool = "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
const mint = document.body.dataset.mint;
const reference = !mint;
const base = mint || sol;
const quote = reference ? "USDC" : "SOL";
const symbol = reference ? "SOL" : "$HERTZ";
const pairName = symbol + " / " + quote;
const key = "hertzline.pool.v1." + base;
const el = id => document.getElementById(id);
const compact = new Intl.NumberFormat("en", {notation:"compact", maximumFractionDigits:2});
const timestamp = value => new Date(value).toLocaleString([], {month:"short",day:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit"});
let poolId = reference ? referencePool : null;
let state, parsedTrades = [], interval = 60, pending = false;

el("pair-label").textContent = pairName + (reference ? " · Orca reference market" : " · PumpSwap market");
el("trade-label").textContent = pairName + " swaps";
el("market-source").textContent = reference ? "Reference market · GeckoTerminal" : "Pool data · GeckoTerminal";
el("pool-name").textContent = symbol;

function validPool(pool) {
  const r = pool?.relationships;
  return pool?.attributes?.address && (!reference || pool.attributes.address === referencePool) &&
    r?.base_token?.data?.id === "solana_" + base &&
    r?.quote_token?.data?.id === "solana_" + (reference ? usdc : sol) &&
    r?.dex?.data?.id === (reference ? "orca" : "pumpswap");
}

async function read(url) {
  const res = await fetch(url, {signal:AbortSignal.timeout(12000)});
  if (!res.ok) throw Error("Data source returned " + res.status);
  return res.json();
}

function chart() {
  if (!state) return;
  const rows = interval < 60
    ? parsedTrades.map(t=>[Math.floor(t.time/1000),t.price,t.price,t.price,t.price])
    : state.minutes.slice().reverse();
  setCandles(rows, interval, quote);
  el("notice").hidden = rows.length > 0;
  if (!rows.length) el("notice").textContent = "No recorded trades for this interval.";
}

function status(label) {
  el("freshness").textContent = label + (state ? " · " + timestamp(state.asOf) : "");
}

function apply(data, label) {
  if (!validPool(data.pool) || !Array.isArray(data.minutes) || !Array.isArray(data.trades) ||
      !Number.isFinite(Date.parse(data.asOf))) throw Error("Invalid pool response");
  const a = data.pool.attributes;
  parsedTrades = data.trades.filter(t=>!t.is_anomalous).flatMap(t => {
    const buy = t.to_token_address === base;
    const expected = reference ? usdc : sol;
    if (!(buy ? t.from_token_address===expected : t.from_token_address===base && t.to_token_address===expected)) return [];
    const amount = Number(buy ? t.to_token_amount : t.from_token_amount);
    const price = Number(buy ? t.from_token_amount : t.to_token_amount) / amount;
    const time = Date.parse(t.block_timestamp);
    if (!(amount>0 && price>0 && Number.isFinite(price) && Number.isFinite(time))) return [];
    return [{buy, amount, price, time, hash:t.tx_hash}];
  }).sort((a,b)=>a.time-b.time);
  state = data;
  const display = (id, v, format) => {
    el(id).textContent = v != null && Number.isFinite(Number(v)) ? format(Number(v)) : "—";
  };
  display("price",a.base_token_price_usd,n=>n.toLocaleString("en",{maximumSignificantDigits:6}));
  display("change",a.price_change_percentage?.h24,n=>(n>0?"+":"")+n.toFixed(2));
  display("volume",a.volume_usd?.h24,n=>compact.format(n));
  display("depth",a.reserve_in_usd,n=>compact.format(n));
  const fragment = document.createDocumentFragment();
  for (const trade of parsedTrades.slice(-50).reverse()) {
    const row = document.createElement("a");
    row.className = "r";
    if (/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(trade.hash)) {
      row.href = "https://solscan.io/tx/"+trade.hash;
      row.target = "_blank"; row.rel="noopener";
    }
    row.title = timestamp(trade.time)+" · "+trade.amount+" "+symbol+" at "+trade.price+" "+quote;
    const cells = [new Date(trade.time).toLocaleTimeString(),trade.buy?"Buy":"Sell",Number(trade.amount.toPrecision(5))+" "+symbol,Number(trade.price.toPrecision(6))];
    for (const [i,value] of cells.entries()) {
      const span=document.createElement("span");
      if (i===1) span.className=trade.buy?"buy":"sell";
      span.textContent=String(value);row.append(span);
    }
    fragment.append(row);
  }
  if (!fragment.childNodes.length) fragment.append("No recent swaps.");
  el("trades").replaceChildren(fragment);
  chart();status(label);
}

async function refresh() {
  if (pending || document.hidden) return;
  pending = true;
  try {
    if (!poolId) {
      const response = await read(api+"/tokens/"+mint+"/pools");
      const pools = response.data.filter(validPool).sort((a,b)=>Number(b.attributes.reserve_in_usd)-Number(a.attributes.reserve_in_usd));
      if (!pools.length) {
        if (!state) el("notice").textContent = "Waiting for an indexed $HERTZ / SOL PumpSwap pool.";
        status(state?"Saved data · pool lookup pending":"Awaiting pool"); return;
      }
      poolId = pools[0].attributes.address;
    }
    const path = api+"/pools/"+poolId;
    const [p,m,t] = await Promise.all([read(path),read(path+"/ohlcv/minute?aggregate=1&limit=720&currency=token&token=base"),read(path+"/trades")]);
    const data = {pool:p.data, minutes:m.data.attributes.ohlcv_list, trades:t.data.map(row=>row.attributes), asOf:new Date().toISOString()};
    apply(data,"Updated");
    try {localStorage.setItem(key,JSON.stringify(data));} catch {}
  } catch {
    if (!reference) poolId=null;
    if (!state) el("notice").textContent = "Market feed unavailable. Retrying automatically.";
    status(state?"Saved data · retrying":"Reconnecting");
  } finally {pending=false;}
}

for (const button of el("tf").querySelectorAll("button")) {
  button.addEventListener("click",()=>{
    interval=Number(button.dataset.seconds);
    el("tf").querySelector('[aria-pressed="true"]').setAttribute("aria-pressed","false");
    button.setAttribute("aria-pressed","true");chart();
  });
}
try {
  const previous=localStorage.getItem(key);
  if (previous) apply(JSON.parse(previous),"Saved data");
} catch {}
if (reference && !state) {
  read(new URL("./reference.json",import.meta.url)).then(data=>{
    if (!state) apply(data,"Saved data");
  }).catch(()=>{});
}
refresh();
setInterval(refresh,30000);
document.addEventListener("visibilitychange",()=>{if (!document.hidden) refresh();});
for (const toggle of document.querySelectorAll("[data-panel]")) {
  toggle.addEventListener("click", () => {
    for (const item of document.querySelectorAll("[data-panel]")) {
      const selected = item === toggle;
      item.setAttribute("aria-pressed", String(selected));
      el(item.dataset.panel).hidden = !selected;
    }
  });
}
