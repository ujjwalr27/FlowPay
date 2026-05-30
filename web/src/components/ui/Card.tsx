import { ReactNode } from "react";

interface CardProps {
  children: ReactNode;
  className?: string;
  hover?: boolean;
  glow?: boolean;
  onClick?: () => void;
}

export default function Card({ children, className = "", hover, glow, onClick }: CardProps) {
  const base =
    "bg-surface-elevated border border-surface-border rounded-xl transition-all duration-200";
  const hoverCls = hover
    ? "hover:border-brand/40 hover:bg-surface-hover hover:-translate-y-0.5 hover:shadow-glow-sm cursor-pointer"
    : "";
  const glowCls = glow ? "border-brand/40 shadow-glow" : "";

  return (
    <div
      className={`${base} ${hoverCls} ${glowCls} ${className}`}
      onClick={onClick}
    >
      {children}
    </div>
  );
}
