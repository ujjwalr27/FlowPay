import type { AppProps } from "next/app";
import { Inter } from "next/font/google";
import { WalletProvider } from "@/lib/WalletContext";
import "../styles/globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export default function App({ Component, pageProps }: AppProps) {
  return (
    <main className={`${inter.variable} font-sans`}>
      <WalletProvider>
        <Component {...pageProps} />
      </WalletProvider>
    </main>
  );
}
