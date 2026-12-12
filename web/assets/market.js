import { loadTrades, addTrades, units } from "./candles.js?v=rightfeed1";
const mint = document.body.dataset.mint;
const symbol = mint ? "$HERTZ" : "SOL";
const quote = mint ? "SOL" : "USD";
const venue = mint ? "PumpSwap" : "Kraken";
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
units(symbol, quote);
set("fhT", pair + " trades");
function status(message) {
  set("marketStatus", message);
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
  labels.forEach((node, i) => (node.textContent = names[i]));
  const notes = reserve
    ? [
        "Received by reserve",
        "SOL side of deposits",
        "1 SOL quote",
        "1 SOL equivalent",
      ]
    : [
        mint ? venue : venue + " reference market",
        pair + " · " + venue,
        "Rolling 24 hours",
        "Rolling 24 hours",
      ];
  const values = [metrics.price, metrics.volume, metrics.high, metrics.low];
  ids.forEach((id, i) => {
    const value = values[i];
    const formatted =
      reserve || value == null
        ? "—"
        : value.toLocaleString(
            "en-US",
            i === 1
              ? { maximumFractionDigits: 2 }
              : {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: value < 0.1 ? 8 : 4,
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
        : [quote, mint ? "USD" : symbol, quote, quote][i],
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
  for (const trade of trades) {
    if (
      !Number.isFinite(trade.time) ||
      !(trade.price > 0) ||
      !(trade.amount > 0) ||
      seen.has(trade.id)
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
    if (value != null && Number.isFinite(Number(value)))
      metrics[key] = Number(value);
  }
  counters();
}
function krakenRecords(rows) {
  return rows.map((r) => ({
    id: String(r[6]),
    price: Number(r[0]),
    amount: Number(r[1]),
    time: Number(r[2]) * 1000,
    buy: r[3] === "b",
  }));
}
function kraken() {
  const endpoint = "https://api.kraken.com/0/public/";
  let socket,
    timer,
    watchdog,
    polling = false,
    suspended = false,
    backoff = 1000;
  const liveOrTime = () =>
    Date.now() - lastTradeAt < 25000
      ? "Live"
      : "Last trade " + new Date(lastTradeAt).toLocaleTimeString();
  async function poll() {
    if (polling || suspended || document.hidden) return;
    polling = true;
    try {
      const r = await read(endpoint + "Trades?pair=SOLUSD&count=1000");
      if (r.error.length) throw Error(r.error[0]);
      reconcile(krakenRecords(r.result.SOLUSD));
      status(liveOrTime());
    } catch {
      if (socket?.readyState !== 1 && history.length)
        status("Saved · " + new Date(lastTradeAt).toLocaleString());
    } finally {
      polling = false;
    }
  }
  function connect() {
    if (suspended) return;
    const ws = new WebSocket("wss://ws.kraken.com/v2");
    socket = ws;
    const arm = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => ws.close(), 16000);
    };
    arm();
    ws.onopen = () => {
      for (const channel of ["trade", "ticker"])
        ws.send(
          JSON.stringify({
            method: "subscribe",
            params: { channel, symbol: ["SOL/USD"], snapshot: true },
          }),
        );
    };
    ws.onmessage = (e) => {
      if (socket !== ws) return;
      arm();
      const msg = JSON.parse(e.data);
      if (msg.channel === "trade") {
        reconcile(
          msg.data.map((t) => ({
            id: String(t.trade_id),
            time: Date.parse(t.timestamp),
            price: t.price,
            amount: t.qty,
            buy: t.side === "buy",
          })),
        );
        status(liveOrTime());
        backoff = 1000;
      }
      if (msg.channel === "ticker") {
        const t = msg.data[0];
        applyStats(Date.now(), { volume: t.volume, high: t.high, low: t.low });
      }
    };
    ws.onerror = () => ws.close();
    ws.onclose = () => {
      if (ws !== socket) return;
      clearTimeout(watchdog);
      if (suspended) return;
      status("Reconnecting");
      poll();
      timer = setTimeout(connect, backoff);
      backoff = Math.min(15000, backoff * 2);
    };
  }
  read(new URL("./reference.json?v=kraken1", import.meta.url))
    .then((data) => {
      if (!history.length) {
        reconcile(krakenRecords(data.trades));
        status("Saved · " + new Date(lastTradeAt).toLocaleString());
      }
      applyStats(Date.parse(data.asOf), data.stats);
    })
    .catch(() => {});
  connect();
  poll();
  const refreshStats = async () => {
    try {
      const r = await read(endpoint + "Ticker?pair=SOLUSD");
      const t = r.result.SOLUSD;
      applyStats(Date.now(), { volume: t.v[1], high: t.h[1], low: t.l[1] });
    } catch {}
  };
  refreshStats();
  setInterval(() => {
    if (
      !document.hidden &&
      (socket?.readyState !== 1 || Date.now() - lastTradeAt > 15000)
    )
      poll();
  }, 8000);
  setInterval(() => {
    if (!document.hidden && Date.now() - lastStatsAt > 60000) refreshStats();
  }, 60000);
  window.addEventListener("pagehide", () => {
    suspended = true;
    clearTimeout(timer);
    clearTimeout(watchdog);
    socket?.close();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      suspended = false;
      connect();
      poll();
    }
  });
}

function officialPool() {
  const api = "https://api.geckoterminal.com/api/v2/networks/solana";
  const sol = "So11111111111111111111111111111111111111112";
  let pool,
    pending = false;
  const cacheKey = "hertzline.confirmed.swaps." + mint;
  try {
    const saved = JSON.parse(localStorage.getItem(cacheKey));
    if (saved?.mint === mint && Array.isArray(saved.trades)) {
      reconcile(saved.trades);
      applyStats(saved.statsAt, saved.stats);
      status("Saved · " + new Date(lastTradeAt).toLocaleString());
    }
  } catch {}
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
          : "Awaiting first swap",
      );
      if (Date.now() - lastStatsAt > 60000) {
        const [{ data: poolData }, { data: bars }] = await Promise.all([
          read(path),
          read(
            path + "/ohlcv/hour?aggregate=1&limit=25&currency=token&token=base",
          ),
        ]);
        const rows = bars.attributes.ohlcv_list.filter(
          (r) => r[0] >= Date.now() / 1000 - 86400,
        );
        if (rows.length)
          applyStats(Date.now(), {
            volume: poolData.attributes.volume_usd?.h24,
            high: Math.max(...rows.map((r) => r[2])),
            low: Math.min(...rows.map((r) => r[3])),
          });
      }
      try {
        localStorage.setItem(
          cacheKey,
          JSON.stringify({
            mint,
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
          : "Connecting to pool",
      );
    } finally {
      pending = false;
    }
  }
  refresh();
  setInterval(refresh, 10000);
  document.addEventListener("visibilitychange", refresh);
}
if (mint) officialPool();
else kraken();
