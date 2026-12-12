function Bt(generation) {
  followMarket({
    mint: rt,
    cursor: () => H + l,
    active: () => generation === X,
    decode: kt,
    status: label => { document.getElementById("marketStatus").textContent = label; },
    append(frame, offset) {
      for (let i = offset; i < frame.n; i++) {
        gt(frame.dv, frame.rowsAt + i * 32);
        Mt(l - 1, true);
      }
      Ne = frame.tot;
      yt = performance.now();
    },
    info(message) {
      const coin = message.info;
      if (je && coin) {
        je = false;
        Et(coin.mint, coin.name, coin.symbol, coin.quote?.symbol, coin.wallet);
        _e = coin.supply || 1e9;
        At();
      }
      if (coin?.mint === F && coin.circ > 0) Me = coin.circ;
      if (message.solUsd) Ve = message.solUsd;
      if (message.solUsd || coin?.circ > 0) { Ee = $t(); Be = ""; }
      if (coin) nn(coin.beat || null);
    }
  });
}
