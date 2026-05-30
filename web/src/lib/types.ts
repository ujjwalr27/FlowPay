export interface Stream {
  id: number;
  payer: string;
  recipient: string;
  deposit: bigint;
  withdrawn: bigint;
  startBlock: number;
  endBlock: number;
  cancelled: boolean;
  cancelledAt: number;
}

export interface ContractConfig {
  address: string;
  rpcUrl: string;
}
