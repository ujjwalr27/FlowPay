import { useEffect, useState } from "react";
import { ApiPromise } from "@polkadot/api";
import { ContractPromise } from "@polkadot/api-contract";
import { queryNextId, queryStream, planckToPOT } from "@/lib/contract";
import type { Stream } from "@/lib/types";

interface Props {
  api: ApiPromise | null;
  contract: ContractPromise | null;
  caller: string | null;
  refreshKey?: number;
}

export default function ChainStats({ api, contract, caller, refreshKey }: Props) {
  const [block, setBlock] = useState<number>(0);
  const [activeStreams, setActiveStreams] = useState<number>(0);
  const [totalStreams, setTotalStreams] = useState<number>(0);
  const [totalLocked, setTotalLocked] = useState<bigint>(0n);

  useEffect(() => {
    if (!api) return;
    let unsub: (() => void) | null = null;
    (async () => {
      unsub = await api.rpc.chain.subscribeNewHeads((header) => {
        setBlock(header.number.toNumber());
      });
    })();
    return () => { if (unsub) unsub(); };
  }, [api]);

  useEffect(() => {
    if (!contract || !caller) return;
    (async () => {
      try {
        const total = await queryNextId(contract, caller);
        const streams: Stream[] = [];
        for (let i = 0; i < total; i++) {
          const s = await queryStream(contract, caller, i);
          if (s) streams.push(s);
        }
        setTotalStreams(streams.length);
        setActiveStreams(streams.filter((s) => !s.cancelled).length);
        const lockedSum = streams
          .filter((s) => !s.cancelled)
          .reduce((acc, s) => acc + (s.deposit - s.withdrawn), 0n);
        setTotalLocked(lockedSum);
      } catch { /* network blip */ }
    })();
  }, [contract, caller, refreshKey]);

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8 animate-fade-in">
      <Stat icon="🔗" label="Latest block" value={block ? `#${block.toLocaleString()}` : "…"} accent />
      <Stat icon="▶" label="Active streams" value={activeStreams.toString()} />
      <Stat icon="∑" label="Total streams" value={totalStreams.toString()} />
      <Stat icon="🔒" label="POT locked" value={planckToPOT(totalLocked).slice(0, 8)} suffix="POT" />
    </div>
  );
}

function Stat({
  icon,
  label,
  value,
  suffix,
  accent,
}: {
  icon: string;
  label: string;
  value: string;
  suffix?: string;
  accent?: boolean;
}) {
  return (
    <div className="bg-surface-elevated/60 border border-white/[0.06] rounded-xl px-4 py-3.5 relative overflow-hidden hover:border-brand/30 transition-all duration-200">
      {accent && (
        <div className="absolute top-0 right-0 w-20 h-20 bg-brand/10 rounded-full blur-2xl pointer-events-none" />
      )}
      <div className="flex items-center gap-1.5 mb-1.5">
        <span className="text-[10px] opacity-40">{icon}</span>
        <span className="tech-label">{label}</span>
      </div>
      <div className="text-2xl font-bold flex items-baseline gap-1 tabular">
        <span className={accent ? "text-brand-light" : "text-white"}>{value}</span>
        {suffix && <span className="text-xs text-gray-500 font-mono">{suffix}</span>}
      </div>
    </div>
  );
}
