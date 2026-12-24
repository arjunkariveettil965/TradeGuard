# TradeGuard | C++20 matching engine

Local simulation for a single fictional stock. Start with orders.txt, then main.cpp, then engine/book.hpp. The lesson1 folder keeps the earlier ask-only exercise intact.

## Run on your Windows laptop

Extract the ZIP and open the extracted folder in VS Code. Choose Terminal > New Terminal. Run:

~~~powershell
.\run.cmd
~~~

The script uses Visual Studio 2022 Community x64 and builds three programs with /O2 /W4 /WX. It runs tests, the example, a replay comparison and a benchmark. No cloud accounts, internet connection or databases are needed. For your own input, run .\build\main.exe orders.txt after editing a copy of the sample file. To enter commands interactively use .\build\main.exe - and press Ctrl+Z followed by Enter to finish.

Optional alternative with CMake 3.20 or newer (not tested here):

~~~sh
cmake -S . -B build-cmake
cmake --build build-cmake --config Release
ctest --test-dir build-cmake -C Release --output-on-failure
~~~

## Follow a trade

Imagine three sellers lining up. Order 3 asks for 402 rupees. Orders 1 and 2 arrive later, both offering the cheaper price of 401. The buyer sets a maximum of 402 and wants 250 shares.

| Maker order | Price in paise | Shares sold | Cost in rupees |
| --- | ---: | ---: | ---: |
| 1 | 40100 | 100 | 40100 |
| 2 | 40100 | 100 | 40100 |
| 3 | 40200 | 50 | 20100 |

The buyer pays 100300 rupees before fees. Seller 3 still has 50 shares available. The next buyer wants all 60 shares or none, so no trade occurs. Near the end a bid starts at 80 shares, falls to 50 after a reduction, trades 20 and then cancels the final 30.

A maker was already waiting in the book. A taker arrived and matched it. Each trade uses the maker's price. A blank side appears as 0 @ 0.

## Command reference

- order ID buy|sell PRICE QUANTITY limit   matches first and queues the rest.
- order ID buy|sell PRICE QUANTITY ioc     immediately cancels the unfilled part.
- order ID buy|sell PRICE QUANTITY fok     trades everything or changes nothing.
- order ID buy|sell 0 QUANTITY market      takes available liquidity and cancels the rest.
- reduce ID NEW_QUANTITY   strictly decrease an active order while keeping queue position.
- cancel ID   remove an active order.

Use positive whole shares up to 4294967295, prices from 38000 to 42095 paise and IDs 1 through 4096. IDs are reusable only after removal. These are local slots, so do not send delayed commands after reuse. A price change requires cancellation and a fresh order. The console exits on malformed command syntax. A cancelled result can include earlier fills for IOC or market orders.

## Learn the implementation in four steps

1. In engine/book.hpp find Order. A struct groups the ID, side, price, quantity and policy. Integer paise avoid decimal rounding in comparisons.
2. Find append. Each price holds a queue. New orders attach to the last order. The first order trades first.
3. Find submit. It checks the order, looks up the best opposite price and trades the smaller quantity. Partial makers stay at the front. If a level empties, unlink clears its availability bit.
4. Find Ladder. A 64-bit number represents 64 prices. Another 64-bit number says which groups have orders. The lowest sell bit or highest buy bit selects the best quote. Indexed nodes allow direct cancellation. Matching still takes work proportional to fills. FOK can scan the entire price range.

Exercise: change order 4's maximum to 40100. Predict the number of shares cancelled and the best ask before running. Answer: 50 cancelled, 100 shares offered at 40200 immediately after order 4.

## What the checks establish

tests.cpp compares fills, status, unfilled quantities, every active order size and both best quotes against a slower arrival-order scan for 50000 seeded commands on a smaller book. Separate checks cover price boundaries, invalid IDs, partial fills, FIFO, cancellations and aggregate volume. See results.txt for the recorded run.

benchmark.cpp measures only in-memory processing with a checksum sink. Each batch posts 64 orders of 10 shares at random ticks on one side, then drains them using 32 market orders. Sides alternate. A warm-up precedes three timed passes of 32 replays each. Each replay has 786432 commands. Per-command latency is sampled separately using steady_clock. Clock granularity limits individual readings. A zero reading means below resolution. These short, shallow, warmed workloads exclude parsing, networking, printing and storage. No end-to-end latency guarantee follows.

This milestone has no broker connection, actual funds, risk limits, accounts, durable journal, authentication, multi-user sequencing or recovery. It is a single-writer learning engine. It does not implement stop orders, expiry, surveillance or a dashboard. Never use it for real trades.
