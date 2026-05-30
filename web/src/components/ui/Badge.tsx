interface BadgeProps {
  label: string;
  variant?: "incoming" | "outgoing" | "active" | "cancelled" | "completed" | "brand";
  dot?: boolean;
  className?: string;
}

const styles: Record<string, string> = {
  incoming: "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20",
  outgoing: "bg-brand/10 text-brand-light border border-brand/20",
  active:   "bg-brand/10 text-brand-light border border-brand/20",
  cancelled:"bg-rose-500/10 text-rose-400 border border-rose-500/20",
  completed:"bg-gray-500/10 text-gray-400 border border-gray-500/20",
  brand:    "bg-brand/10 text-brand-light border border-brand/20",
};

const dots: Record<string, string> = {
  incoming: "bg-emerald-400",
  outgoing: "bg-brand-light",
  active:   "bg-brand-light animate-pulse",
  cancelled:"bg-rose-400",
  completed:"bg-gray-400",
  brand:    "bg-brand-light animate-pulse",
};

export default function Badge({ label, variant = "brand", dot = true, className = "" }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium ${styles[variant]} ${className}`}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full ${dots[variant]}`} />}
      {label}
    </span>
  );
}
