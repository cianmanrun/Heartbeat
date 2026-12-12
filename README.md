# Hertzline

Hertzline explores how Solana projects can use creator fees to fund liquidity in their own SOL-paired PumpSwap markets. The public frontend includes the market terminal, coin directory, project setup preview, development notes and protocol documentation.

The official token symbol is **$HERTZ**. The mint and first verified pool are pending. The creation page discovers Solana Wallet Standard accounts. The issuer must verify the SOL market and permanent project/reserve fee lock before reporting a successful launch.

Pages are in `web/pages`. The common navigation, contract status and social destination are in `web/header.html`. GitHub Actions builds the site with `web/build.py` and publishes it to GitHub Pages on pushes to `main`.

Before launch the terminal displays the original Heartbeat BEAT market. The public snapshot is read via the fixed Vercel rewrite in beat-feed/vercel.json, then continued from the matching sequence using the public Heartbeat WebSocket. Set `officialMint` in `web/market.json` to publish the CA and look up the matching SOL-quoted PumpSwap market on GeckoTerminal. If multiple pools match, the terminal selects the one with the largest reported USD liquidity. The chart and trade feed use swaps from that pool. Project reserve figures require independently verified records.
