import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/router";
import Layout from "@/components/Layout";
import GasSaved from "@/components/GasSaved";
import { useWallet } from "@/lib/WalletContext";
import {
  queryStream,
  queryAccrued,
  txWithdraw,
  txCancel,
  txTopUp,
  txTransferStream,
  estimateWithdrawFee,
  estimateCancelFee,
  estimateTopUpFee,
  estimateTransferFee,
  planckToPOT,
  potToPlanck,
} from "@/lib/contract";
import type { Stream } from "@/lib/types";

// Block interval used for the live-accrual interpolation between on-chain
// block updates. Override via NEXT_PUBLIC_BLOCK_MS to match your node's
// cadence — the demo block-producer loop mints 1 block/sec, so set 1000.
const BLOCK_MS = Number(process.env.NEXT_PUBLIC_BLOCK_MS) || 6000;

export default function StreamPage() {
  const router = useRouter();
  const id = Number(router.query.id);

  const { account, accounts, api, contract, switchAccount } = useWallet();
  const [stream, setStream] = useState<Stream | null>(null);
  const [accrued, setAccrued] = useState<bigint>(0n);
  const [currentBlock, setCurrentBlock] = useState(0);
  const [lastBlockUpdateAt, setLastBlockUpdateAt] = useState<number>(Date.now());
  // forces a re-render every 100ms for the live counter (referenced in useMemo deps)
  const [tick, setTick] = useState(0);
  const [txStatus, setTxStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState("");
  const [showTopUp, setShowTopUp] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);
  const [topUpAmount, setTopUpAmount] = useState("");
  const [transferTo, setTransferTo] = useState("");
  const submittingRef = useRef(false);
  const [withdrawFee, setWithdrawFee] = useState<bigint | null>(null);
  const [cancelFee, setCancelFee] = useState<bigint | null>(null);
  const [topUpFee, setTopUpFee] = useState<bigint | null>(null);
  const [transferFee, setTransferFee] = useState<bigint | null>(null);

  const refresh = useCallback(async (force = false) => {
    if (!contract || !account || isNaN(id)) return;
    if (!force && submittingRef.current) return;
    const [s, a, header] = await Promise.all([
      queryStream(contract, account.address, id),
      queryAccrued(contract, account.address, id),
      api?.rpc.chain.getHeader(),
    ]);
    setStream(s);
    setAccrued(a);
    if (header) {
      setCurrentBlock(header.number.toNumber());
      setLastBlockUpdateAt(Date.now());
    }
  }, [contract, account, id, api]);

  // Subscribe to new chain heads — drives the per-block refresh
  useEffect(() => {
    if (!api || !contract || !account) return;
    refresh();
    let unsub: (() => void) | null = null;
    (async () => {
      unsub = await api.rpc.chain.subscribeNewHeads(() => {
        refresh();
      });
    })();
    return () => {
      if (unsub) unsub();
    };
  }, [api, contract, account, refresh]);

  // 100ms tick for the interpolated counter
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 100);
    return () => clearInterval(t);
  }, []);

  // Estimate withdraw fee once stream + contract + account are ready
  useEffect(() => {
    if (!contract || !account || isNaN(id)) return;
    estimateWithdrawFee(contract, account.address, id)
      .then(setWithdrawFee)
      .catch(() => setWithdrawFee(null));
  }, [contract, account, id]);

  // Estimate cancel fee
  useEffect(() => {
    if (!contract || !account || isNaN(id)) return;
    estimateCancelFee(contract, account.address, id)
      .then(setCancelFee)
      .catch(() => setCancelFee(null));
  }, [contract, account, id]);

  // Estimate top-up fee (debounced, updates when topUpAmount changes)
  useEffect(() => {
    let cancelled = false;
    const amt = parseFloat(topUpAmount);
    if (!contract || !account || !topUpAmount || !isFinite(amt) || amt <= 0) {
      setTopUpFee(null); return;
    }
    const handle = setTimeout(() => {
      estimateTopUpFee(contract, account.address, id, potToPlanck(topUpAmount))
        .then((f) => { if (!cancelled) setTopUpFee(f); })
        .catch(() => { if (!cancelled) setTopUpFee(null); });
    }, 400);
    return () => { cancelled = true; clearTimeout(handle); };
  }, [contract, account, id, topUpAmount]);

  // Estimate transfer fee (debounced, updates when transferTo changes)
  useEffect(() => {
    let cancelled = false;
    if (!contract || !account || !transferTo.trim()) { setTransferFee(null); return; }
    const handle = setTimeout(() => {
      estimateTransferFee(contract, account.address, id, transferTo.trim())
        .then((f) => { if (!cancelled) setTransferFee(f); })
        .catch(() => { if (!cancelled) setTransferFee(null); });
    }, 400);
    return () => { cancelled = true; clearTimeout(handle); };
  }, [contract, account, id, transferTo]);

  async function handleWithdraw() {
    if (!contract || !account || submittingRef.current) return;
    submittingRef.current = true;
    setTxStatus("sending");
    setError("");
    try {
      await txWithdraw(contract, account, id);
      await refresh(true);
      setTxStatus("idle");
    } catch (e) {
      setError(String(e));
      setTxStatus("idle");
    } finally {
      submittingRef.current = false;
    }
  }

  async function handleCancel() {
    if (!contract || !account || submittingRef.current) return;
    submittingRef.current = true;
    setTxStatus("sending");
    setError("");
    try {
      await txCancel(contract, account, id);
      await refresh(true);
      setTxStatus("idle");
    } catch (e) {
      setError(String(e));
      setTxStatus("idle");
    } finally {
      submittingRef.current = false;
    }
  }

  async function handleTopUp() {
    if (!contract || !account || !topUpAmount || submittingRef.current) return;
    if (stream && currentBlock >= stream.endBlock) return; // completed — top-up invalid
    submittingRef.current = true;
    setTxStatus("sending");
    setError("");
    try {
      await txTopUp(contract, account, id, potToPlanck(topUpAmount));
      setTopUpAmount("");
      setShowTopUp(false);
      await refresh(true);
      setTxStatus("idle");
    } catch (e) {
      setError(String(e));
      setTxStatus("idle");
    } finally {
      submittingRef.current = false;
    }
  }

  async function handleTransfer() {
    if (!contract || !account || !transferTo || submittingRef.current) return;
    submittingRef.current = true;
    setTxStatus("sending");
    setError("");
    try {
      await txTransferStream(contract, account, id, transferTo.trim());
      setTransferTo("");
      setShowTransfer(false);
      await refresh(true);
      setTxStatus("idle");
    } catch (e) {
      setError(String(e));
      setTxStatus("idle");
    } finally {
      submittingRef.current = false;
    }
  }

  // ── Derived values ──────────────────────────────────────────────────────────

  // Block used for progress/header — frozen at the on-chain cancel block once
  // cancelled, so the bar stops climbing (correct even after a page reload).
  const effectiveBlock =
    stream?.cancelled && stream.cancelledAt > 0 ? stream.cancelledAt : currentBlock;

  // Interpolated accrued: between blocks, advance proportionally with wall-clock time
  const interpolatedAccrued = useMemo(() => {
    if (!stream || stream.cancelled) return accrued;
    if (currentBlock >= stream.endBlock) return accrued;
    const duration = stream.endBlock - stream.startBlock;
    if (duration <= 0) return accrued;
    const elapsedSinceBlock = Math.min(
      BLOCK_MS,
      Date.now() - lastBlockUpdateAt
    );
    const fractionOfBlock = elapsedSinceBlock / BLOCK_MS;
    // Per-block rate (planck per block)
    const ratePerBlock = stream.deposit / BigInt(duration);
    const extra = BigInt(Math.floor(Number(ratePerBlock) * fractionOfBlock));
    void tick; // re-evaluate on tick
    return accrued + extra;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accrued, stream, currentBlock, lastBlockUpdateAt, tick]);

  const progress = useMemo(() => {
    if (!stream) return 0;
    if (stream.endBlock <= stream.startBlock) return 100;
    const duration = stream.endBlock - stream.startBlock;
    const elapsed = effectiveBlock - stream.startBlock;
    // Once cancelled, freeze the bar — no time interpolation past the cancel block.
    const fractionOfBlock = stream.cancelled
      ? 0
      : Math.min(1, (Date.now() - lastBlockUpdateAt) / BLOCK_MS);
    const interpolatedElapsed = elapsed + fractionOfBlock;
    void tick;
    return Math.min(100, Math.max(0, (interpolatedElapsed / duration) * 100));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stream, effectiveBlock, lastBlockUpdateAt, tick]);

  const isRecipient = account && stream && account.address === stream.recipient;
  const isPayer = account && stream && account.address === stream.payer;
  // A stream that has run to its end block (but wasn't cancelled). Top-up and
  // cancel are no longer valid — the contract rejects top_up with StreamEnded.
  const isCompleted = !!stream && !stream.cancelled && currentBlock >= stream.endBlock;

  if (!stream) {
    return (
      <Layout>
        <div className="max-w-3xl mx-auto">
          <div className="h-32 bg-surface-elevated border border-surface-border rounded-lg animate-pulse" />
        </div>
      </Layout>
    );
  }

  const totalBlocks = stream.endBlock - stream.startBlock;
  const remainingBlocks = Math.max(0, stream.endBlock - currentBlock);
  const remainingSec = remainingBlocks * 6;
  const human =
    remainingSec < 60
      ? `${remainingSec}s`
      : remainingSec < 3600
      ? `${Math.round(remainingSec / 60)} min`
      : remainingSec < 86400
      ? `${(remainingSec / 3600).toFixed(1)} hrs`
      : `${(remainingSec / 86400).toFixed(1)} days`;

  return (
    <Layout>
      <div className="max-w-3xl mx-auto">
        <button
          onClick={() => router.push("/")}
          className="text-sm text-gray-500 hover:text-white mb-4 transition-colors"
        >
          ← Back to streams
        </button>

        <div className="flex items-center justify-between mb-2">
          <h1 className="text-3xl font-bold tracking-tight tabular">Stream #{id}</h1>
          <div className="flex items-center gap-2">
            {stream.cancelled ? (
              <span className="px-2.5 py-1 text-xs font-medium bg-rose-500/10 text-rose-400 border border-rose-500/20 rounded-full flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                Cancelled
              </span>
            ) : currentBlock >= stream.endBlock ? (
              <span className="px-2.5 py-1 text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-full flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                Completed
              </span>
            ) : (
              <span className="px-2.5 py-1 text-xs font-medium bg-brand/10 text-brand-light border border-brand/20 rounded-full flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-brand-light animate-pulse" />
                Streaming
              </span>
            )}
          </div>
        </div>
        <p className="text-sm text-gray-500 mb-8">
          {stream.cancelled
            ? "This stream was cancelled. Final balances were paid out atomically."
            : currentBlock >= stream.endBlock
            ? "Stream complete — full deposit available for withdraw."
            : `${human} remaining · block ${currentBlock} of ${stream.endBlock}`}
        </p>

        {/* Account switcher */}
        {accounts.length > 0 && (
          <div className="mb-6">
            <label className="block tech-label mb-1.5">Acting as</label>
            <select
              className="bg-surface-elevated border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 transition-all"
              value={account?.address ?? ""}
              onChange={(e) => switchAccount(e.target.value)}
            >
              {accounts.map((a) => (
                <option key={a.address} value={a.address}>
                  {a.meta.name} — {a.address.slice(0, 10)}…
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Live counter hero card */}
        <div className="bg-gradient-to-br from-surface-elevated/80 to-brand/[0.07] border border-white/[0.06] rounded-2xl p-6 mb-6 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-48 h-48 bg-brand/10 rounded-full blur-3xl pointer-events-none" />
          <div className="relative">
            <div className="eyebrow mb-2">
              {isRecipient ? "Available to withdraw" : "Streamed so far"}
            </div>
            <div className="flex items-baseline gap-2 mb-4">
              <span className={`text-5xl font-bold tabular ${interpolatedAccrued > 0n ? "text-brand-light" : "text-white"} font-mono`}>
                {planckToPOT(interpolatedAccrued).slice(0, 14)}
              </span>
              <span className="text-lg text-gray-500">POT</span>
              {!stream.cancelled && currentBlock < stream.endBlock && (
                <span className="flex items-center gap-1 text-xs text-emerald-400 ml-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse inline-block" />
                  streaming
                </span>
              )}
            </div>

            <div className="mb-3">
              <div className="flex justify-between text-xs text-gray-400 mb-1.5">
                <span className="tabular">{progress.toFixed(2)}% streamed</span>
                <span className="tabular">{planckToPOT(stream.deposit)} POT total</span>
              </div>
              <div className="w-full bg-black/40 rounded-full h-2.5 overflow-hidden">
                <div
                  className={`h-2.5 rounded-full ${!stream.cancelled && currentBlock < stream.endBlock ? "shimmer-bar" : "bg-gradient-to-r from-brand to-brand-light"}`}
                  style={{ width: `${progress}%`, transition: "width 0.1s linear" }}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <div className="tech-label">Start</div>
                <div className="text-gray-200 font-mono text-sm tabular mt-0.5">#{stream.startBlock}</div>
              </div>
              <div className="text-center">
                <div className="tech-label">Current</div>
                <div className="text-brand-light font-mono text-sm font-semibold tabular mt-0.5">#{effectiveBlock}</div>
              </div>
              <div className="text-right">
                <div className="tech-label">End</div>
                <div className="text-gray-200 font-mono text-sm tabular mt-0.5">#{stream.endBlock}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Gas efficiency card */}
        <GasSaved naiveTxCount={totalBlocks} perTxFee={withdrawFee} variant="card" />

        {/* Stream details */}
        <div className="bg-surface-elevated/60 border border-white/[0.06] rounded-xl p-5 mb-6">
          <div className="eyebrow mb-4">Stream details</div>
          <div className="space-y-2.5">
            <Row label="Payer" value={stream.payer} mono />
            <Row label="Recipient" value={stream.recipient} mono />
            <Row label="Total deposit" value={`${planckToPOT(stream.deposit)} POT`} />
            <Row label="Already withdrawn" value={`${planckToPOT(stream.withdrawn)} POT`} />
            <Row
              label="Rate"
              value={`${(Number(stream.deposit) / 1e12 / totalBlocks).toFixed(6)} POT/block`}
            />
          </div>
        </div>

        {/* Actions */}
        {!stream.cancelled && (
          <div className="space-y-3 mb-4">
            <div className="flex flex-wrap gap-3">
              {isRecipient && (
                <>
                  <button
                    onClick={handleWithdraw}
                    disabled={txStatus === "sending" || accrued === 0n}
                    className="flex-1 min-w-[180px] py-3.5 bg-gradient-to-br from-brand to-brand-dark rounded-xl text-white font-semibold disabled:opacity-40 disabled:pointer-events-none hover:brightness-110 active:scale-[0.99] transition-all shadow-glow"
                  >
                    {txStatus === "sending" ? "Sending…" : `Withdraw ${planckToPOT(accrued).slice(0, 10)} POT`}
                  </button>
                  <button
                    onClick={() => {
                      setShowTransfer((s) => !s);
                      setShowTopUp(false);
                    }}
                    className="px-5 py-3.5 bg-surface-elevated border border-white/[0.08] hover:border-brand/40 hover:bg-surface-hover rounded-xl text-white font-semibold transition-all"
                  >
                    ↗ Sell / Transfer
                  </button>
                </>
              )}
              {isPayer && (
                <>
                  <button
                    onClick={() => {
                      if (isCompleted) return;
                      setShowTopUp((s) => !s);
                      setShowTransfer(false);
                    }}
                    disabled={isCompleted}
                    className="flex-1 min-w-[180px] py-3.5 bg-gradient-to-br from-emerald-600 to-emerald-700 rounded-xl text-white font-semibold hover:brightness-110 active:scale-[0.99] transition-all shadow-glow-emerald disabled:opacity-40 disabled:pointer-events-none"
                  >
                    + Add Funds
                  </button>
                  <button
                    onClick={handleCancel}
                    disabled={txStatus === "sending" || isCompleted}
                    className="px-5 py-3.5 bg-rose-500/10 border border-rose-500/30 text-rose-400 hover:bg-rose-500/20 hover:border-rose-500/50 rounded-xl font-semibold disabled:opacity-40 disabled:pointer-events-none transition-all"
                  >
                    {txStatus === "sending" ? "Sending…" : "Cancel Stream"}
                  </button>
                </>
              )}
              {!isRecipient && !isPayer && (
                <div className="flex-1 text-center py-3.5 bg-surface-elevated/60 border border-white/[0.06] rounded-xl text-sm text-gray-500">
                  You are an observer of this stream. Switch accounts to act on it.
                </div>
              )}
            </div>

            {/* Completed note for the payer */}
            {isPayer && isCompleted && (
              <div className="px-1 text-xs text-gray-500">
                Stream completed — top-up and cancel are unavailable.
              </div>
            )}

            {/* Network fee footnote */}
            {(isRecipient || isPayer) && !isCompleted && (withdrawFee !== null || cancelFee !== null) && (
              <div className="flex flex-wrap gap-4 px-1 text-xs text-gray-500">
                {isRecipient && withdrawFee !== null && (
                  <span>Network fee ≈ <span className="text-gray-300">{planckToPOT(withdrawFee)} POT</span></span>
                )}
                {isPayer && cancelFee !== null && (
                  <span>Network fee ≈ <span className="text-gray-300">{planckToPOT(cancelFee)} POT</span></span>
                )}
              </div>
            )}

            {/* Top up form */}
            {showTopUp && isPayer && (
              <div className="bg-surface-elevated/60 border border-white/[0.06] rounded-xl p-5 animate-fade-in">
                <div className="eyebrow mb-3">
                  Add funds — extends end, keeps rate
                </div>
                <div className="flex gap-2">
                  <input
                    type="number"
                    step="any"
                    placeholder="Amount of POT to add"
                    value={topUpAmount}
                    onChange={(e) => setTopUpAmount(e.target.value)}
                    className="flex-1 bg-black/30 border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-sm tabular focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 transition-all placeholder:text-gray-600"
                  />
                  <button
                    onClick={handleTopUp}
                    disabled={txStatus === "sending" || !topUpAmount}
                    className="px-5 py-2.5 bg-gradient-to-br from-emerald-600 to-emerald-700 hover:brightness-110 active:scale-[0.98] disabled:opacity-40 rounded-xl text-white text-sm font-semibold transition-all"
                  >
                    {txStatus === "sending" ? "Sending…" : "Confirm"}
                  </button>
                </div>
                {topUpAmount && parseFloat(topUpAmount) > 0 && (
                  <div className="text-xs text-gray-500 mt-2 space-y-0.5">
                    <p>
                      Adds ≈{" "}
                      {Math.floor(
                        (parseFloat(topUpAmount) * totalBlocks) /
                          (Number(stream.deposit) / 1e12)
                      )}{" "}
                      blocks to the stream
                    </p>
                    <p>
                      Network fee ≈{" "}
                      <span className="text-gray-300">
                        {topUpFee !== null ? `${planckToPOT(topUpFee)} POT` : "estimating…"}
                      </span>
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Transfer form */}
            {showTransfer && isRecipient && (
              <div className="bg-surface-elevated/60 border border-white/[0.06] rounded-xl p-5 animate-fade-in">
                <div className="eyebrow mb-3">
                  Sell or transfer — get liquidity before it completes
                </div>
                <div className="flex gap-2">
                  <input
                    placeholder="New recipient address (5…)"
                    value={transferTo}
                    onChange={(e) => setTransferTo(e.target.value)}
                    className="flex-1 bg-black/30 border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 transition-all placeholder:text-gray-600"
                  />
                  <button
                    onClick={handleTransfer}
                    disabled={txStatus === "sending" || !transferTo}
                    className="px-5 py-2.5 bg-gradient-to-br from-brand to-brand-dark hover:brightness-110 active:scale-[0.98] disabled:opacity-40 rounded-xl text-white text-sm font-semibold transition-all"
                  >
                    {txStatus === "sending" ? "Sending…" : "Confirm"}
                  </button>
                </div>
                <div className="text-xs text-gray-500 mt-2 space-y-0.5">
                  <p>
                    Need cash before the stream ends? Hand the remaining stream to a buyer or another
                    wallet. Future accrual goes to them — everything you&apos;ve already withdrawn stays yours.
                  </p>
                  {transferTo.trim() && (
                    <p>
                      Network fee ≈{" "}
                      <span className="text-gray-300">
                        {transferFee !== null ? `${planckToPOT(transferFee)} POT` : "estimating…"}
                      </span>
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {error && (
          <p
            className="text-red-400 text-sm break-all cursor-pointer hover:text-red-300 transition-colors"
            onClick={() => { setError(""); setTxStatus("idle"); }}
            title="Click to dismiss"
          >
            {error}
          </p>
        )}
      </div>
    </Layout>
  );
}

function Row({
  label,
  value,
  mono,
  highlight,
}: {
  label: string;
  value: string;
  mono?: boolean;
  highlight?: boolean;
}) {
  return (
    <div className="flex justify-between gap-4 items-center">
      <span className="tech-label shrink-0">{label}</span>
      <span
        className={[
          "text-right break-all font-mono text-xs tabular",
          mono ? "text-gray-400" : "text-gray-200",
          highlight ? "text-brand-light font-semibold" : "",
        ].join(" ")}
      >
        {value}
      </span>
    </div>
  );
}
