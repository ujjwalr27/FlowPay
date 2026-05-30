import { ApiPromise, WsProvider } from "@polkadot/api";
import { ContractPromise } from "@polkadot/api-contract";
import { InjectedAccountWithMeta } from "@polkadot/extension-inject/types";
import type { Stream } from "./types";

// ── Config ────────────────────────────────────────────────────────────────────
// Update CONTRACT_ADDRESS after deploying to Portaldot testnet.
export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL ?? "wss://rpc-testnet.portaldot.io";
export const CONTRACT_ADDRESS = process.env.NEXT_PUBLIC_CONTRACT_ADDRESS ?? "";

// ── Singleton API ─────────────────────────────────────────────────────────────

let _api: ApiPromise | null = null;

export async function getApi(): Promise<ApiPromise> {
  if (_api && _api.isConnected) return _api;
  const provider = new WsProvider(RPC_URL);
  _api = await ApiPromise.create({ provider });
  return _api;
}

// ── Wallet ────────────────────────────────────────────────────────────────────

export async function connectWallet(): Promise<InjectedAccountWithMeta[]> {
  const { web3Enable, web3Accounts } = await import("@polkadot/extension-dapp");
  const extensions = await web3Enable("FlowPay");
  if (extensions.length === 0) {
    throw new Error("No wallet extension found. Install Talisman or the Polkadot{.js} extension.");
  }
  return web3Accounts();
}

// ── Contract helpers ──────────────────────────────────────────────────────────

export function getContract(api: ApiPromise, abi: unknown): ContractPromise {
  return new ContractPromise(api, abi as Record<string, unknown>, CONTRACT_ADDRESS);
}

const GAS_REF_TIME = 30_000_000_000n;
const GAS_PROOF_SIZE = 1_000_000n;
const STORAGE_DEPOSIT = null;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function gasLimit(api: ApiPromise): any {
  return api.registry.createType("WeightV2", {
    refTime: GAS_REF_TIME,
    proofSize: GAS_PROOF_SIZE,
  });
}

// ── Queries ───────────────────────────────────────────────────────────────────

export async function queryStream(
  contract: ContractPromise,
  caller: string,
  id: number
): Promise<Stream | null> {
  const { result, output } = await contract.query.getStream(caller, { gasLimit: gasLimit(contract.api as ApiPromise) }, id);
  if (result.isErr || !output) return null;
  const raw = output.toJSON() as { ok: unknown } | null;
  if (!raw?.ok) return null;
  return decodeStream(id, raw.ok as Record<string, unknown>);
}

export async function queryAccrued(
  contract: ContractPromise,
  caller: string,
  id: number
): Promise<bigint> {
  const { result, output } = await contract.query.accrued(caller, { gasLimit: gasLimit(contract.api as ApiPromise) }, id);
  if (result.isErr || !output) return 0n;
  const raw = output.toJSON() as { ok: string } | null;
  return raw?.ok ? BigInt(raw.ok) : 0n;
}

export async function queryNextId(contract: ContractPromise, caller: string): Promise<number> {
  const { result, output } = await contract.query.nextStreamId(caller, { gasLimit: gasLimit(contract.api as ApiPromise) });
  if (result.isErr || !output) return 0;
  const raw = output.toJSON() as { ok: number } | null;
  return raw?.ok ?? 0;
}

// ── Fee estimation ──────────────────────────────────────────────────────────
// Estimates the on-chain network fee (paid in POT) for a create_stream tx.
// Uses Substrate's `paymentInfo`, which returns the partial (inclusion) fee.
export async function estimateCreateFee(
  contract: ContractPromise,
  callerAddress: string,
  recipient: string,
  depositPlanck: bigint,
  durationBlocks: number
): Promise<bigint> {
  const tx = contract.tx.createStream(
    {
      gasLimit: gasLimit(contract.api as ApiPromise),
      storageDepositLimit: STORAGE_DEPOSIT,
      value: depositPlanck,
    },
    recipient,
    durationBlocks
  );
  const info = await tx.paymentInfo(callerAddress);
  return BigInt(info.partialFee.toString());
}

