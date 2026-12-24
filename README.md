# TradeGuard | Local exchange simulator

A C++20 price-time priority order book with simulated trading, portfolio checks and deterministic recovery.

```mermaid
flowchart LR
  A[React ticket] -->|HTTP| B[Node command queue]
  B --> C[Risk and balances]
  C <-->|pipes| D[C++ matching engine]
  C --> E[(SQLite journal and fills)]
  E -->|after commit| F[WebSocket or SSE]
  F --> A
```

## Performance and recovery

On one Windows laptop, 2,000 simulated market fills took 6.42 ms at the median and 15.46 ms at p99. Six concurrent IOC requests per burst reached 23.33 ms at p99. Timing covers local HTTP request through parsed acknowledgement, including persistence. Browser paint and external networks are excluded.

Run the setup below and verify.cmd first. Then in PowerShell run `$env:ROUNDS=1000; node service/load.mjs`. Ten warmup rounds precede 7,600 measured requests across seven categories. See [raw timings](load-results.txt) for sample count, median, p95, p99 and maximum in ms. The run lasted 51.84 seconds including warmup. After killing the server after acknowledgement, recovery took 2.026 s for 7,826 journal entries. The test compares state and recent fills and checks SQLite integrity and row counts. It does not simulate disk failure or loss of power during a write.
## Start here

1. Extract the ZIP. For the fastest tour, open TradeGuard-Replay.html in a modern browser. It contains 36 recorded states of the real C++ simulator. Drag the slider or press Next. Order submission is disabled in replay.
2. For live simulation, double-click start.cmd in the extracted folder. Leave the terminal open. When it says "TradeGuard ready", open http://127.0.0.1:8787 in a browser on the same machine. Close the service with Ctrl+C. The replay and live app are separate.
3. The Windows scripts expect Visual Studio 2022 Community with the x64 C++ tools and Node.js 24, both found on the original laptop. Before running the live app or tests, run npm ci, npm --prefix web ci and npm --prefix web run build from the project root. The standalone replay needs no installation. If a compiler is missing, the offline replay still works.

## Your first five minutes

- The feed starts paused with 150 generated ticks. The fictional ARJROBO share has an order book on both sides. Your account starts with INR 10,00,000 and no shares.
- Click the lowest red ask. The ticket switches to Buy at that limit. Submit 10 shares. Inspect My fills, available cash, position and average cost.
- Set a buy limit of INR 380.00 for 20 shares. It normally rests below this synthetic market. Check reserved cash. Halve it to 10, then cancel. Remaining reservations should return to zero.
- Select Sell, Market and 11 shares. With 10 shares and no earlier sell reservations, this is rejected. Sell 5 instead and check realized P&L. The simulated order book charges no fees or taxes.
- Press Run feed. A synthetic market maker refreshes six levels per side every 800 ms. Pause or advance one step. The candles summarize five trades, not five minutes. Green and red indicate the close relative to the open. The current candle can be incomplete.
- Close session removes simulated quotes and day orders. Good-till-cancelled limits and stops persist. Open session and press Step to repopulate the quotes. Pausing only stops automatic ticks. It does not close trading.
- Stop and restart the service to recover the account. For an independent simulation, launch from PowerShell with $env:TRADEGUARD_DATA = "$PWD\second-session" before running .\start.cmd. Use one server per data directory. Every browser tab shares that server's account.

## How a single order moves

1. web/src/App.tsx turns INR into integer paise and sends JSON to POST /api/commands.
2. service/journal.mjs sequences commands. service/market.mjs validates size, balances, session state and self-crossing risk. It reserves the full limit for resting buys and uses the upper price band for market and stop buys. This deliberately conservative rule may turn away an otherwise affordable order.
3. gateway.cpp links the local Node process to the C++ engine over private stdin/stdout pipes. Each response contains resting volume, both best prices and each fill. The matching loop itself performs no socket calls or database writes.
4. engine/book.hpp uses a two-level bitmap for price lookup, FIFO queues at each price and an array of indexed order nodes. Read ENGINE.md for the worked example and the lower-level console commands. Its final limitations section describes the standalone matcher only.
5. The service applies every execution to the account at the resting price. Buy fills add to total cost basis. Sell fills remove the proportional basis rounded to the nearest paisa, with the last sale clearing any rounding remainder. Unrealized P&L uses last trade price. After each matching response the service checks that its quotes agree with the C++ book and that cash plus cost basis equals starting capital plus realized P&L.
6. The command, state digest and fills commit together to SQLite before the account update is announced. Restart replays the journal in sequence and checks each state digest. A mismatch stops recovery. State is reconstructed, not loaded from an unverified saved portfolio.
7. WebSocket /api/ws delivers snapshots to React with GET /api/events as a Server-Sent Events fallback. GET /api/state returns one snapshot. GET /api/trades returns the last 500 fills including synthetic activity. The database retains the full fill ledger.

