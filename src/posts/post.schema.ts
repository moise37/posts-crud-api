import { z } from "zod";

const isoDateString = z
  .string()
  .datetime({ message: "createdAt must be an ISO 8601 date-time string" });

// EVM (0x-prefixed, 20-byte) address used to receive USDC tips for a post.
const evmAddress = z
  .string()
  .regex(/^0x[a-fA-F0-9]{40}$/, "tipAddress must be a 0x-prefixed EVM address");

// The canonical Post shape returned by the API.
export const postSchema = z.object({
  postId: z.string().min(1),
  authorHandle: z.string().min(1).max(100),
  title: z.string().min(1).max(300),
  content: z.string().min(1),
  createdAt: isoDateString,
  likes: z.number().int().nonnegative(),
  dislikes: z.number().int().nonnegative(),
  featuredImage: z.string().url().nullable(),
  location: z.string().max(200).nullable(),
  // Author's USDC tip wallet. When set, readers can tip the author in USDC and
  // the API verifies the on-chain payment (see /posts/:postId/tips).
  tipAddress: evmAddress.nullable(),
  // Running total of verified USDC tips, in human-readable USDC (6 decimals).
  tipsTotal: z.string(),
});

export type Post = z.infer<typeof postSchema>;

// Body accepted when creating a post. Server-managed fields are optional and
// generated/defaulted if the client omits them.
export const createPostSchema = z.object({
  postId: z.string().min(1).optional(),
  authorHandle: z.string().min(1).max(100),
  title: z.string().min(1).max(300),
  content: z.string().min(1),
  createdAt: isoDateString.optional(),
  likes: z.number().int().nonnegative().optional(),
  dislikes: z.number().int().nonnegative().optional(),
  featuredImage: z.string().url().nullable().optional(),
  location: z.string().max(200).nullable().optional(),
  tipAddress: evmAddress.nullable().optional(),
});

export type CreatePostInput = z.infer<typeof createPostSchema>;

// Full replacement (PUT). All client-editable fields required; identity and
// creation time are immutable and ignored if sent.
export const replacePostSchema = z.object({
  authorHandle: z.string().min(1).max(100),
  title: z.string().min(1).max(300),
  content: z.string().min(1),
  likes: z.number().int().nonnegative(),
  dislikes: z.number().int().nonnegative(),
  featuredImage: z.string().url().nullable(),
  location: z.string().max(200).nullable(),
  tipAddress: evmAddress.nullable(),
});

export type ReplacePostInput = z.infer<typeof replacePostSchema>;

// Partial update (PATCH). Every field optional, but at least one required.
export const patchPostSchema = z
  .object({
    authorHandle: z.string().min(1).max(100),
    title: z.string().min(1).max(300),
    content: z.string().min(1),
    likes: z.number().int().nonnegative(),
    dislikes: z.number().int().nonnegative(),
    featuredImage: z.string().url().nullable(),
    location: z.string().max(200).nullable(),
    tipAddress: evmAddress.nullable(),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });

export type PatchPostInput = z.infer<typeof patchPostSchema>;

// A reader's USDC tip toward a post, verified on-chain by transaction hash.
export const verifyTipSchema = z.object({
  chainId: z.number().int().positive(),
  txHash: z
    .string()
    .regex(/^0x[a-fA-F0-9]{64}$/, "txHash must be a 0x-prefixed 32-byte hash"),
  // Optional override RPC endpoint; falls back to viem's default for the chain.
  rpcUrl: z.string().url().optional(),
});

export type VerifyTipInput = z.infer<typeof verifyTipSchema>;

export interface TipRecord {
  txHash: string;
  chainId: number;
  from: string;
  amount: string;
  amountRaw: string;
  blockNumber: string;
  explorerUrl: string;
  recordedAt: string;
}
