interface Preset {
  label: string;
  emoji: string;
  description: string;
  blocks: number;
}

const PRESETS: Preset[] = [
  { label: "1 hour test",         emoji: "⚡", description: "Demo stream",       blocks: 600 },
  { label: "Monthly salary",      emoji: "💼", description: "~30 days",          blocks: 432_000 },
  { label: "Annual subscription", emoji: "🗓️", description: "~365 days",         blocks: 5_256_000 },
  { label: "4-year vest",         emoji: "🌱", description: "Founder vesting",   blocks: 21_024_000 },
];

export default function PresetButtons({
  onPick,
  selected,
}: {
  onPick: (blocks: number, label: string) => void;
  selected?: string;
}) {
  return (
    <div>
      <label className="block text-xs text-gray-400 mb-2 uppercase tracking-wider">
        Quick presets
      </label>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {PRESETS.map((p) => {
          const active = selected === p.label;
          return (
            <button
              type="button"
              key={p.label}
              onClick={() => onPick(p.blocks, p.label)}
              className={`group rounded-xl px-3 py-3 text-left transition-all duration-150 border ${
                active
                  ? "bg-brand/15 border-brand/50 shadow-glow-sm"
                  : "bg-surface-elevated border-surface-border hover:bg-brand/10 hover:border-brand/30"
              }`}
            >
              <div className="text-lg mb-1">{p.emoji}</div>
              <div className={`text-sm font-semibold ${active ? "text-brand-light" : "text-white group-hover:text-brand-light"}`}>
                {p.label}
              </div>
              <div className="text-xs text-gray-500">{p.description}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
