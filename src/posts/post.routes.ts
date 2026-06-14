import { Router } from "express";
import { requireToken } from "../middleware/auth.js";
import {
  createPostSchema,
  patchPostSchema,
  replacePostSchema,
  verifyTipSchema,
  type TipRecord,
} from "./post.schema.js";
import { InMemoryPostRepository, type PostRepository } from "./post.repository.js";
import {
  verifyUsdcTip,
  TipVerificationError,
  SUPPORTED_CHAIN_IDS,
  type VerifiedTip,
} from "../payments/usdc.js";

export interface PostRouterDeps {
  repository?: PostRepository;
  verifyUsdcTip?: (params: {
    chainId: number;
    txHash: string;
    recipient: string;
    rpcUrl?: string;
  }) => Promise<VerifiedTip>;
}

// Swap this for a database-backed implementation of PostRepository to add
// durable persistence; nothing else in this file needs to change.
const defaultRepository = new InMemoryPostRepository();

export function createPostRouter(deps: PostRouterDeps = {}): Router {
  const repository = deps.repository ?? defaultRepository;
  const verifyTip = deps.verifyUsdcTip ?? verifyUsdcTip;
  const router = Router();

  // ---- Public reads (no auth) ------------------------------------------------

  router.get("/", async (_req, res, next) => {
  try {
    const posts = await repository.list();
    res.json({ data: posts, count: posts.length });
  } catch (err) {
    next(err);
  }
  });

  router.get("/:postId", async (req, res, next) => {
  try {
    const postId = String(req.params.postId);
    const post = await repository.get(postId);
    if (!post) {
      res.status(404).json({ error: "Not Found", message: "Post not found" });
      return;
    }
    res.json({ data: post });
  } catch (err) {
    next(err);
  }
  });

  // ---- USDC tips (Circle) ----------------------------------------------------

  // List the verified USDC tips a post has received.
  router.get("/:postId/tips", async (req, res, next) => {
  try {
    const postId = String(req.params.postId);
    const post = await repository.get(postId);
    if (!post) {
      res.status(404).json({ error: "Not Found", message: "Post not found" });
      return;
    }
    const tips = (await repository.listTips(postId)) ?? [];
    res.json({ data: tips, count: tips.length, tipsTotal: post.tipsTotal });
  } catch (err) {
    next(err);
  }
  });

  // Verify an on-chain USDC payment to a post's author and credit it as a tip.
  // Public: the reader who paid submits the transaction hash. Verification is
  // read-only and idempotent per (chainId, txHash), so replays never double-count.
  router.post("/:postId/tips/verify", async (req, res, next) => {
  try {
    const postId = String(req.params.postId);
    const post = await repository.get(postId);
    if (!post) {
      res.status(404).json({ error: "Not Found", message: "Post not found" });
      return;
    }
    if (!post.tipAddress) {
      res.status(409).json({
        error: "Conflict",
        message: "This post's author has not set a USDC tip address",
      });
      return;
    }

    const { chainId, txHash, rpcUrl } = verifyTipSchema.parse(req.body);

    const verified = await verifyTip({
      chainId,
      txHash,
      recipient: post.tipAddress,
      rpcUrl,
    });

    const record: TipRecord = {
      txHash: verified.txHash,
      chainId: verified.chainId,
      from: verified.from,
      amount: verified.amount,
      amountRaw: verified.amountRaw,
      blockNumber: verified.blockNumber,
      explorerUrl: verified.explorerUrl,
      recordedAt: new Date().toISOString(),
    };

    const result = await repository.recordTip(postId, record);
    if (!result) {
      res.status(404).json({ error: "Not Found", message: "Post not found" });
      return;
    }

    res.status(result.alreadyRecorded ? 200 : 201).json({
      data: {
        tip: record,
        alreadyRecorded: result.alreadyRecorded,
        post: { postId: result.post.postId, tipsTotal: result.post.tipsTotal },
      },
    });
  } catch (err) {
    if (err instanceof TipVerificationError) {
      const status = err.code === "UNSUPPORTED_CHAIN" ? 400 : 422;
      res.status(status).json({
        error: "Unprocessable Tip",
        code: err.code,
        message: err.message,
        ...(err.code === "UNSUPPORTED_CHAIN"
          ? { supportedChainIds: SUPPORTED_CHAIN_IDS }
          : {}),
      });
      return;
    }
    next(err);
  }
  });

  // ---- Authenticated writes (Bearer token required) --------------------------

  router.post("/", requireToken, async (req, res, next) => {
  try {
    const input = createPostSchema.parse(req.body);
    const post = await repository.create(input);
    res.status(201).json({ data: post });
  } catch (err) {
    next(err);
  }
  });

  router.put("/:postId", requireToken, async (req, res, next) => {
  try {
    const input = replacePostSchema.parse(req.body);
    const post = await repository.replace(String(req.params.postId), input);
    if (!post) {
      res.status(404).json({ error: "Not Found", message: "Post not found" });
      return;
    }
    res.json({ data: post });
  } catch (err) {
    next(err);
  }
  });

  router.patch("/:postId", requireToken, async (req, res, next) => {
  try {
    const input = patchPostSchema.parse(req.body);
    const post = await repository.patch(String(req.params.postId), input);
    if (!post) {
      res.status(404).json({ error: "Not Found", message: "Post not found" });
      return;
    }
    res.json({ data: post });
  } catch (err) {
    next(err);
  }
  });

  router.delete("/:postId", requireToken, async (req, res, next) => {
  try {
    const deleted = await repository.delete(String(req.params.postId));
    if (!deleted) {
      res.status(404).json({ error: "Not Found", message: "Post not found" });
      return;
    }
    res.status(204).send();
  } catch (err) {
    next(err);
  }
  });

  return router;
}

export const postRouter = createPostRouter();
