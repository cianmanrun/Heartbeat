# Hertzline

Hertzline explores how Solana projects can use creator fees to fund liquidity in their own SOL-paired PumpSwap markets. The public frontend includes the market terminal, coin directory, project setup preview, development notes and protocol documentation.

The official token symbol is **$HERTZ**. The mint and first verified pool are pending. The setup form prepares a browser-only draft.

Pages are in `web/pages`. The common navigation, contract status and social destination are in `web/header.html`. GitHub Actions builds the site with `web/build.py` and publishes it to GitHub Pages on pushes to `main`.

Before launch the terminal displays an awaiting-launch state. Set `officialMint` in `web/market.json` to publish the CA and look up the matching SOL-quoted PumpSwap market on GeckoTerminal. If multiple pools match, the terminal selects the one with the largest reported USD liquidity. The chart and trade feed use swaps from that pool. Project reserve figures require independently verified records.

For a SOL bonding-curve launch, set both `officialMint` and its matching pump.fun `officialCurve` account in `web/market.json`. The terminal reads the marginal quote from the curve reserves and confirmed Pump trade events from Solana RPC. Before the first trade, the chart shows reserve quotes. Candle OHLC and volume come from trades.
