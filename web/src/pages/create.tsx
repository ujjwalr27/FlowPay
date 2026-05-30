import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import Layout from "@/components/Layout";
import PresetButtons from "@/components/PresetButtons";
import Button from "@/components/ui/Button";
import { useWallet } from "@/lib/WalletContext";
import {
  txCreateStream,
  estimateCreateFee,
  potToPlanck,
  planckToPOT,
} from "@/lib/contract";

const BLOCK_SECONDS = 6;

function humanDuration(blocks: number) {
  if (!blocks || blocks <= 0) return "—";
  const sec = blocks * BLOCK_SECONDS;
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.round(sec / 60)} min`;
  if (sec < 86400) return `${(sec / 3600).toFixed(1)} hrs`;
  if (sec < 86400 * 30) return `${(sec / 86400).toFixed(1)} days`;
  if (sec < 86400 * 365) return `${(sec / (86400 * 30)).toFixed(1)} months`;
  return `${(sec / (86400 * 365)).toFixed(1)} years`;
}

export default function CreatePage() {
  const router = useRouter();
  const { account, accounts, contract, connect, switchAccount, connecting } = useWallet();
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");
  const [duration, setDuration] = useState("");
  const [presetLabel, setPresetLabel] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [error, setError] = useState("");
  const [fee, setFee] = useState<bigint | null>(null);
  const submittingRef = useRef(false);

  // Estimate the network fee (POT) whenever the inputs form a valid tx.
  useEffect(() => {
    let cancelled = false;
    const durBlocks = parseInt(duration, 10);
    if (!account || !contract || !recipient || !amount || parseFloat(amount) <= 0 || !durBlocks || durBlocks <= 0) {
      setFee(null);
      return;
    }
    const handle = setTimeout(async () => {
      try {
        const f = await estimateCreateFee(
          contract,
          account.address,
          recipient,
          potToPlanck(amount),
          durBlocks
        );
        if (!cancelled) setFee(f);
      } catch {
        if (!cancelled) setFee(null);
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [account, contract, recipient, amount, duration]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!account || !contract || submittingRef.current) return;
    submittingRef.current = true;
    setStatus("sending");
    setError("");
    try {
      const depositPlanck = potToPlanck(amount);
      const durationBlocks = parseInt(duration, 10);
      const id = await txCreateStream(contract, account, recipient, depositPlanck, durationBlocks);
      router.push(`/stream/${id}`);
    } catch (e) {
      setError(String(e));
      setStatus("error");
      submittingRef.current = false;
    }
  }

  return (
    <Layout>
      <div className="max-w-2xl mx-auto">
        <div className="mb-8">
          <div className="eyebrow mb-3">New stream</div>
          <h1 className="text-3xl font-bold mb-2 tracking-tight">Create Stream</h1>
          <p className="text-sm text-gray-500">
            Lock POT now, release it to the recipient continuously over time.
          </p>
        </div>

        {!account ? (
          <div className="bg-surface-elevated/60 border border-white/[0.06] rounded-2xl p-10 text-center">
            <div className="text-4xl mb-3">👛</div>
            <p className="text-gray-400 mb-5">Connect a wallet to create a stream.</p>
            <Button size="lg" onClick={connect} disabled={connecting}>
              {connecting ? "Connecting…" : "Connect Wallet →"}
            </Button>
            {error && <p className="text-red-400 text-sm mt-4">{error}</p>}
          </div>
        ) : (
          <form onSubmit={handleCreate} className="space-y-6 bg-surface-elevated/60 border border-white/[0.06] rounded-2xl p-6 animate-fade-in">
            <div>
              <label className="block tech-label mb-1.5">Sending from</label>
              <select
                className="w-full bg-black/30 border border-white/[0.08] rounded-xl px-3.5 py-3 text-sm focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 transition-all placeholder:text-gray-600"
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

            <div>
              <label className="block tech-label mb-1.5">Recipient address</label>
              <input
                required
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                placeholder="5Grw…"
                className="w-full bg-black/40 border border-surface-border rounded-lg px-3 py-2.5 text-sm font-mono focus:outline-none focus:border-brand"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block tech-label mb-1.5">Amount (POT)</label>
                <input
                  required
                  type="number"
                  min="0"
                  step="any"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="100"
                  className="w-full bg-black/30 border border-white/[0.08] rounded-xl px-3.5 py-3 text-sm focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 transition-all placeholder:text-gray-600"
                />
              </div>
              <div>
                <label className="block tech-label mb-1.5">Duration (blocks)</label>
                <input
                  required
                  type="number"
                  min="1"
                  value={duration}
                  onChange={(e) => {
                    setDuration(e.target.value);
                    setPresetLabel("");
                  }}
                  placeholder="200"
                  className="w-full bg-black/30 border border-white/[0.08] rounded-xl px-3.5 py-3 text-sm focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 transition-all placeholder:text-gray-600"
                />
              </div>
            </div>

            <PresetButtons
              selected={presetLabel}
              onPick={(blocks, label) => {
                setDuration(blocks.toString());
                setPresetLabel(label);
              }}
            />

            {duration && parseInt(duration, 10) > 0 && (
              <div className="bg-black/30 border border-white/[0.06] rounded-xl px-5 py-4 animate-fade-in">
                <div className="eyebrow mb-3">Summary</div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <span className="tech-label">Duration</span>
                    <span className="font-mono text-xs text-gray-200 tabular">
                      {humanDuration(parseInt(duration, 10))}
                      {presetLabel && <span className="ml-2 text-brand-light">· {presetLabel}</span>}
                    </span>
                  </div>
                  {amount && parseFloat(amount) > 0 && (
                    <div className="flex items-center justify-between gap-3">
                      <span className="tech-label">Rate</span>
                      <span className="font-mono text-xs text-gray-200 tabular">
                        {(parseFloat(amount) / parseInt(duration, 10)).toFixed(6)} POT/block
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.06]">
                    <span className="tech-label">Network fee</span>
                    <span className="font-mono text-xs text-gray-200 tabular">
                      {fee !== null ? `≈ ${planckToPOT(fee)} POT` : "estimating…"}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={status === "sending" || !recipient || !amount || !duration}
              className="w-full py-3.5 bg-gradient-to-br from-brand to-brand-dark rounded-xl text-white font-semibold disabled:opacity-40 disabled:pointer-events-none hover:brightness-110 active:scale-[0.99] transition-all shadow-glow"
            >
              {status === "sending" ? "Sending transaction…" : "Create Stream →"}
            </button>

            {error && (
              <p className="text-red-400 text-sm break-all">{error}</p>
            )}
          </form>
        )}
      </div>
    </Layout>
  );
}
