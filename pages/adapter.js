(() => {
  const root = new URL("./", document.currentScript.src);
  const get = window.fetch.bind(window);
  const json = (data, status = 200) => Response.json(data, { status });
  const files = new Map();
  function load(name) {
    if (!files.has(name)) {
      const task = get(new URL("records/" + name, root)).then(response => {
        if (!response.ok) throw new Error("Archive file unavailable: " + name);
        return name.endsWith(".bin") ? response.arrayBuffer() : response.json();
      }).catch(error => { files.delete(name); throw error; });
      files.set(name, task);
    }
    return files.get(name);
  }
  function number(params, key, fallback) {
    const v = params.get(key);
    return v && /^-?\d+$/.test(v) ? Math.max(0, Number(v)) : fallback;
  }
  async function snapshot(id, params) {
    const index = await load("markets.json");
    const mint = id === "main" ? index.main : id;
    if (!Object.hasOwn(index.markets, mint)) return json({error: "Unknown mint"}, 404);
    const market = index.markets[mint];
    if (market.status !== 200) return new Response(null, {status: market.status});
    const end = Math.min(market.rows, number(params, "to", market.rows));
    const size = number(params, "n", params.has("to") ? end : 16000);
    const start = Math.max(0, end - size);
    const buffer = await load("history/" + mint + ".bin");
    const result = new Uint8Array(64 + 32 * (end - start));
    result.set(new Uint8Array(buffer, 0, 64));
    result.set(new Uint8Array(buffer, 64 + start * 32, result.length - 64), 64);
    const header = new DataView(result.buffer);
    header.setUint32(4, end - start, true);
    header.setUint32(8, start, true);
    return new Response(result, {headers: {...market.headers, "Content-Type": "application/octet-stream"}});
  }
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith("/api/")) return get(input, init);
    if ((init?.method || input.method || "GET").toUpperCase() !== "GET") return json({error:"Read-only archive"}, 405);
    const path = url.pathname.slice(5);
    if (path.startsWith("snap/")) return snapshot(path.slice(5), url.searchParams);
    if (path === "coins" || path === "pairs") return json(await load(path + ".json"));
    if (path === "launch/info") return json(await load("launch-info.json"));
    if (path === "pairs/resolve") {
      const mint = url.searchParams.get("mint");
      const pair = (await load("pairs.json")).find(row => row.mint === mint);
      if (pair) return json(pair);
      const coin = (await load("coins.json")).find(row => row.mint === mint);
      if (coin) return json({mint, symbol:coin.symbol, name:coin.name, kind:"coin", icon:coin.image});
    }
    return json({error:"Unavailable in this archive"}, 404);
  };
})();