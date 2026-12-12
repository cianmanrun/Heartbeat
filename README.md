# Hertzline

Hertzline explores how Solana projects can use creator fees to fund liquidity in their own SOL-paired PumpSwap markets. The public frontend includes the market terminal, coin directory, project setup preview, development notes and protocol documentation.

The official token symbol is **$HERTZ**. The mint and first verified pool are pending. The setup form prepares a browser-only draft.

Pages are in `web/pages`. The common navigation, contract status and social destination are in `web/header.html`. GitHub Actions builds the site with `web/build.py` and publishes it to GitHub Pages on pushes to `main`.

The terminal reads Kraken trades over WebSocket for the reference market and GeckoTerminal swaps for the official pool. Before launch it displays the labeled Kraken SOL/USD reference market. Set officialMint in web/market.json to the official Solana mint to publish the CA across all headers and look for the matching SOL-quoted PumpSwap market. If multiple pools match, the terminal selects the one with the largest reported USD liquidity. Project reserve figures require independently verified records. The timestamped reference.json fallback contains real market data and is shown as saved data during provider outages.
