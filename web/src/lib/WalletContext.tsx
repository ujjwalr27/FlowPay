import { createContext, useContext, useEffect, useState, useCallback, ReactNode } from "react";
import { ApiPromise } from "@polkadot/api";
import { ContractPromise } from "@polkadot/api-contract";
import { InjectedAccountWithMeta } from "@polkadot/extension-inject/types";
import { connectWallet, getApi, getContract } from "./contract";
import ABI from "./flow_pay.json";

interface WalletState {
  account: InjectedAccountWithMeta | null;
  accounts: InjectedAccountWithMeta[];
  api: ApiPromise | null;
  contract: ContractPromise | null;
  connecting: boolean;
  error: string;
  connect: () => Promise<void>;
  disconnect: () => void;
  switchAccount: (address: string) => void;
}

const WalletContext = createContext<WalletState>({
  account: null,
  accounts: [],
  api: null,
  contract: null,
  connecting: false,
  error: "",
  connect: async () => {},
  disconnect: () => {},
  switchAccount: () => {},
});

export function WalletProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<InjectedAccountWithMeta | null>(null);
  const [accounts, setAccounts] = useState<InjectedAccountWithMeta[]>([]);
  const [api, setApi] = useState<ApiPromise | null>(null);
  const [contract, setContract] = useState<ContractPromise | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState("");

  const connect = useCallback(async () => {
    setConnecting(true);
    setError("");
    try {
      const accs = await connectWallet();
      setAccounts(accs);
      if (accs.length > 0) setAccount(accs[0]);
      const a = await getApi();
      setApi(a);
      setContract(getContract(a, ABI));
    } catch (e) {
      setError(String(e));
    } finally {
      setConnecting(false);
    }
  }, []);

  const disconnect = useCallback(() => {
    setAccount(null);
    setAccounts([]);
    setContract(null);
    setError("");
  }, []);

  const switchAccount = useCallback(
    (address: string) => {
      const found = accounts.find((a) => a.address === address);
      if (found) setAccount(found);
    },
    [accounts]
  );

  // Auto-connect on first mount
  useEffect(() => {
    connect();
  }, [connect]);

  return (
    <WalletContext.Provider
      value={{ account, accounts, api, contract, connecting, error, connect, disconnect, switchAccount }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  return useContext(WalletContext);
}
