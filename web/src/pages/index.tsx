import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Layout from "@/components/Layout";
import ChainStats from "@/components/ChainStats";
import GasSaved from "@/components/GasSaved";
import Avatar from "@/components/ui/Avatar";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { useWallet } from "@/lib/WalletContext";
import {
  queryAllStreams,
  planckToPOT,
} from "@/lib/contract";
import type { Stream } from "@/lib/types";

type FilterKey = "all" | "incoming" | "outgoing" | "active" | "cancelled";

export default function Home() {
  const { account, accounts, api, contract, connect, switchAccount, error: walletError } = useWallet();
  const [streams, setStreams] = useState<Stream[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!account || !contract) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const all = await queryAllStreams(contract, account.address);
        if (cancelled) return;
        const mine = all.filter(
          (s) => s.payer === account.address || s.recipient === account.address
        );
        setStreams(mine.reverse());
      } catch (e) {
        if (!cancelled) setError(String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [account, contract, refreshKey]);

  useEffect(() => {
    if (!account || !contract) return;
    const t = setInterval(() => setRefreshKey((k) => k + 1), 6000);
    return () => clearInterval(t);
  }, [account, contract]);

  const visible = useMemo(() => {
    if (!account) return [];
    return streams.filter((s) => {
      const isIncoming = s.recipient === account.address;
      const isOutgoing = s.payer === account.address;
      switch (filter) {
        case "incoming":  return isIncoming;
        case "outgoing":  return isOutgoing;
        case "active":    return !s.cancelled;
        case "cancelled": return s.cancelled;
        default:          return true;
      }
    });
  }, [streams, filter, account]);

  const totals = useMemo(() => {
    if (!account)
      return { outgoing: 0n, incoming: 0n, withdrawnByMe: 0n, naiveTx: 0 };
    let outgoing = 0n, incoming = 0n, withdrawnByMe = 0n, naiveTx = 0;
    for (const s of streams) {
      if (s.cancelled) continue;
      naiveTx += s.endBlock - s.startBlock;
      if (s.payer === account.address) outgoing += s.deposit - s.withdrawn;
      if (s.recipient === account.address) {
        incoming += s.deposit - s.withdrawn;
        withdrawnByMe += s.withdrawn;
      }
    }
    return { outgoing, incoming, withdrawnByMe, naiveTx };
  }, [streams, account]);

  if (!account) {
    return (
      <Layout>
        <Hero onConnect={connect} error={walletError} />
      </Layout>
    );
  }

  return (
    <Layout>
      <ChainStats api={api} contract={contract} caller={account.address} refreshKey={refreshKey} />

      <div className="flex flex-wrap items-center justify-between gap-3 mb-6 animate-slide-up">
        <div>
          <h1 className="text-2xl font-bold">Your Streams</h1>
          <p className="text-sm text-gray-500">
            Continuous payments that settle in real time, in POT.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/payroll">
            <Button variant="secondary" size="sm">⚙ Run Payroll</Button>
          </Link>
          <Link href="/create">
            <Button size="sm">+ New Stream</Button>
          </Link>
        </div>
      </div>

      {totals.naiveTx > 0 && (
        <GasSaved variant="banner" naiveTxCount={totals.naiveTx} />
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-6">
        <Aggregate label="Sending" icon="↑" value={planckToPOT(totals.outgoing)} accent="text-rose-300" />
        <Aggregate label="Receiving" icon="↓" value={planckToPOT(totals.incoming)} accent="text-emerald-300" />
        <Aggregate label="Received" icon="✓" value={planckToPOT(totals.withdrawnByMe)} accent="text-brand-light" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <select
          className="bg-surface-elevated border border-surface-border rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-brand/50"
          value={account.address}
          onChange={(e) => switchAccount(e.target.value)}
        >
          {accounts.map((a) => (
            <option key={a.address} value={a.address}>
              {a.meta.name} — {a.address.slice(0, 10)}…
            </option>
          ))}
        </select>

        <div className="flex gap-1 bg-surface-elevated border border-surface-border rounded-xl p-1">
          {(["all", "incoming", "outgoing", "active", "cancelled"] as FilterKey[]).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 py-1 rounded-lg text-xs capitalize transition-all duration-150 ${
                filter === f
                  ? "bg-brand text-white shadow-glow-sm"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      {loading && streams.length === 0 ? (
        <SkeletonList />
      ) : visible.length === 0 ? (
        <EmptyState filter={filter} />
      ) : (
        <ul className="space-y-2.5">
          {visible.map((s) => (
            <StreamCard key={s.id} stream={s} myAddress={account.address} />
          ))}
        </ul>
      )}

      {error && <p className="text-red-400 text-sm mt-4 break-all">{error}</p>}
    </Layout>
  );
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function Hero({ onConnect, error }: { onConnect: () => void; error: string }) {
  return (
    <div className="max-w-5xl mx-auto py-16 animate-fade-in">
      <div className="text-center mb-14">
        <div className="eyebrow mb-5">Real-time payment streams</div>
        <h1 className="text-5xl md:text-6xl font-bold mb-5 tracking-tight leading-[1.05]">
          Stream <span className="text-brand-light">POT</span>,{" "}
          <span className="accent-italic">by the block.</span>
        </h1>
        <p className="text-lg text-gray-400 mb-10 max-w-xl mx-auto leading-relaxed">
          Real-time payments for payroll, vesting, subscriptions, and freelance
          retainers. No bridges. No wrapped tokens. Just POT, moving in real time.
        </p>
        <div className="flex justify-center">
          <Button size="lg" onClick={onConnect}>
            Connect Wallet →
          </Button>
        </div>
        {error && <p className="text-red-400 text-sm mt-6">{error}</p>}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <Feature
          n="01"
          title="Open a stream"
          body="Lock POT for a recipient over a set duration. One confirmation, funds secured."
          rows={[["Settles", "in real time"], ["Confirmations", "1"], ["Custody", "in escrow"]]}
        />
        <Feature
          n="02"
          title="Withdraw anytime"
          body="The balance unlocks continuously. The recipient claims theirs whenever they like."
          rows={[["Unlocks", "every block"], ["Claim", "on demand"], ["Trust", "none required"]]}
        />
        <Feature
          n="03"
          title="Top up, sell, or cancel"
          body="Extend the budget, sell the stream for early liquidity, or cancel with a fair split."
          rows={[["Top up", "extends end"], ["Sell", "transfer income"], ["Cancel", "split on-spot"]]}
        />
      </div>
    </div>
  );
}

function Feature({
  n,
  title,
  body,
  rows,
}: {
  n: string;
  title: string;
  body: string;
  rows: [string, string][];
}) {
  return (
    <div className="bg-surface-elevated/60 border border-white/[0.06] rounded-2xl p-5 hover:border-brand/30 hover:bg-surface-elevated transition-all duration-200">
      <div className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-white/[0.08] font-mono text-sm text-brand-light mb-4">
        {n}
      </div>
      <div className="font-semibold mb-1.5">{title}</div>
      <p className="text-sm text-gray-500 leading-relaxed mb-4">{body}</p>
      <div className="border-t border-white/[0.06] pt-3 space-y-0.5">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-center justify-between gap-3">
            <span className="tech-label">{k}</span>
            <span className="font-mono text-xs text-gray-300">{v}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Aggregate({ label, icon, value, accent }: { label: string; icon: string; value: string; accent: string }) {
  return (
    <div className="bg-surface-elevated/60 border border-white/[0.06] rounded-xl px-4 py-3.5 hover:border-brand/20 transition-all duration-200">
      <div className="flex items-center gap-1.5 mb-1.5">
        <span className="text-[10px] opacity-40">{icon}</span>
        <span className="tech-label">{label}</span>
      </div>
      <div className={`text-xl font-bold tabular ${accent}`}>
        {value} <span className="text-xs text-gray-500 font-normal font-mono">POT</span>
      </div>
    </div>
  );
}

function SkeletonList() {
  return (
    <ul className="space-y-2.5">
      {[0, 1, 2].map((i) => (
        <li key={i} className="h-20 bg-surface-elevated border border-surface-border rounded-xl animate-pulse" />
      ))}
    </ul>
  );
}

function EmptyState({ filter }: { filter: FilterKey }) {
  return (
    <div className="text-center py-20 border border-dashed border-surface-border rounded-2xl animate-fade-in">
      <div className="text-5xl mb-4">💸</div>
      <p className="text-gray-400 font-medium mb-1">
        {filter === "all" ? "No streams yet." : `No ${filter} streams.`}
      </p>
      <p className="text-sm text-gray-600 mb-6">
        {filter === "all" ? "Start paying someone in real time." : "Try a different filter."}
      </p>
      <div className="flex justify-center gap-3">
        <Link href="/create">
          <Button size="sm">+ New Stream</Button>
        </Link>
        <Link href="/payroll">
          <Button variant="secondary" size="sm">Run Payroll</Button>
        </Link>
      </div>
    </div>
  );
}

function StreamCard({ stream, myAddress }: { stream: Stream; myAddress: string }) {
  const isOutgoing = stream.payer === myAddress;
  const role = isOutgoing ? "outgoing" : "incoming";
  const counterpart = isOutgoing ? stream.recipient : stream.payer;
  // progress bar based on withdrawn / deposit
  const withdrawnPct = stream.deposit > 0n
    ? Math.min(100, Number((stream.withdrawn * 100n) / stream.deposit))
    : 0;

  return (
    <li className="animate-fade-in">
      <Link
        href={`/stream/${stream.id}`}
        className="flex items-center gap-4 p-4 bg-surface-elevated/60 border border-white/[0.06] rounded-xl hover:border-brand/40 hover:bg-surface-elevated hover:-translate-y-0.5 hover:shadow-glow-sm transition-all duration-200 group"
      >
        <Avatar address={counterpart} size={40} className="shrink-0" />

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1.5">
            <Badge
              label={stream.cancelled ? "Cancelled" : isOutgoing ? "Outgoing" : "Incoming"}
              variant={stream.cancelled ? "cancelled" : role}
            />
            <span className="text-sm font-semibold text-white group-hover:text-brand-light transition-colors">
              Stream #{stream.id}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex-1 h-1.5 bg-black/40 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  stream.cancelled
                    ? "bg-rose-500/60"
                    : "bg-gradient-to-r from-brand to-brand-light"
                }`}
                style={{ width: `${withdrawnPct}%` }}
              />
            </div>
            <span className="text-xs text-gray-600 font-mono shrink-0">
              {counterpart.slice(0, 8)}…
            </span>
          </div>
        </div>

        <div className="text-right shrink-0">
          <p className="text-sm font-bold tabular text-white font-mono">
            {planckToPOT(stream.deposit).slice(0,8)}{" "}
            <span className="text-xs text-gray-500 font-normal">POT</span>
          </p>
          <p className="text-[11px] text-gray-600 font-mono">
            #{stream.startBlock}–{stream.endBlock}
          </p>
        </div>

        <span className="text-gray-600 group-hover:text-gray-400 transition-colors">›</span>
      </Link>
    </li>
  );
}