export async function estimateBatchFee(
  contract: ContractPromise,
  callerAddress: string,
  rows: BatchRow[]
): Promise<bigint> {
  if (rows.length === 0) return 0n;
  const api = contract.api as ApiPromise;
  const calls = rows.map((r) =>
    contract.tx.createStream(
      { gasLimit: gasLimit(api), storageDepositLimit: STORAGE_DEPOSIT, value: r.amountPlanck },
      r.recipient,
      r.durationBlocks
    )
  );
  const batch = api.tx.utility.batchAll(calls);
  const info = await batch.paymentInfo(callerAddress);
  return BigInt(info.partialFee.toString());
}

export async function estimateWithdrawFee(
  contract: ContractPromise,
  callerAddress: string,
  id: number
): Promise<bigint> {
  const tx = contract.tx.withdraw(
    { gasLimit: gasLimit(contract.api as ApiPromise), storageDepositLimit: STORAGE_DEPOSIT },
    id
  );
  const info = await tx.paymentInfo(callerAddress);
  return BigInt(info.partialFee.toString());
}

export async function estimateCancelFee(
  contract: ContractPromise,
  callerAddress: string,
  id: number
): Promise<bigint> {
  const tx = contract.tx.cancel(
    { gasLimit: gasLimit(contract.api as ApiPromise), storageDepositLimit: STORAGE_DEPOSIT },
    id
  );
  const info = await tx.paymentInfo(callerAddress);
  return BigInt(info.partialFee.toString());
}

export async function estimateTopUpFee(
  contract: ContractPromise,
  callerAddress: string,
  id: number,
  amountPlanck: bigint
): Promise<bigint> {
  const tx = contract.tx.topUp(
    { gasLimit: gasLimit(contract.api as ApiPromise), storageDepositLimit: STORAGE_DEPOSIT, value: amountPlanck },
    id
  );
  const info = await tx.paymentInfo(callerAddress);
  return BigInt(info.partialFee.toString());
}

export async function estimateTransferFee(
  contract: ContractPromise,
  callerAddress: string,
  id: number,
  newRecipient: string
): Promise<bigint> {
  const tx = contract.tx.transferStream(
    { gasLimit: gasLimit(contract.api as ApiPromise), storageDepositLimit: STORAGE_DEPOSIT },
    id,
    newRecipient
  );
  const info = await tx.paymentInfo(callerAddress);
  return BigInt(info.partialFee.toString());
}

// ── Transactions ──────────────────────────────────────────────────────────────

// Module-level lock: guarantees only ONE signing request can be outstanding at
// a time, regardless of how many times a handler fires (double-click, stray
// re-submit, etc.). Each signing helper acquires it synchronously on entry and
// releases it once the returned promise settles.
let _txInFlight = false;
function acquireTxLock() {
  if (_txInFlight) {
    throw new Error("A transaction is already in progress. Please wait for it to finish.");
  }
  _txInFlight = true;
}
function releaseTxLock() {
  _txInFlight = false;
}

function formatError(contract: ContractPromise, dispatchError: any): string {
  try {
    if (dispatchError.isModule) {
      const api = contract.api as ApiPromise;
      const decoded = api.registry.findMetaError(dispatchError.asModule);
      const docs = decoded.docs.length ? `: ${decoded.docs.join(' ')}` : '';
      return `${decoded.section}.${decoded.name}${docs}`;
    }
  } catch { /* fall through */ }
  return dispatchError.toString();
}

