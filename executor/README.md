# Hertzline mainnet executor

The Windows task `Hertzline Mainnet Executor` uses four one-minute triggers staggered by 15 seconds under the Windows account that owns the DPAPI-protected MM signing key. An eligible scan checks the official wallet's inventory and burn allocation. Full project and reserve scans run at five-minute intervals. Overlapping invocations share a single worker lock. It requires an online, logged-in session. The Pages site and the registry do not hold this key. The public status endpoint is `/api/creator?action=execution` on the market-feed service. A check older than fifteen minutes is marked stale.

The worker verifies the mint, SOL bonding curve, fee program, revoked fee admin, recipients and percentages on mainnet. For site launches the protocol distributes 80% to project liquidity and 20% to the reserve. A verified self-launch first receives 100% at the dedicated fee address. The local worker then moves the two portions together, with the liquidity portion sent to a separate project address. It can distribute protocol fees from 0.005 SOL and settle direct wallet balances from 0.01 SOL.

Liquidity execution requires at least 0.02 SOL in the project's liquidity budget and a supported canonical SOL PumpSwap pool. The buy and deposit share one transaction. A mint-specific wallet controlled by the local operator holds the resulting LP tokens and allowances for account rent. HERTZ purchases use only the designated reserve. The local service copy of `web/market.json` and the signed live CA configuration must both specify the same official mint. A purchased amount is burned in the same transaction.

The worker starts signing when the MM fee payer has at least 0.005 SOL. A simulation must verify the fee payer debit, the source balance and the expected settlement. The configured slippage allowance is 0.5%, each project or shared-reserve buy quote is capped at 0.25% of the smaller real/effective quote reserve, and each funding transfer or direct split is capped at 0.03 SOL. Project and reserve operations share a 0.12 SOL budget over a rolling 24 hours. Project operations and reserve buybacks require fewer than 12 project and reserve receipts in that window. Official wallet inventory operations have no rolling amount or count limit. Network fees and program account rent are accounted for separately. The MM debit is capped at the network fee plus 0.003 SOL per transaction.

The operator saves signed bytes before broadcast and checks the signature until finalization. An expired transaction with an unknown outcome requires review of its saved signature. Keep the service's `state` directory across upgrades. It contains pending transactions and receipts. The public status shows recent successful finalized signatures.

### Official HERTZ inventory

The operator publishes the verified mint with `python publish_ca.py <mint> --activate-mm` on the custody machine. Publication updates the CA independently of Pages. The executor requires the public mint to match its local authorization. Publishing `TBA` clears both. The developer can claim creator fees and transfer SOL to the MM. The separate community buyback reserve still buys and burns with its own funds.

Each scan values the strategy's finalized, acquired inventory at the current reserve ratio in SOL. Available cash is the MM wallet's native SOL balance above its 0.02 SOL fee reserve, measured each scan. Inventory share is inventory value divided by cash plus inventory value. Transfers of unrelated tokens do not increase strategy inventory.

| Action | Trigger and size |
| --- | --- |
| Buy | After an eligible external sale, buy toward 45% if below target. Set aside 50% of the purchased tokens for a later burn. The first acquisition uses Buy. |
| Support | After an eligible external sale, with existing inventory below 15%, buy toward 45% and burn 50% of the purchase in the same transaction. |
| Step | After an eligible external net buy, above 45% through 75%, sell surplus inventory toward the 45% Buy target. The excess must cover the minimum swap. |
| Return | After an eligible external buy, above 75%, sell toward 50%. SOL settles back to the MM. |
| Burn | Burn accumulated tokens once their indicative value reaches 0.0001 SOL. Validate both the token account and the mint supply decrease. |

The official executor examines a rolling 75-second window of finalized canonical-pool transactions. It verifies direct and routed PumpSwap v1/v2 instructions, transfer ancestry, both vault deltas and the external signers' net base-token change. Opposing flows offset. The newest contiguous verified segment must still show at least a 1% net SOL change. An incomplete window above 64 signatures is skipped. Both vaults must still match before submission and the oldest source signature must be less than 90 seconds old. Transactions signed by the operator, reserve, known execution wallets or coin creator are excluded. The worker persists the contributing source signatures alongside the response, including across restarts. Ordinary swap sizing uses the smallest of 10% of the external reserve movement, the inventory adjustment (after the burn on buys), the applicable order ceiling (5 SOL to buy or 0.01 SOL to sell) and 0.25% of the quoted market's SOL depth. A purchase is also limited by available cash, a sale by inventory outside the burn allocation. Swaps below 0.005 SOL are skipped. The bonding curve uses virtual SOL depth, PumpSwap uses the smaller of real and effective SOL depth. Each executable quote allows 0.5% slippage. Official MM swap notional and inventory burn valuation do not consume the separate project and reserve spending budget. Confirmed sales return SOL directly to the wallet. Fees and account rent are accounted separately. A failed settlement simulation or mismatched mint prevents submission. The independent burn allocation can settle even without a qualifying external swap.

