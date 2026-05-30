import { planckToPOT } from "@/lib/contract";

interface Props {
  naiveTxCount: number;
  perTxFee?: bigint | null;
  variant: "card" | "banner";
}

function feeSavedPct(naiveTxCount: number): number {
  if (naiveTxCount <= 1) return 0;
  return (1 - 1 / naiveTxCount) * 100;
}

function formatPct(pct: number): string {
  if (pct >= 99.99) return pct.toFixed(4);
  if (pct >= 99) return pct.toFixed(2);
  return pct.toFixed(1);
}

export default function GasSaved({ naiveTxCount, perTxFee, variant }: Props) {
  const pct = feeSavedPct(naiveTxCount);
  const naiveFormatted = naiveTxCount.toLocaleString();

  if (variant === "banner") {
    if (naiveTxCount <= 0) return null;
    return (
      <div className="flex items-center gap-2 px-4 py-2.5 bg-emerald-900/20 border border-emerald-900/40 rounded-xl text-sm mb-4 animate-fade-in">
        <span className="text-emerald-400 text-base">⚡</span>
        <span className="text-gray-400">
          These streams replace{" "}
          <span className="text-white font-semibold">{naiveFormatted}</span>{" "}
          manual transfers —{" "}
          <span className="text-emerald-300 font-semibold">~{formatPct(pct)}% lower fees</span>
          {" "}thanks to FlowPay&apos;s real-time streaming.
        </span>
      </div>
    );
  }

  return (
    <div className="bg-surface-elevated border border-emerald-900/40 rounded-xl p-5 mb-6 animate-fade-in">
      <div className="flex items-center gap-2 mb-3">
        <span className="text-emerald-400 text-lg">⚡</span>
        <h3 className="text-sm font-semibold text-emerald-300 uppercase tracking-wider">
          Cost Efficiency
        </h3>
      </div>
      <div className="space-y-2 text-sm">
        <div className="flex justify-between">
          <span className="text-gray-400">With FlowPay</span>
          <span className="text-white font-semibold">1 stream + withdrawals on demand</span>
        </div>
        <div className="flex justify-between">
          <span className="text-gray-400">Paying every block</span>
          <span className="text-white font-semibold">{naiveFormatted} transfers</span>
        </div>
        {perTxFee != null && perTxFee > 0n && naiveTxCount > 0 && (
          <div className="flex justify-between">
            <span className="text-gray-400">Cost vs. paying every block</span>
            <span className="text-white font-semibold">
              ~{planckToPOT(perTxFee)} POT{" "}
              <span className="text-gray-500">vs</span>{" "}
              <span className="line-through text-gray-600">
                ~{planckToPOT(perTxFee * BigInt(naiveTxCount))} POT
              </span>
            </span>
          </div>
        )}
        <div className="pt-2 border-t border-surface-border/60 flex justify-between items-center">
          <span className="text-gray-400">Saved in fees</span>
          <span className="text-2xl font-bold text-emerald-300 tabular">~{formatPct(pct)}%</span>
        </div>
      </div>
    </div>
  );
}
