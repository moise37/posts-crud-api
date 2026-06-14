import {
  createPublicClient,
  http,
  erc20Abi,
  formatUnits,
  getAddress,
  parseEventLogs,
  type Address,
  type Chain,
} from "viem";
import {
  base,
  baseSepolia,
  mainnet,
  sepolia,
  arbitrum,
  arbitrumSepolia,
  polygon,
} from "viem/chains";

/**
 * USDC tip verification.
 *
 * This module only performs READ operations: it looks up an on-chain
 * transaction by hash and confirms it contains a native (Circle-issued) USDC
 * transfer to the author's address. No private keys or secrets are required.
 *
 * USDC uses 6 decimals on every chain — see the Circle `use-usdc` skill.
 */

const USDC_DECIMALS = 6;

interface ChainInfo {
  chain: Chain;
  /** Canonical, native Circle-issued USDC address (never bridged USDC.e). */
  usdc: Address;
  testnet: boolean;
  explorerTx: (hash: string) => string;
}

// Canonical addresses: https://developers.circle.com/stablecoins/usdc-contract-addresses
const CHAINS: Record<number, ChainInfo> = {
  // --- Testnets (default-friendly) ---
  [baseSepolia.id]: {
    chain: baseSepolia,
    usdc: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
    testnet: true,
    explorerTx: (h) => `https://sepolia.basescan.org/tx/${h}`,
  },
  [sepolia.id]: {
    chain: sepolia,
    usdc: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
    testnet: true,
    explorerTx: (h) => `https://sepolia.etherscan.io/tx/${h}`,
  },
  [arbitrumSepolia.id]: {
    chain: arbitrumSepolia,
    usdc: "0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d",
    testnet: true,
    explorerTx: (h) => `https://sepolia.arbiscan.io/tx/${h}`,
  },
  // --- Mainnets ---
  [base.id]: {
    chain: base,
    usdc: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    testnet: false,
    explorerTx: (h) => `https://basescan.org/tx/${h}`,
  },
  [mainnet.id]: {
    chain: mainnet,
    usdc: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    testnet: false,
    explorerTx: (h) => `https://etherscan.io/tx/${h}`,
  },
  [arbitrum.id]: {
    chain: arbitrum,
    usdc: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
    testnet: false,
    explorerTx: (h) => `https://arbiscan.io/tx/${h}`,
  },
  [polygon.id]: {
    chain: polygon,
    usdc: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
    testnet: false,
    explorerTx: (h) => `https://polygonscan.com/tx/${h}`,
  },
};

export const SUPPORTED_CHAIN_IDS = Object.keys(CHAINS).map(Number);

export function isSupportedChain(chainId: number): boolean {
  return chainId in CHAINS;
}

const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
const TX_HASH_RE = /^0x[a-fA-F0-9]{64}$/;

export function isEvmAddress(value: string): boolean {
  return EVM_ADDRESS_RE.test(value);
}

export function isTxHash(value: string): boolean {
  return TX_HASH_RE.test(value);
}

export class TipVerificationError extends Error {
  constructor(
    message: string,
    readonly code:
      | "UNSUPPORTED_CHAIN"
      | "TX_NOT_FOUND"
      | "TX_FAILED"
      | "NO_MATCHING_TRANSFER"
  ) {
    super(message);
    this.name = "TipVerificationError";
  }
}

export interface VerifiedTip {
  chainId: number;
  txHash: string;
  from: Address;
  to: Address;
  /** Raw amount in USDC base units (6 decimals). */
  amountRaw: string;
  /** Human-readable USDC amount, e.g. "1.50". */
  amount: string;
  blockNumber: string;
  explorerUrl: string;
}

const clientCache = new Map<number, ReturnType<typeof createPublicClient>>();

function publicClientFor(chainId: number, rpcUrl?: string) {
  const info = CHAINS[chainId];
  if (!info) {
    throw new TipVerificationError(
      `Unsupported chain ${chainId}. Supported: ${SUPPORTED_CHAIN_IDS.join(", ")}`,
      "UNSUPPORTED_CHAIN"
    );
  }
  if (rpcUrl) {
    return createPublicClient({ chain: info.chain, transport: http(rpcUrl) });
  }
  let client = clientCache.get(chainId);
  if (!client) {
    client = createPublicClient({ chain: info.chain, transport: http() });
    clientCache.set(chainId, client);
  }
  return client;
}

/**
 * Verify that `txHash` on `chainId` contains a USDC Transfer to `recipient`.
 *
 * Read-only: fetches the confirmed receipt and decodes the canonical USDC
 * contract's Transfer events. Returns the matching transfer (amounts summed if
 * the tx contains several transfers to the same recipient).
 */
export async function verifyUsdcTip(params: {
  chainId: number;
  txHash: string;
  recipient: string;
  rpcUrl?: string;
}): Promise<VerifiedTip> {
  const { chainId, txHash, recipient, rpcUrl } = params;
  const info = CHAINS[chainId];
  if (!info) {
    throw new TipVerificationError(
      `Unsupported chain ${chainId}. Supported: ${SUPPORTED_CHAIN_IDS.join(", ")}`,
      "UNSUPPORTED_CHAIN"
    );
  }

  const client = publicClientFor(chainId, rpcUrl);
  const expectedRecipient = getAddress(recipient);

  let receipt;
  try {
    receipt = await client.getTransactionReceipt({ hash: txHash as `0x${string}` });
  } catch {
    throw new TipVerificationError(
      `Transaction ${txHash} not found or not yet confirmed on chain ${chainId}`,
      "TX_NOT_FOUND"
    );
  }

  if (receipt.status !== "success") {
    throw new TipVerificationError(
      `Transaction ${txHash} reverted on chain ${chainId}`,
      "TX_FAILED"
    );
  }

  // Only decode Transfer events emitted by the canonical USDC contract.
  const usdcLogs = receipt.logs.filter(
    (log) => getAddress(log.address) === getAddress(info.usdc)
  );
  const transferEvents = parseEventLogs({
    abi: erc20Abi,
    eventName: "Transfer",
    logs: usdcLogs,
  });

  const matching = transferEvents.filter(
    (e) => getAddress(e.args.to) === expectedRecipient
  );
  if (matching.length === 0) {
    throw new TipVerificationError(
      `No USDC transfer to ${expectedRecipient} found in transaction ${txHash}`,
      "NO_MATCHING_TRANSFER"
    );
  }

  const total = matching.reduce((sum, e) => sum + e.args.value, 0n);

  return {
    chainId,
    txHash,
    from: getAddress(matching[0].args.from),
    to: expectedRecipient,
    amountRaw: total.toString(),
    amount: formatUnits(total, USDC_DECIMALS),
    blockNumber: receipt.blockNumber.toString(),
    explorerUrl: info.explorerTx(txHash),
  };
}
