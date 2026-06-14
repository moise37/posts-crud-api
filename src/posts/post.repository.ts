import { randomUUID } from "node:crypto";
import type {
  Post,
  CreatePostInput,
  ReplacePostInput,
  PatchPostInput,
  TipRecord,
} from "./post.schema.js";

/**
 * Storage abstraction for posts. The default implementation is in-memory so the
 * service runs anywhere with zero external dependencies. To add real
 * persistence, implement this interface against Postgres/Mongo/etc. and swap it
 * in `post.routes.ts` — no route changes required.
 */
export interface PostRepository {
  list(): Promise<Post[]>;
  get(postId: string): Promise<Post | undefined>;
  create(input: CreatePostInput): Promise<Post>;
  replace(postId: string, input: ReplacePostInput): Promise<Post | undefined>;
  patch(postId: string, input: PatchPostInput): Promise<Post | undefined>;
  delete(postId: string): Promise<boolean>;
  /**
   * Record a verified USDC tip toward a post. Idempotent per `(chainId, txHash)`
   * so replaying the same transaction never double-counts. Returns the updated
   * post and whether this tip had already been recorded.
   */
  recordTip(
    postId: string,
    tip: TipRecord
  ): Promise<{ post: Post; alreadyRecorded: boolean } | undefined>;
  listTips(postId: string): Promise<TipRecord[] | undefined>;
}

export class InMemoryPostRepository implements PostRepository {
  private readonly store = new Map<string, Post>();
  // postId -> (chainId:txHash -> TipRecord), preserving insertion order.
  private readonly tips = new Map<string, Map<string, TipRecord>>();

  async list(): Promise<Post[]> {
    return Array.from(this.store.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }

  async get(postId: string): Promise<Post | undefined> {
    return this.store.get(postId);
  }

  async create(input: CreatePostInput): Promise<Post> {
    const postId = input.postId ?? `post_${randomUUID()}`;
    if (this.store.has(postId)) {
      throw new PostConflictError(postId);
    }
    const post: Post = {
      postId,
      authorHandle: input.authorHandle,
      title: input.title,
      content: input.content,
      createdAt: input.createdAt ?? new Date().toISOString(),
      likes: input.likes ?? 0,
      dislikes: input.dislikes ?? 0,
      featuredImage: input.featuredImage ?? null,
      location: input.location ?? null,
      tipAddress: input.tipAddress ?? null,
      tipsTotal: "0",
    };
    this.store.set(postId, post);
    return post;
  }

  async replace(postId: string, input: ReplacePostInput): Promise<Post | undefined> {
    const existing = this.store.get(postId);
    if (!existing) return undefined;
    const updated: Post = {
      ...existing,
      ...input,
      // Identity, creation time, and accrued tips are immutable on replace.
      postId: existing.postId,
      createdAt: existing.createdAt,
      tipsTotal: existing.tipsTotal,
    };
    this.store.set(postId, updated);
    return updated;
  }

  async patch(postId: string, input: PatchPostInput): Promise<Post | undefined> {
    const existing = this.store.get(postId);
    if (!existing) return undefined;
    const updated: Post = { ...existing, ...input };
    this.store.set(postId, updated);
    return updated;
  }

  async delete(postId: string): Promise<boolean> {
    this.tips.delete(postId);
    return this.store.delete(postId);
  }

  async recordTip(
    postId: string,
    tip: TipRecord
  ): Promise<{ post: Post; alreadyRecorded: boolean } | undefined> {
    const post = this.store.get(postId);
    if (!post) return undefined;

    let postTips = this.tips.get(postId);
    if (!postTips) {
      postTips = new Map<string, TipRecord>();
      this.tips.set(postId, postTips);
    }

    const key = `${tip.chainId}:${tip.txHash.toLowerCase()}`;
    if (postTips.has(key)) {
      return { post, alreadyRecorded: true };
    }

    postTips.set(key, tip);

    // Sum in raw 6-decimal base units to avoid floating-point drift.
    const totalRaw = Array.from(postTips.values()).reduce(
      (sum, t) => sum + BigInt(t.amountRaw),
      0n
    );
    const updated: Post = { ...post, tipsTotal: formatUsdc6(totalRaw) };
    this.store.set(postId, updated);
    return { post: updated, alreadyRecorded: false };
  }

  async listTips(postId: string): Promise<TipRecord[] | undefined> {
    if (!this.store.has(postId)) return undefined;
    return Array.from(this.tips.get(postId)?.values() ?? []);
  }
}

/** Format a raw USDC amount (6 decimals) as a human-readable decimal string. */
function formatUsdc6(raw: bigint): string {
  const whole = raw / 1_000_000n;
  const frac = (raw % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return frac.length > 0 ? `${whole}.${frac}` : whole.toString();
}

export class PostConflictError extends Error {
  constructor(postId: string) {
    super(`A post with id "${postId}" already exists`);
    this.name = "PostConflictError";
  }
}
