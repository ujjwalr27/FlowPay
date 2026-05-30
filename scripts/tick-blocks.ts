/**
 * tick-blocks.ts — drive block production on a local substrate-contracts-node.
 *
 * The node runs in INSTANT-SEAL mode (`--dev`): it only mints a block when a
 * transaction enters the pool — it does NOT auto-produce empty blocks. The
 * `engine_createBlock` manual-seal RPC is unreliable / a no-op on some builds,
 * so this ticker instead submits a trivial extrinsic every second. Each tx is
 * sealed instantly into its own block, which makes the FlowPay live-accrual
 * counter climb smoothly and seals any pending user transactions promptly.
 *
 * Usage (run in its own terminal, alongside the node + `npm run dev`):
 *   npx ts-node scripts/tick-blocks.ts
 *
 * IMPORTANT: the ticker signs with a DEDICATED account (//Ferdie) that the
 * demo never uses. If the ticker shared an account with the UI (e.g. Alice the
 * payer), both would race on the same nonce and the UI tx would be rejected as
 * "1010: Transaction is outdated" (stale nonce).
 *
 * Env overrides:
 *   RPC_URL   default ws://127.0.0.1:9944
 *   INTERVAL  ms between blocks (default 1000)
 *   SURI      signer seed/URI (default //Ferdie — keep distinct from UI accounts)
 */

import { ApiPromise, WsProvider, Keyring } from "@polkadot/api";
import { cryptoWaitReady } from "@polkadot/util-crypto";

const RPC = process.env.RPC_URL ?? "ws://127.0.0.1:9944";
const INTERVAL = Number(process.env.INTERVAL ?? 1000);
const SURI = process.env.SURI ?? "//Ferdie";

async function main() {
  console.log("Connecting to", RPC);
  const provider = new WsProvider(RPC);
  const api = await ApiPromise.create({ provider });

  await cryptoWaitReady();
  const keyring = new Keyring({ type: "sr25519" });
  const signer = SURI.startsWith("//")
    ? keyring.addFromUri(SURI)
    : keyring.addFromMnemonic(SURI);

  console.log(`Ticking 1 block every ${INTERVAL}ms via system.remarkWithEvent`);
  console.log(`Signer: ${signer.address}`);
  console.log("Press Ctrl+C to stop.\n");

  let stopping = false;
  let inFlight = false;

  const tick = async () => {
    if (stopping || inFlight) return;
    inFlight = true;
    try {
      // Fire-and-forget submit — NO status subscription. signAndSend with a
      // callback opens a submitAndWatchExtrinsic subscription per tx that stays
      // open until finalized; at 1/sec those pile up and hit the node's 1024
      // subscription cap (-32006). author.submitExtrinsic is a one-shot RPC, so
      // there's nothing to leak. Instant seal still mints a block on import.
      // nonce: -1 resolves the next nonce from the pending pool each time.
      const tx = api.tx.system.remarkWithEvent("tick");
      await tx.signAsync(signer, { nonce: -1 });
      const hash = await api.rpc.author.submitExtrinsic(tx);
      console.log(`tick submitted @ ${hash.toHex().slice(0, 10)}…`);
    } catch (e) {
      console.warn("tick failed:", String(e));
    } finally {
      inFlight = false;
    }
  };

  const timer = setInterval(tick, INTERVAL);

  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    clearInterval(timer);
    console.log("\nStopping ticker…");
    await api.disconnect();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
