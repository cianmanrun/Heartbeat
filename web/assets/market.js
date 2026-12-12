import { loadTrades, addTrades, units, showCurveQuote } from "./candles.js?v=curve3";
const selectedMarket = new URLSearchParams(location.search).get("market");
const isTestMarket = selectedMarket === "test" || (!selectedMarket && !document.body.dataset.mint);
const testMarket = document.getElementById("testMarket");
const mint = isTestMarket ? testMarket.dataset.mint : document.body.dataset.mint;
const symbol = isTestMarket ? "TEST" : "$HERTZ";
const curve = isTestMarket ? testMarket.dataset.pool : document.body.dataset.curve;
const venue = curve ? "pump.fun" : "PumpSwap";
testMarket.hidden = !isTestMarket;
if (isTestMarket) {
  document.title = "TEST Coin | Hertzline";
  document.getElementById("reserveView").hidden = true;
}
const quote = "SOL";
const pair = symbol + "/" + quote;
const el = (id) => document.getElementById(id);
const set = (id, text) => {
  el(id).textContent = text;
};
const labels = [...document.querySelectorAll(".stats .k")];
const headings = [
  "Last price",
  "24h volume",
  "24h high",
  "24h low",
  "Since last trade",
];
const ids = ["fee", "vol", "burn", "sup"];
const unitIds = ["feeU", "volU", "highUnit", "lowUnit"];
const metrics = { price: null, volume: null, high: null, low: null };
const seen = new Set();
let history = [];
let reserve = false;
let lastTradeAt = 0;
let lastStatsAt = 0;
let curveQuote = null;
units(symbol, quote);
set("fhT", pair + " trades");
function status(message) {
  set("marketStatus", message);
  if (!history.length) el("chartMessage").firstElementChild.textContent = message;
  set("fhT", pair + " trades · " + message);
}

function counters() {
  const names = reserve
    ? [
        "Creator fees",
        "Liquidity added",
        "Buy impact",
        "Sell impact",
        "Reserve status",
      ]
    : headings;
  labels.forEach((node, i) => {
    node.textContent = i === 0 && !reserve && !history.length && curveQuote
      ? (curveQuote.launch ? "Launch quote" : "Curve quote")
      : names[i];
  });
  const notes = reserve
    ? [
        "Received by reserve",
        "SOL side of deposits",
        "1 SOL quote",
        "1 SOL equivalent",
      ]
    : [
        curveQuote && !history.length ? "Slot " + curveQuote.slot : venue,
        pair + " · " + venue,
        "Rolling 24 hours",
        "Rolling 24 hours",
      ];
  const values = [metrics.price ?? curveQuote?.price, metrics.volume, metrics.high, metrics.low];
  ids.forEach((id, i) => {
    const value = values[i];
    const nano = !reserve && i !== 1 && value > 0 && value < 0.000001;
    const formatted =
      reserve || value == null
        ? "—"
        : (nano ? value * 1e9 : value).toLocaleString(
            "en-US",
            i === 1
              ? { maximumFractionDigits: 2 }
              : {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: nano ? 3 : value < 0.1 ? 8 : 4,
                },
          );
    const [whole, fraction] = formatted.split(".");
    set(id + "I", whole);
    set(id + "F", fraction ? "." + fraction : "");
    set(id + "S", notes[i]);
    set(
      unitIds[i],
      reserve
        ? ["SOL", "SOL", "%", "%"][i]
        : nano ? "nSOL" : [quote, "USD", quote, quote][i],
    );
  });
  if (reserve) {
    set("nbI", "—");
    set("nbF", "");
  }
  document.querySelector(".nb .u").textContent = reserve ? "" : "s";
}
el("reserveView").onclick = () => {
  reserve = !reserve;
  document.body.dataset.reserve = String(reserve);
  el("reserveView").setAttribute("aria-pressed", String(reserve));
  set("reserveView", reserve ? "Market" : "Reserve");
  if (reserve)
    document
      .querySelectorAll("#tm i")
      .forEach((node) => node.classList.remove("on"));
  counters();
};
counters();

