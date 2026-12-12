// Subscribe after rendering the saved chart and resume at the first missing trade.
export function followMarket({mint, cursor, decode, append, info, status, active}) {
  let socket;
  let retry;
  let delay = 1000;
  let paused = false;

  function connect() {
    if (paused || !active()) return;
    status("Connecting");
    const url = new URL("wss://hrtbt.fun/ws");
    url.searchParams.set("c", mint);
    url.searchParams.set("from", cursor());
    const ws = new WebSocket(url);
    socket = ws;
    ws.binaryType = "arraybuffer";
    const timeout = setTimeout(() => ws.close(), 15000);
    ws.onopen = () => {
      clearTimeout(timeout);
      if (ws === socket) status("Live");
    };
    ws.onmessage = ({data}) => {
      if (ws !== socket || !active()) return;
      if (typeof data === "string") {
        let message;
        try { message = JSON.parse(data); } catch { return; }
        if (message.t === "resync") { ws.close(); return; }
        if (message.t === "coin") info(message);
        return;
      }
      const frame = decode(data);
      if (!frame) return;
      const offset = cursor() - frame.firstSeq;
      if (offset < 0) { ws.close(); return; }
      if (offset < frame.n) append(frame, offset);
      delay = 1000;
    };
    ws.onerror = () => ws.close();
    ws.onclose = () => {
      clearTimeout(timeout);
      if (ws !== socket || paused || !active()) return;
      status("Saved chart · reconnecting");
      retry = setTimeout(connect, delay + Math.random() * 500);
      delay = Math.min(delay * 2, 20000);
    };
  }

  window.addEventListener("pagehide", () => {
    paused = true;
    clearTimeout(retry);
    socket?.close();
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted && paused) { paused = false; connect(); }
  });
  connect();
}