export async function txCreateStream(
  contract: ContractPromise,
  account: InjectedAccountWithMeta,
  recipient: string,
  depositPlanck: bigint,
  durationBlocks: number
): Promise<number> {
  acquireTxLock();
  try {
    // Read the next ID *before* submitting so we know what ID will be assigned.
    const nextId = await queryNextId(contract, account.address);

    const { web3FromSource } = await import("@polkadot/extension-dapp");
    const injector = await web3FromSource(account.meta.source);

    return await new Promise<number>((resolve, reject) => {
      contract.tx
        .createStream(
          { gasLimit: gasLimit(contract.api as ApiPromise), storageDepositLimit: STORAGE_DEPOSIT, value: depositPlanck },
          recipient,
          durationBlocks
        )
        .signAndSend(account.address, { signer: injector.signer as any }, ({ status, dispatchError }) => {
          if (dispatchError) {
            reject(new Error(formatError(contract, dispatchError)));
            return;
          }
          if (status.isInBlock || status.isFinalized) {
            resolve(nextId);
          }
        })
        .catch(reject);
    });
  } finally {
    releaseTxLock();
  }
}

export async function txWithdraw(
  contract: ContractPromise,
  account: InjectedAccountWithMeta,
  id: number
): Promise<void> {
  acquireTxLock();
  try {
    const { web3FromSource } = await import("@polkadot/extension-dapp");
    const injector = await web3FromSource(account.meta.source);

    return await new Promise<void>((resolve, reject) => {
      contract.tx
        .withdraw({ gasLimit: gasLimit(contract.api as ApiPromise), storageDepositLimit: STORAGE_DEPOSIT }, id)
        .signAndSend(account.address, { signer: injector.signer as any }, ({ status, dispatchError }) => {
          if (dispatchError) { reject(new Error(formatError(contract, dispatchError))); return; }
          if (status.isInBlock || status.isFinalized) resolve();
        })
        .catch(reject);
    });
  } finally {
    releaseTxLock();
  }
}

export async function txCancel(
  contract: ContractPromise,
  account: InjectedAccountWithMeta,
  id: number
): Promise<void> {
  acquireTxLock();
  try {
    const { web3FromSource } = await import("@polkadot/extension-dapp");
    const injector = await web3FromSource(account.meta.source);

    return await new Promise<void>((resolve, reject) => {
      contract.tx
        .cancel({ gasLimit: gasLimit(contract.api as ApiPromise), storageDepositLimit: STORAGE_DEPOSIT }, id)
        .signAndSend(account.address, { signer: injector.signer as any }, ({ status, dispatchError }) => {
          if (dispatchError) { reject(new Error(formatError(contract, dispatchError))); return; }
          if (status.isInBlock || status.isFinalized) resolve();
        })
        .catch(reject);
    });
  } finally {
    releaseTxLock();
  }
}

export async function txTopUp(
  contract: ContractPromise,
  account: InjectedAccountWithMeta,
  id: number,
  amountPlanck: bigint
): Promise<void> {
  acquireTxLock();
  try {
    const { web3FromSource } = await import("@polkadot/extension-dapp");
    const injector = await web3FromSource(account.meta.source);
    return await new Promise<void>((resolve, reject) => {
      contract.tx
        .topUp(
          { gasLimit: gasLimit(contract.api as ApiPromise), storageDepositLimit: STORAGE_DEPOSIT, value: amountPlanck },
          id
        )
        .signAndSend(account.address, { signer: injector.signer as any }, ({ status, dispatchError }) => {
          if (dispatchError) { reject(new Error(formatError(contract, dispatchError))); return; }
          if (status.isInBlock || status.isFinalized) resolve();
        })
        .catch(reject);
    });
  } finally {
    releaseTxLock();
  }
}