function reconcile(trades) {
  const added = [];
  const existingSignatures = new Set(history.map(t => t.hash));
  for (const trade of trades) {
    if (
      !Number.isFinite(trade.time) ||
      !(trade.price > 0) ||
      !(trade.amount > 0) ||
      (trade.hash && existingSignatures.has(trade.hash)) || seen.has(trade.id)
    )
      continue;
    seen.add(trade.id);
    added.push(trade);
  }
  if (!added.length) return;
  added.sort((a, b) => a.time - b.time);
  const reset =
    !history.length ||
    added[0].time < history.at(-1).time ||
    history.length + added.length > 18000;
  if (reset) {
    history = history
      .concat(added)
      .sort((a, b) => a.time - b.time)
      .slice(-16000);
    seen.clear();
    for (const t of history) seen.add(t.id);
    loadTrades(history);
  } else {
    history.push(...added);
    addTrades(added);
  }
  el("chartMessage").hidden = true;
  el("tf").querySelectorAll("button:disabled").forEach(button => button.disabled = false);
  const newest = history.at(-1);
  lastTradeAt = newest.time;
  metrics.price = newest.price;
  el("cv").dataset.lastTrade = newest.id;
  counters();
}
async function read(url) {
  const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw Error(String(r.status));
  return r.json();
}
function applyStats(time, values) {
  if (time < lastStatsAt) return;
  lastStatsAt = time;
  for (const key of ["volume", "high", "low"]) {
    const value = values[key];
    metrics[key] = value != null && Number.isFinite(Number(value)) ? Number(value) : null;
  }
  counters();
}
function trackPool() {
  const api = "https://api.geckoterminal.com/api/v2/networks/solana";
  const sol = "So11111111111111111111111111111111111111112";
  let nextStatsAt = 0;
  let pool = curve || null;
  let pending = false;
  const cacheKey = "hertzline.confirmed.swaps." + mint;
  async function refresh() {
    if (pending || document.hidden) return;
    pending = true;
    try {
      if (!pool) {
        const { data } = await read(api + "/tokens/" + mint + "/pools");
        const matches = data.filter(
          (p) =>
            p.relationships?.dex?.data?.id === "pumpswap" &&
            p.relationships.base_token.data.id === "solana_" + mint &&
            p.relationships.quote_token.data.id === "solana_" + sol,
        );
        pool = matches.sort(
          (a, b) => b.attributes.reserve_in_usd - a.attributes.reserve_in_usd,
        )[0]?.attributes.address;
        if (!pool) {
          status("Awaiting indexed pool");
          return;
        }
        try {
          const saved = JSON.parse(localStorage.getItem(cacheKey));
          if (saved?.pool === pool && saved.mint === mint && Array.isArray(saved.trades)) {
            reconcile(saved.trades);
            applyStats(saved.statsAt, saved.stats);
          }
        } catch {}
      }
      const path = api + "/pools/" + pool;
      const { data } = await read(path + "/trades");
      const swaps = data
        .filter((row) => !row.attributes.is_anomalous)
        .flatMap((row) => {
          const a = row.attributes,
            buy = a.to_token_address === mint;
          if (
            buy
              ? a.from_token_address !== sol
              : a.from_token_address !== mint || a.to_token_address !== sol
          )
            return [];
          const amount = Number(buy ? a.to_token_amount : a.from_token_amount);
          return [
            {
              id: row.id,
              time: Date.parse(a.block_timestamp),
              price:
                Number(buy ? a.from_token_amount : a.to_token_amount) / amount,
              amount,
              buy,
              hash: a.tx_hash,
            },
          ];
        });
      reconcile(swaps);
      status(
        lastTradeAt
          ? "Last swap " + new Date(lastTradeAt).toLocaleTimeString()
          : "Awaiting first indexed trade",
      );
      if (Date.now() >= nextStatsAt) {
        nextStatsAt = Date.now() + 60000;
        const [summary, candles] = await Promise.allSettled([
          read(path),
          read(path + "/ohlcv/hour?aggregate=1&limit=25&currency=token&token=base"),
        ]);
        const rows = candles.value?.data?.attributes?.ohlcv_list?.filter(
          row => row[0] >= Date.now() / 1000 - 86400,
        );
        applyStats(Date.now(), {
          volume: summary.value?.data?.attributes?.volume_usd?.h24,
          high: rows?.length ? Math.max(...rows.map(row => row[2])) : null,
          low: rows?.length ? Math.min(...rows.map(row => row[3])) : null,
        });
      }
      try {
        localStorage.setItem(
          cacheKey,
          JSON.stringify({
            mint,
            pool,
            trades: history.slice(-1000),
            stats: metrics,
            statsAt: lastStatsAt,
          }),
        );
      } catch {}
    } catch {
      status(
        history.length
          ? "Last swap " +
              new Date(lastTradeAt).toLocaleTimeString() +
              " · retrying"
          : curveQuote ? "Trade index retrying" : "Trade feed unavailable - retrying",
      );
    } finally {
      pending = false;
    }
  }
  refresh();
  setInterval(refresh, 10000);
  document.addEventListener("visibilitychange", refresh);
}
el("tf").querySelectorAll("button").forEach(button => button.disabled = true);
if (mint) {
  status(isTestMarket ? "Checking indexed trades" : "Looking for the token pool");
  trackPool();
  if (curve) {
    import("./curve-feed.js").then(({watchCurve}) => watchCurve({
      mint, curve, recordedLaunch:isTestMarket,
      onTrades(trades) {
        reconcile(trades);
        if (trades.length) status("Last swap " + new Date(lastTradeAt).toLocaleTimeString());
      },
      onQuote(point) {
        curveQuote = point;
        if (!history.length) {
          showCurveQuote(point);
          el("chartMessage").hidden = true;
          counters();
        }
      },
    })).catch(() => { /* The indexed trade feed continues independently. */ });
  }
} else {
  status("Awaiting $HERTZ launch");
  el("testLink").hidden = false;
  el("previewLink").hidden = false;
}
