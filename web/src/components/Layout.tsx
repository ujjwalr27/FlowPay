import Link from "next/link";
import { useRouter } from "next/router";
import { ReactNode } from "react";
import { useWallet } from "@/lib/WalletContext";

export default function Layout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { account, connect, disconnect, connecting } = useWallet();
  const isActive = (path: string) => router.pathname === path;

  const navLink = (href: string, label: string) => (
    <Link
      href={href}
      className={`px-3.5 py-1.5 rounded-lg text-sm font-medium transition-all duration-150 ${
        isActive(href)
          ? "bg-brand/20 text-brand-light shadow-glow-sm"
          : "text-gray-400 hover:text-white hover:bg-surface-elevated"
      }`}
    >
      {label}
    </Link>
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#06080d]">
      <header className="border-b border-gray-800/60 backdrop-blur-md sticky top-0 z-30 bg-[#06080d]/80">
        <div className="max-w-6xl mx-auto px-6 py-3.5 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5 shrink-0">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-brand to-brand-dark flex items-center justify-center text-white font-bold shadow-glow-sm">
              ⌁
            </div>
            <span className="font-bold text-xl tracking-tight">
              <span className="text-white">Flow</span>
              <span className="text-brand-light">Pay</span>
            </span>
            <span className="hidden sm:inline text-[10px] font-mono text-gray-600 border border-gray-800 rounded px-1.5 py-0.5">
              v1.0
            </span>
          </Link>

          <nav className="flex items-center gap-1">
            {navLink("/", "Streams")}
            {navLink("/create", "Create")}
            {navLink("/payroll", "Payroll")}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            {account ? (
              <>
                <span className="hidden sm:flex items-center gap-1.5 text-[11px] font-mono text-gray-400 border border-gray-800/80 rounded-full px-2.5 py-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  {account.meta.name ?? account.address.slice(0, 8)}
                </span>
                <button
                  onClick={disconnect}
                  className="text-[11px] font-mono text-gray-600 hover:text-rose-400 border border-gray-800/80 hover:border-rose-500/40 rounded-full px-2.5 py-1 transition-all"
                  title="Disconnect wallet"
                >
                  ✕
                </button>
              </>
            ) : (
              <button
                onClick={connect}
                disabled={connecting}
                className="text-[11px] font-mono text-brand-light border border-brand/30 hover:bg-brand/10 rounded-full px-2.5 py-1 transition-all disabled:opacity-50"
              >
                {connecting ? "Connecting…" : "Connect Wallet"}
              </button>
            )}
            <span className="hidden sm:flex items-center gap-1.5 text-[10px] font-mono text-gray-500 border border-gray-800/80 rounded-full px-2.5 py-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Portaldot · local devnet
            </span>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl mx-auto w-full px-4 sm:px-6 py-8">
        {children}
      </main>

      <footer className="border-t border-gray-800/60 text-center text-xs text-gray-700 py-4">
        ⚡ Real-time POT streams on Portaldot
      </footer>
    </div>
  );
}
