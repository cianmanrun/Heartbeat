followMarket({
  mint: this.coin.mint,
  cursor: () => this.seq,
  active: () => e === this.gen,
  decode: T,
  status: label => {
    this.el.dataset.marketStatus = label;
    this.el.title = this.coin.name + " · " + label;
    const count = document.querySelectorAll('.tile[data-market-status="Live"]').length;
    document.getElementById("marketStatus").textContent = count ? "Live feeds · " + count : label;
  },
  append: (frame, offset) => {
    let pulse = false;
    for (let i = offset; i < frame.n; i++) {
      pulse = this.row(frame.dv, frame.rowsAt + i * 32) || pulse;
    }
    this.seq = frame.firstSeq + frame.n;
    this.totals(frame.tot);
    if (pulse) this.pulse(performance.now());
  },
  info: message => {
    if (message.solUsd) this.solUsd = message.solUsd;
    if (message.info?.circ > 0) this.coin.circ = message.info.circ;
    this.dirty = true;
  }
});