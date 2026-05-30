import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import Layout from "@/components/Layout";
import Avatar from "@/components/ui/Avatar";
import { useWallet } from "@/lib/WalletContext";
import {
  txBatchCreate,
  estimateBatchFee,
  potToPlanck,
  planckToPOT,
  BatchRow,
} from "@/lib/contract";

interface Row {
  recipient: string;
  amount: string;
  duration: string;
}

const STARTER_ROWS: Row[] = [
  { recipient: "5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty", amount: "1", duration: "200" },
  { recipient: "5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y", amount: "1", duration: "200" },
  { recipient: "5DAAnrj7VHTznn2AWBemMuyBwZWs6FNFjdyVXUeYum3PTXFy", amount: "1", duration: "200" },
];

export default function PayrollPage() {
  const router = useRouter();
  const { account, accounts, contract, connect, switchAccount } = useWallet();
  const [rows, setRows] = useState<Row[]>(STARTER_ROWS);
  const [status, setStatus] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState<{ firstId: number; count: number } | null>(null);
  const [batchFee, setBatchFee] = useState<bigint | null>(null);
  // Synchronous guard: blocks a double-click from queueing two signature
  // prompts before React re-renders the disabled button.
  const submittingRef = useRef(false);

  function updateRow(idx: number, field: keyof Row, value: string) {
    setRows((r) => r.map((row, i) => (i === idx ? { ...row, [field]: value } : row)));
  }

  function addRow() {
    setRows((r) => [...r, { recipient: "", amount: "", duration: "200" }]);
  }

  function removeRow(idx: number) {
    setRows((r) => r.filter((_, i) => i !== idx));
  }

  function loadFromCSV(text: string) {
    const parsed: Row[] = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [recipient, amount, duration] = l.split(/[,\t]/).map((s) => s.trim());
        return {
          recipient: recipient || "",
          amount: amount || "",
          duration: duration || "200",
        };
      });
    if (parsed.length > 0) setRows(parsed);
  }

  // Estimate network fee for the current batch
  useEffect(() => {
    let cancelled = false;
    const cleaned: BatchRow[] = rows
      .filter((r) => r.recipient && r.amount && r.duration)
      .map((r) => ({
        recipient: r.recipient.trim(),
        amountPlanck: potToPlanck(r.amount),
        durationBlocks: parseInt(r.duration, 10),
      }));
    if (!account || !contract || cleaned.length === 0) { setBatchFee(null); return; }
    const handle = setTimeout(async () => {
      try {
        const f = await estimateBatchFee(contract, account.address, cleaned);
        if (!cancelled) setBatchFee(f);
      } catch { if (!cancelled) setBatchFee(null); }
    }, 500);
    return () => { cancelled = true; clearTimeout(handle); };
  }, [account, contract, rows]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!account || submittingRef.current) return;
    submittingRef.current = true;
    setStatus("sending");
    setError("");
    setSuccess(null);
    try {
      const cleaned: BatchRow[] = rows
        .filter((r) => r.recipient && r.amount && r.duration)
        .map((r) => ({
          recipient: r.recipient.trim(),
          amountPlanck: potToPlanck(r.amount),
          durationBlocks: parseInt(r.duration, 10),
        }));
      if (cleaned.length === 0) throw new Error("Add at least one row with recipient, amount, and duration.");
      if (!contract) throw new Error("Contract not connected");

      const result = await txBatchCreate(contract, account, cleaned);
      setSuccess(result);
      setStatus("done");
      setRows([]); // clear so the form can't be re-submitted
    } catch (e) {
      setError(String(e));
      setStatus("error");
    } finally {
      submittingRef.current = false;
    }
  }

  const totalAmount = rows.reduce((acc, r) => {
    const n = parseFloat(r.amount || "0");
    return acc + (isFinite(n) ? n : 0);
  }, 0);
  const validRows = rows.filter((r) => r.recipient && r.amount && r.duration).length;

  return (
    <Layout>
      <div className="max-w-4xl mx-auto">
        <div className="mb-8">
          <div className="eyebrow mb-3">Batch</div>
          <div className="flex items-center gap-3 mb-2">
            <h1 className="text-3xl font-bold tracking-tight">Batch Payroll</h1>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-brand/10 text-brand-light border border-brand/30">
              1 confirmation · {validRows} streams
            </span>
          </div>
          <p className="text-sm text-gray-500">
            Pay your whole team in a single confirmation — it all goes through together, or not at all.
          </p>
        </div>

        {!account ? (
          <div className="bg-surface-elevated/60 border border-white/[0.06] rounded-2xl p-10 text-center">
            <div className="text-4xl mb-3">👛</div>
            <p className="text-gray-400 mb-5">Connect a wallet to run payroll.</p>
            <button
              onClick={connect}
              className="px-6 py-3 bg-gradient-to-br from-brand to-brand-dark rounded-xl text-white font-semibold hover:brightness-110 active:scale-[0.98] transition-all shadow-glow"
            >
              Connect Wallet →
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="bg-surface-elevated border border-surface-border rounded-xl p-5">
              <label className="block tech-label mb-1.5">Sending from</label>
              <select
                className="w-full bg-black/30 border border-white/[0.08] rounded-xl px-3.5 py-3 text-sm focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 transition-all"
                value={account.address}
                onChange={(e) => switchAccount(e.target.value)}
              >
                {accounts.map((a) => (
                  <option key={a.address} value={a.address}>
                    {a.meta.name} — {a.address.slice(0, 12)}…
                  </option>
                ))}
              </select>
            </div>

            {/* Row editor */}
            <div className="bg-surface-elevated/60 border border-white/[0.06] rounded-2xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-baseline gap-2">
                  <h2 className="font-semibold">Recipients</h2>
                  <span className="font-mono text-xs text-gray-600">{rows.length}</span>
                </div>
                <div className="flex gap-2">
                  <details className="relative">
                    <summary className="cursor-pointer list-none text-xs font-medium px-3 py-1.5 bg-black/30 border border-white/[0.08] rounded-lg hover:border-brand/40 transition-colors">
                      ⎘ Paste CSV
                    </summary>
                    <div className="absolute right-0 mt-2 w-80 z-10 bg-surface-elevated border border-white/[0.08] rounded-xl p-3 shadow-xl">
                      <p className="text-xs text-gray-500 mb-2">
                        One row per line: <code className="text-brand-light">address,amount,duration</code>
                      </p>
                      <textarea
                        placeholder="5FHneW...,1,200&#10;5FLSig...,2,200"
                        className="w-full h-32 bg-black/40 border border-white/[0.08] rounded-lg p-2 text-xs font-mono focus:outline-none focus:border-brand"
                        onChange={(e) => loadFromCSV(e.target.value)}
                      />
                    </div>
                  </details>
                  <button
                    type="button"
                    onClick={addRow}
                    className="text-xs font-medium px-3 py-1.5 bg-brand/15 hover:bg-brand/25 text-brand-light rounded-lg border border-brand/30 transition-colors"
                  >
                    + Add row
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="hidden md:grid grid-cols-12 gap-2 px-1">
                  <div className="col-span-1 tech-label">#</div>
                  <div className="col-span-6 tech-label">Recipient address</div>
                  <div className="col-span-2 tech-label">Amount (POT)</div>
                  <div className="col-span-2 tech-label">Duration</div>
                  <div className="col-span-1"></div>
                </div>
                {rows.map((row, idx) => {
                  const valid = row.recipient.trim().length > 40;
                  return (
                    <div
                      key={idx}
                      className="grid grid-cols-12 gap-2 items-center md:bg-black/20 md:border md:border-white/[0.04] md:rounded-lg md:px-1 md:py-1 hover:md:border-white/[0.08] transition-colors"
                    >
                      <div className="hidden md:flex col-span-1 items-center justify-center gap-1.5">
                        {valid ? (
                          <Avatar address={row.recipient} size={22} />
                        ) : (
                          <span className="font-mono text-xs text-gray-600">{String(idx + 1).padStart(2, "0")}</span>
                        )}
                      </div>
                      <input
                        value={row.recipient}
                        onChange={(e) => updateRow(idx, "recipient", e.target.value)}
                        placeholder="5Grw…"
                        className="col-span-12 md:col-span-6 bg-black/30 border border-white/[0.08] rounded-lg px-3 py-2.5 text-xs font-mono focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 transition-all placeholder:text-gray-600"
                      />
                      <input
                        type="number"
                        step="any"
                        value={row.amount}
                        onChange={(e) => updateRow(idx, "amount", e.target.value)}
                        placeholder="1"
                        className="col-span-5 md:col-span-2 bg-black/30 border border-white/[0.08] rounded-lg px-3 py-2.5 text-sm tabular focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 transition-all placeholder:text-gray-600"
                      />
                      <input
                        type="number"
                        value={row.duration}
                        onChange={(e) => updateRow(idx, "duration", e.target.value)}
                        placeholder="200"
                        className="col-span-5 md:col-span-2 bg-black/30 border border-white/[0.08] rounded-lg px-3 py-2.5 text-sm tabular focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 transition-all placeholder:text-gray-600"
                      />
                      <button
                        type="button"
                        onClick={() => removeRow(idx)}
                        className="col-span-2 md:col-span-1 flex items-center justify-center w-7 h-7 mx-auto rounded-lg text-gray-600 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                        title="Remove row"
                      >
                        ✕
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Summary */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <Summary label="Recipients" value={validRows.toString()} />
              <Summary label="Total POT" value={totalAmount.toString()} />
              <Summary label="Confirmations" value="1" accent />
              <Summary
                label="Network fee"
                value={batchFee !== null ? `≈ ${planckToPOT(batchFee)} POT` : "—"}
                sub="network fee (POT)"
              />
            </div>

            <button
              type="submit"
              disabled={status === "sending" || status === "done" || validRows === 0}
              className="w-full py-3.5 bg-gradient-to-br from-brand to-brand-dark rounded-xl text-white font-semibold disabled:opacity-40 disabled:pointer-events-none hover:brightness-110 active:scale-[0.99] transition-all shadow-glow"
            >
              {status === "sending"
                ? `Submitting ${validRows} streams…`
                : `Run Payroll · ${validRows} streams · ${totalAmount} POT →`}
            </button>

            {success && (
              <div className="bg-emerald-900/30 border border-emerald-800 rounded-lg p-4 text-sm">
                <p className="font-semibold text-emerald-300 mb-1">
                  ✓ {success.count} streams created in one block
                </p>
                <p className="text-gray-400">
                  IDs #{success.firstId}–#{success.firstId + success.count - 1}.{" "}
                  <button
                    onClick={() => router.push("/")}
                    className="text-brand-light hover:underline"
                  >
                    View on dashboard →
                  </button>
                </p>
              </div>
            )}

            {error && <p className="text-red-400 text-sm break-all">{error}</p>}
          </form>
        )}
      </div>
    </Layout>
  );
}

function Summary({ label, value, accent, sub }: { label: string; value: string; accent?: boolean; sub?: string }) {
  return (
    <div className="bg-surface-elevated/60 border border-white/[0.06] rounded-xl px-4 py-3.5">
      <div className="tech-label">{label}</div>
      <div className={`text-lg font-bold mt-1.5 tabular ${accent ? "text-brand-light" : "text-white"}`}>
        {value}
      </div>
      {sub && <div className="text-[10px] text-gray-600 mt-0.5 font-mono">{sub}</div>}
    </div>
  );
}
