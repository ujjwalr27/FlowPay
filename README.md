# FlowPay 💸

> **Real-time POT payment streams, built natively on Portaldot.**
> Portaldot Mini Hackathon Online Season 1 · Track: Native Onchain Apps — Payments

Lock POT into a stream — the recipient withdraws the proportionally-accrued balance at any block. One confirmation, no middleman, ~99% lower fees than per-block transfers.

---

## ✨ Features

| Feature | Description |
|---|---|
| **Create stream** | Lock POT for a recipient over any block duration. One confirmation. |
| **Live accrual** | Counter ticks every block — interpolated to 100ms smoothness in the UI. |
| **Withdraw** | Recipient claims accrued POT at any time. On-chain math, no oracle. |
| **Cancel** | Payer cancels. Contract atomically: recipient gets accrued, payer gets refund. |
| **Top-up** | Add more POT mid-stream. End-block extends, per-block rate stays exactly the same. |
| **Sell / Transfer** | Recipient assigns future income to another account. Exit liquidity for future earnings. |
| **Batch payroll** | Create N streams in one signature via `utility.batchAll`. Atomic: all or none. |
| **Chain stats** | Live dashboard: latest block, active streams, total POT locked. |
| **Fee preview** | Network fee shown in POT before every action — via `paymentInfo`. |
| **Presets** | 1-hour test · monthly salary · annual subscription · 4-year vesting. |
| **Stream filters** | All · Incoming · Outgoing · Active · Cancelled. |
| **Shared wallet** | Connect once — wallet state persists across all pages. Disconnect button in header. |

---

## 🚀 Getting Started

### Prerequisites

- **Linux (Ubuntu 20.04+)** or **WSL2** on Windows
- **Rust** + `cargo-contract` (`cargo install cargo-contract`)
- **Node.js** ≥ 18 + npm
- **substrate-contracts-node** v0.41+ (Linux binary)
- **Polkadot.js browser extension** (or Talisman)

### Quick start (4 terminals)

```bash
# Terminal 1 — local node
~/artifacts/substrate-contracts-node-linux/substrate-contracts-node --dev --tmp

# Terminal 2 — build + deploy contract (wait for ✅ Deployed at: 5…)
bash scripts/redeploy.sh

# Terminal 3 — block ticker (keeps block number moving every second)
npm run tick

# Terminal 4 — frontend
cd web && npm run dev
```

Open **http://localhost:3000**.

Connect the **Polkadot.js** extension with Alice / Bob / Charlie using dev seed:
```
bottom drive obey lake curtain smoke basket hold race lonely fit walk
```

| Account | Address |
|---|---|
| Bob | `5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty` |
| Charlie | `5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y` |

### Demo walkthrough

1. **Dashboard** — live block counter climbing, active streams, POT locked
2. **Create stream** — Alice locks 5 POT for Bob over 60 blocks, fee shown upfront
3. **Stream detail** — balance ticks up every block (~99% fee savings shown)
4. **Withdraw** as Bob — on-chain claim, no middleman
5. **Add Funds** as Alice — deposit grows, end block extends, rate stays the same
6. **Sell / Transfer** as Bob → Charlie — future income goes to Charlie instantly
7. **Batch Payroll** — 3 recipients, 1 confirmation, all streams atomic
8. **Cancel** as Alice — fair split on-chain in one tx

---

## 🏗️ Architecture

```
Portaldot/
├── contracts/flow_pay/
│   ├── lib.rs              ink! 5.x contract — stream logic + 9 unit tests
│   └── Cargo.toml
├── web/                    Next.js 14 + Tailwind + Polkadot.js
│   └── src/
│       ├── lib/
│       │   ├── contract.ts     All chain interaction (queries, TXs, fee estimation)
│       │   ├── WalletContext.tsx  Shared wallet state (auto-connect, persist across pages)
│       │   └── flow_pay.json   ABI (auto-copied by redeploy.sh)
│       ├── components/
│       │   ├── Layout.tsx      Header + nav + wallet indicator + disconnect button
│       │   ├── ChainStats.tsx  Live block / streams / POT-locked strip
│       │   ├── GasSaved.tsx    Cost efficiency card (~99% savings)
│       │   └── PresetButtons.tsx
│       └── pages/
│           ├── index.tsx       Dashboard — stream list, filters, aggregates
│           ├── create.tsx      Create single stream with fee preview
│           ├── payroll.tsx     Batch create N streams in one tx
│           └── stream/[id].tsx Live stream detail + all actions
├── scripts/
│   ├── redeploy.sh         Build WASM → deploy → copy ABI → write .env.local
│   ├── deploy.ts           TS deployer targeting testnet RPC
│   └── tick-blocks.ts      Signs dummy txs as Ferdie to advance blocks
└── package.json            npm run tick / deploy
```

### Accrual formula

```
claimable = deposit × (min(now, end_block) − start_block)
            ────────────────────────────────────────────── − withdrawn
                      (end_block − start_block)
```

- All arithmetic uses `saturating_*` / `checked_div` — no overflow, no panics.
- `top_up`: `extra_blocks = added × duration / deposit` — rate constant by design.
- `transfer_stream`: swaps `recipient`; already-withdrawn stays with original.

### Contract messages

| Message | Payable | Caller | Effect |
|---|---|---|---|
| `create_stream(recipient, duration_blocks) → id` | ✅ | anyone | Lock POT, start stream |
| `top_up(id)` | ✅ | payer | Add POT, extend end-block |
| `withdraw(id)` | ❌ | recipient | Transfer accrued POT |
| `cancel(id)` | ❌ | payer | Atomic split on cancellation |
| `transfer_stream(id, new_recipient)` | ❌ | recipient | Reassign future accrual |
| `get_stream(id) → Option<Stream>` | ❌ | anyone | Read-only query |
| `accrued(id) → Balance` | ❌ | anyone | Read-only query |
| `next_stream_id() → u64` | ❌ | anyone | Read-only query |

### Events

`StreamCreated` · `Withdrawn` · `Cancelled` · `ToppedUp` · `Transferred`

---

## 🧪 Run Tests

```bash
cd contracts/flow_pay
cargo test

# 9 tests: create happy path, zero deposit/duration guards,
# withdraw at 50% / 100%, cancel mid-stream, top-up rate preservation,
# transfer-of-rights, non-payer / non-recipient guards.
```

---

## ⛓️ Portaldot Compatibility

Deployed on **substrate-contracts-node v0.41+** which matches the modern `pallet-contracts` that Portaldot mainnet ships. The contract WASM and ABI are chain-agnostic — the moment Portaldot testnet exposes `seal1`/`seal2` host functions, `cargo contract instantiate --url wss://rpc-testnet.portaldot.io` works as-is.

To deploy to Portaldot testnet:
```bash
export DEPLOYER_MNEMONIC="your twelve word mnemonic here"
npm run deploy
```

---

## 🛠️ Troubleshooting

| Symptom | Fix |
|---|---|
| Block counter frozen | Ticker stopped → `npm run tick` in a new terminal |
| `contracts.ContractNotFound` error | Node restarted (--tmp wipes state) → `bash scripts/redeploy.sh` + hard-refresh |
| `1010: Transaction is outdated` | You're on Ferdie's account (ticker) → switch to Alice/Bob/Charlie |
| Extension hangs | Refresh page → Connect again |
| Rate limit exceeded | Too many RPC calls → wait a moment and retry |

---

## 📄 License

MIT — you own what you build.
