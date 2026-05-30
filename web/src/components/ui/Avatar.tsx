/** Deterministic gradient avatar generated from an address string. No external dep. */

function hashAddress(addr: string): number {
  let h = 0;
  for (let i = 0; i < addr.length; i++) {
    h = (Math.imul(31, h) + addr.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

const GRADIENTS = [
  ["#3B82F6", "#60A5FA"],
  ["#06b6d4", "#3B82F6"],
  ["#10b981", "#06b6d4"],
  ["#6366f1", "#3B82F6"],
  ["#0ea5e9", "#6366f1"],
  ["#3b82f6", "#10b981"],
  ["#8b5cf6", "#3B82F6"],
  ["#14b8a6", "#3B82F6"],
];

interface AvatarProps {
  address: string;
  size?: number;
  className?: string;
}

export default function Avatar({ address, size = 32, className = "" }: AvatarProps) {
  const [from, to] = GRADIENTS[hashAddress(address) % GRADIENTS.length];
  const initials = address.slice(0, 2).toUpperCase();
  return (
    <div
      className={`rounded-lg flex items-center justify-center text-white font-bold shrink-0 ${className}`}
      style={{
        width: size,
        height: size,
        background: `linear-gradient(135deg, ${from}, ${to})`,
        fontSize: size * 0.34,
      }}
    >
      {initials}
    </div>
  );
}
