/**
 * Deploy FlowPay contract to Portaldot testnet.
 *
 * Usage:
 *   npx ts-node scripts/deploy.ts
 *
 * Requires:
 *   npm install -D ts-node @types/node @polkadot/api @polkadot/api-contract @polkadot/keyring
 *
 * Set DEPLOYER_MNEMONIC env var or it falls back to Alice (testnet only).
 */

import { ApiPromise, WsProvider, Keyring } from "@polkadot/api";
import { CodePromise } from "@polkadot/api-contract";
import * as fs from "fs";
import * as path from "path";

const RPC = process.env.RPC_URL ?? "wss://rpc-testnet.portaldot.io";
const MNEMONIC = process.env.DEPLOYER_MNEMONIC ?? "//Alice";
const CONTRACT_DIR = path.resolve(__dirname, "../contracts/flow_pay");

async function main() {
  console.log("Connecting to", RPC);
  const provider = new WsProvider(RPC);
  const api = await ApiPromise.create({ provider });

  const keyring = new Keyring({ type: "sr25519" });
  const deployer = MNEMONIC.startsWith("//")
    ? keyring.addFromUri(MNEMONIC)
    : keyring.addFromMnemonic(MNEMONIC);

  console.log("Deployer:", deployer.address);

  const wasm = fs.readFileSync(path.join(CONTRACT_DIR, "target/ink/flow_pay.wasm"));
  const abiRaw = fs.readFileSync(path.join(CONTRACT_DIR, "target/ink/flow_pay.json"), "utf8");
  const abi = JSON.parse(abiRaw);

  const code = new CodePromise(api, abi, wasm);
  const gasLimit = api.registry.createType("WeightV2", {
    refTime: 30_000_000_000n,
    proofSize: 1_000_000n,
  });

  console.log("Uploading and instantiating…");

  await new Promise<void>((resolve, reject) => {
    code.tx
      .new({ gasLimit: gasLimit as any, storageDepositLimit: null, value: 0 })
      .signAndSend(deployer, (result: any) => {
        const { status, dispatchError, contract } = result;
        if (dispatchError) {
          reject(new Error(dispatchError.toString()));
          return;
        }
        if ((status.isInBlock || status.isFinalized) && contract) {
          console.log("\n✅ Deployed at:", contract.address.toString());
          console.log("\nAdd this to web/.env.local:");
          console.log(`NEXT_PUBLIC_CONTRACT_ADDRESS=${contract.address.toString()}`);
          console.log(`NEXT_PUBLIC_RPC_URL=${RPC}`);
          resolve();
        }
      });
  });

  await api.disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