## Order rules

| Ticket | Behavior |
| --- | --- |
| Limit GTC | Execute at the requested price or better. Queue any remainder until matched or cancelled. |
| Limit Day | Same behavior, but discard remaining shares when the simulated session closes. |
| IOC | Immediately cancel the part that cannot execute within the limit. |
| FOK | Check all eligible liquidity first. Execute all or none. |
| Market | Cross available prices, cancelling any unfilled remainder. |
| Stop market | Buy above or sell below the current last price. Trigger on qualifying prints, then submit a market order at the end of the current command. The execution price can differ from the trigger. |

The dashboard allows 1 to 1000 whole shares per order, up to 100 user orders and a price band of INR 380.00 to 420.95. A size reduction keeps priority. Replace a price by cancelling and submitting again. No margin or short selling. The self-cross guard conservatively rejects orders that could reach an opposite order from this account. The sequence number identifies actions. Public order IDs increase even when a private C++ slot is reused.

## Surveillance rules

Alerts flag movements of at least 0.4% between consecutive prices, individual fills of at least 150 shares, steps with 300 or more shares traded, the fourth cancellation in a 20-command window, self-cross prevention and stop activity. They are review signals. They do not establish manipulation or intent.

## Verification and development

Run .\verify.cmd in a terminal from the extracted folder. It rebuilds the C++ programs, checks 50,000 seeded commands against a slower reference book, verifies repeatable console output, runs a microbenchmark, exercises account and recovery logic, tests HTTP and event delivery and regenerates the replay. Only the local test data created by the tests is cleaned up.

- .\run.cmd runs the original console exercise, tests and benchmark. The earliest ask-only exercise is preserved under lesson1.
- To change the React code, install dependencies with npm --prefix web ci, run npm --prefix web run build, then node service/replay.mjs and node web/render-test.mjs. Runtime dependency licenses are in THIRD-PARTY.txt.
- For a PostgreSQL import script, run node service/export.mjs after a live session. It creates tradeguard-fills.sql without overwriting a prior export. Import into an empty schema with psql -v ON_ERROR_STOP=1 -d YOUR_DATABASE -f tradeguard-fills.sql. SQL generation is tested. PostgreSQL was unavailable for a database-side test.
- The default database is data/tradeguard.sqlite. Back up the entire data directory with the server stopped before changing the replay logic. Recovery time grows with history. Old journals have no automatic schema or engine migration.
- The microbenchmark in results.txt applies only to the optimized in-memory C++ matching loop. The desktop service additionally spends time on serialization, the Node queue, portfolio checks, synchronous journal commits and rendering. It is not a real-time guarantee or a broker-connected system.

## Boundaries

One synthetic equity, one local account, one writer. No external prices, real orders, cloud services, AI model or brokerage connection. The local API has no user authentication. Keep it on loopback. Manual sessions do not implement exchange calendars, auctions, clearing, regulatory controls, live feeds or settlement. This is an educational engineering simulator.

## Practice questions

1. Why can a later order at 401 beat an earlier order at 402?
2. When an IOC buys 250 shares from three sellers, why can there be three executions?
3. Why does a resting buy lower available cash without changing account value?
4. Which operations can be constant time, and which scale with fills or price levels?
5. Why would a database write inside the C++ matching loop distort its benchmark?

Answers: better price precedes time priority. Each resting order is a distinct counterparty order. Reservations prevent double spending before a fill. Direct cancellation and best-price lookup are bounded here, while matching and FOK checks can scan multiple orders or ticks. Disk writes introduce variable delays unrelated to matching.

