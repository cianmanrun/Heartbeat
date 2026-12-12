const pump = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
const endpoints = ["https://api.mainnet-beta.solana.com", "https://solana-rpc.publicnode.com"];
const bytes = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
const curveTag = [23, 183, 248, 55, 96, 216, 172, 96];
const tradeTag = [189, 219, 127, 211, 78, 230, 97, 238];

function tradesFromTransaction(tx, signature, launch) {
  if (!tx || tx.meta?.err || !tx.meta?.logMessages) return [];
  const events = [];
  const stack = [];
  for (const line of tx.meta.logMessages) {
    const entry = /^Program (\w+) invoke \[(\d+)\]/.exec(line);
    if (entry) { stack.length = Number(entry[2]) - 1; stack.push(entry[1]); continue; }
    if (/^Program \w+ (success|failed:)/.test(line)) { stack.pop(); continue; }
    if (stack.at(-1) !== pump || !line.startsWith("Program data: ")) continue;
    const b = bytes(line.slice(14));
    if (b.length < 97 || !tradeTag.every((n,i) => b[i] === n) ||
        !bytes(launch.mintBytes).every((n,i) => b[8+i] === n)) continue;
    const view = new DataView(b.buffer);
    const sol = Number(view.getBigUint64(40,true)) / 1e9;
    const amount = Number(view.getBigUint64(48,true)) / 10 ** launch.decimals;
    if (!sol || !amount) continue;
    events.push({id:signature+"."+events.length,hash:signature,time:Number(view.getBigInt64(89,true))*1000,
      price:sol/amount,amount,buy:b[56]===1});
  }
  return events;
}

function mintBytes(address) {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n=0n;
  for(const ch of address) {
    const digit=alphabet.indexOf(ch);
    if(digit<0) throw Error("Invalid mint");
    n=n*58n+BigInt(digit);
  }
  const raw=new Uint8Array(32);
  for(let i=31;i>=0;i--) { raw[i]=Number(n%256n); n/=256n; }
  if(n) throw Error("Invalid mint");
  return btoa(String.fromCharCode(...raw));
}

export async function watchCurve({mint,curve,recordedLaunch,onQuote,onTrades}) {
  let launch={mint,curve,mintBytes:mintBytes(mint),slot:0};
  let preferred = 0;
  async function rpc(method,params) {
    const start = preferred;
    for (let i=0;i<endpoints.length;i++) {
      const index = (start+i)%endpoints.length;
      try {
        const r = await fetch(endpoints[index],{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(4500)});
        if (!r.ok) continue;
        const payload = await r.json();
        if (payload.error || payload.result == null) continue;
        preferred = index;
        return payload.result;
      } catch {}
    }
    throw Error("Solana RPC unavailable");
  }
  if (recordedLaunch) {
    const response = await fetch(new URL("./test-launch.json",import.meta.url));
    if (!response.ok) throw Error("Launch record unavailable");
    const saved = await response.json();
    if (mint !== saved.mint || curve !== saved.curve) throw Error("Launch record mismatch");
    launch = {...saved,mintBytes:launch.mintBytes};
    onQuote({slot:launch.slot,time:launch.time,price:Number(launch.virtualSol)/Number(launch.virtualTokens)*10**(launch.decimals-9),launch:true});
  }
  let lastSlot = launch.slot;
  const checked = new Set([launch.signature]);
  let busy = false;
  async function refresh() {
    if (busy || document.hidden) return;
    busy = true;
    try {
      if (launch.decimals == null) {
        const supply = await rpc("getTokenSupply",[mint,{commitment:"confirmed"}]);
        launch.decimals = supply.value.decimals;
      }
      await Promise.allSettled([
        (async () => {
          const account = await rpc("getAccountInfo",[curve,{encoding:"base64",commitment:"confirmed"}]);
          if (account.context.slot <= lastSlot || account.value?.owner !== pump) return;
          const b = bytes(account.value.data[0]);
          if (b.length < 49 || !curveTag.every((v,i)=>b[i]===v) || b[48]) return;
          const v = new DataView(b.buffer);
          const price = Number(v.getBigUint64(16,true))/Number(v.getBigUint64(8,true))*10**(launch.decimals-9);
          if (!Number.isFinite(price) || price <= 0) return;
          lastSlot = account.context.slot;
          onQuote({slot:lastSlot,time:Date.now(),price,launch:false});
        })(),
        (async () => {
          const rows = await rpc("getSignaturesForAddress",[curve,{limit:32,commitment:"confirmed"}]);
          const fresh = rows.filter(r=>!r.err && !checked.has(r.signature)).slice(0,8).reverse();
          for (const {signature} of fresh) {
            const tx = await rpc("getTransaction",[signature,{encoding:"json",commitment:"confirmed",maxSupportedTransactionVersion:0}]);
            onTrades(tradesFromTransaction(tx,signature,launch));
            checked.add(signature);
          }
          if (checked.size>128) for(const sig of checked) {
            if (sig!==launch.signature && !rows.some(r=>r.signature===sig)) checked.delete(sig);
          }
        })(),
      ]);
    } catch { /* A subsequent poll retries unavailable RPC data. */ } finally { busy=false; }
  }
  refresh();
  setInterval(refresh,10000);
  document.addEventListener("visibilitychange",refresh);
}