The official HERTZLINE wallet can take one verified net sell signal with a 0.9 SOL buy budget if verified external net selling removes at least 1% of the starting SOL reserve in the normal 75-second observation window, the remaining SOL depth is at least 18 SOL, and the tracked inventory share starts below 45%. For this one purchase, sizing and the final transaction simulation must both put the post-burn inventory share at or below 99%. The final check uses simulated closing pool reserves and the wallet balance after fees, excluding the 0.02 SOL fee reserve. A Buy counts the tokens set aside for burning as removed when projecting that share. The first successful finalized official Buy or Support for this mint with a budget of at least 0.9 SOL uses this opportunity. The worker checks its receipts on every scan, including after a restart. When any condition is unmet, ordinary sizing applies. The quoted debit and actual fill can be below the budget.

### Reference transactions

Heartbeat's displayed labels can be cross-checked against these Solana transactions. The examples establish executed quantities. The inventory bands and percentages above are Hertzline's own settings.

| Display | Example |
| --- | --- |
| Buy | [1 SOL for 67,573.593328 BEAT](https://solscan.io/tx/5AhZpFry6SgobKPity7AMkFT6mEWBrxgvHAE4D8szLuhjXWgqWdUyHSXnZzgV7sECBEu92YwASob2tqkkcofkirG) |
| Support | [Purchased 210,108.426472 BEAT for 3.130022727 SOL and burned 3,291.656705 BEAT](https://solscan.io/tx/nkNrHnpb8yXndrnAyqcGUh79LJ2zo8ycqw5T3iJrmPgiLx5wZQKD3QdezpUMWE4xo4zQ5CosrTSqLqJpj1gij6e) |
| Step | [Sold 699.417728 BEAT for a gross quote of 0.010223201 SOL](https://solscan.io/tx/61jqpNoamFBVxo7Ed6LeHQQAQnwmGy7WtEJ5puRh3eyQ1kc4m56wcmdXZ4LvCDjQWRmtYKa2GYZ3v6KUmJHGdT7n) |
| Return | [Sold 557,371.535558 MM for a gross quote of 0.169172551 SOL](https://solscan.io/tx/4uNkUkC1UJK1iFLecvKaHJFZHEhbbNGTWE1rVoJkK16yLKRPHwm57pwzaCFBsscWd4V5ZzsEfFog8pjf8guEW572) |
| Burn | [Burned 13.424167 BEAT](https://solscan.io/tx/3duZUFe2DUwc76uUVm8QCA32AGNDmHQAuMbBk7SrxetDtBAfJwwAHMWQSFVKPmUhJB7GYq8KkYidQANqQFSgd5N4) |

Install the locked dependencies with `npm ci --ignore-scripts` in this directory. Run `node check-pool.cjs` for project LP and reserve burns, and `node check-official.cjs` for the five official actions on both venues. These read-only checks use unsigned mainnet simulations and public addresses.

### Dedicated executor host

The Linux service and 15-second timer in `systemd/` target a dedicated host with systemd encrypted credentials. The scheduled Windows worker remains the sole signer until handover. Install the repo and locked executor dependencies under /opt/hertzline. Create the unprivileged hertzline user, make executor/state writable only to that user, and keep the service code read-only. Provision the existing 64-byte binary signing credential through a private, operator-controlled channel into the encrypted systemd credential store. The service checks its public key on every run.

For cutover, first stop new scans on the source host, let any active worker exit, and record the pending signature and last finalized receipt. Transfer the complete executor/state journal and the locally approved web/market.json pin privately. Verify both copies match before starting the timer on the destination. A fresh deployment with an empty journal must not take over an existing wallet. Check that the first status uses the approved mint, any pending signature is reconciled, and new receipts continue from the copied journal. To roll back, stop the destination timer and worker, transfer the latest journal back, then re-enable only the original scheduler.