export async function txTransferStream(
  contract: ContractPromise,
  account: InjectedAccountWithMeta,
  id: number,
  newRecipient: string
): Promise<void> {
  acquireTxLock();
  try {
    const { web3FromSource } = await import("@polkadot/extension-dapp");
    const injector = await web3FromSource(account.meta.source);
    return await new Promise<void>((resolve, reject) => {
      contract.tx
        .transferStream(
          { gasLimit: gasLimit(contract.api as ApiPromise), storageDepositLimit: STORAGE_DEPOSIT },
          id,
          newRecipient
        )
        .signAndSend(account.address, { signer: injector.signer as any }, ({ status, dispatchError }) => {
          if (dispatchError) { reject(new Error(formatError(contract, dispatchError))); return; }
          if (status.isInBlock || status.isFinalized) resolve();
        })
        .catch(reject);
    });
  } finally {
    releaseTxLock();
  }
}

// ── Batch create (one signature, N streams) ───────────────────────────────────

export interface BatchRow {
  recipient: string;
  amountPlanck: bigint;
  durationBlocks: number;
}

/**
 * Sends N create_stream calls bundled into a single `utility.batchAll` extrinsic.
 * Returns the first new stream ID; subsequent IDs are firstId+1, +2, ...
 */
export async function txBatchCreate(
  contract: ContractPromise,
  account: InjectedAccountWithMeta,
  rows: BatchRow[]
): Promise<{ firstId: number; count: number }> {
  if (rows.length === 0) throw new Error("No rows to send");
  acquireTxLock();
  try {
    const api = contract.api as ApiPromise;
    const firstId = await queryNextId(contract, account.address);

    const { web3FromSource } = await import("@polkadot/extension-dapp");
    const injector = await web3FromSource(account.meta.source);

    const calls = rows.map((r) =>
      contract.tx.createStream(
        {
          gasLimit: gasLimit(api),
          storageDepositLimit: STORAGE_DEPOSIT,
          value: r.amountPlanck,
        },
        r.recipient,
        r.durationBlocks
      )
    );

    const batch = api.tx.utility.batchAll(calls);

    return await new Promise<{ firstId: number; count: number }>((resolve, reject) => {
      batch
        .signAndSend(account.address, { signer: injector.signer as any }, ({ status, dispatchError }) => {
          if (dispatchError) {
            reject(new Error(formatError(contract, dispatchError)));
            return;
          }
          if (status.isInBlock || status.isFinalized) {
            resolve({ firstId, count: rows.length });
          }
        })
        .catch(reject);
    });
  } finally {
    releaseTxLock();
  }
}

// ── Aggregate helpers ─────────────────────────────────────────────────────────

/**
 * Loads all streams up to nextStreamId. Used by dashboard + chain-stats.
 */
export async function queryAllStreams(
  contract: ContractPromise,
  caller: string
): Promise<Stream[]> {
  const total = await queryNextId(contract, caller);
  const streams: Stream[] = [];
  for (let i = 0; i < total; i++) {
    const s = await queryStream(contract, caller, i);
    if (s) streams.push(s);
  }
  return streams;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function decodeStream(id: number, raw: Record<string, unknown>): Stream {
  // Ink! ABI metadata uses snake_case field names in JSON output.
  return {
    id,
    payer: String(raw.payer),
    recipient: String(raw.recipient),
    deposit: BigInt(String(raw.deposit)),
    withdrawn: BigInt(String(raw.withdrawn)),
    startBlock: Number(raw.start_block ?? raw.startBlock),
    endBlock: Number(raw.end_block ?? raw.endBlock),
    cancelled: Boolean(raw.cancelled),
    cancelledAt: Number(raw.cancelled_at ?? raw.cancelledAt ?? 0),
  };
}

export function planckToPOT(planck: bigint, decimals = 12): string {
  const divisor = 10n ** BigInt(decimals);
  const whole = planck / divisor;
  const frac = planck % divisor;
  const fracStr = frac.toString().padStart(decimals, "0").replace(/0+$/, "");
  return fracStr ? `${whole}.${fracStr}` : `${whole}`;
}

export function potToPlanck(pot: string, decimals = 12): bigint {
  const [whole = "0", frac = ""] = pot.split(".");
  const fracPadded = frac.padEnd(decimals, "0").slice(0, decimals);
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fracPadded);
}
