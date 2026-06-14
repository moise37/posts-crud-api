import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { TipVerificationError } from "../src/payments/usdc.js";
import { authHeader, buildTestApp, samplePost } from "./helpers.js";
const TX_HASH = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
function mockVerifiedTip(recipient) {
    return {
        chainId: 84532,
        txHash: TX_HASH,
        from: "0x1111111111111111111111111111111111111111",
        to: recipient,
        amountRaw: "2500000",
        amount: "2.5",
        blockNumber: "12345",
        explorerUrl: `https://sepolia.basescan.org/tx/${TX_HASH}`,
    };
}
describe("USDC tips API", () => {
    const postId = "post_tips_test";
    let isolated = buildTestApp();
    let verifyCalls = 0;
    beforeEach(async () => {
        verifyCalls = 0;
        isolated = buildTestApp({
            verifyUsdcTip: async ({ recipient }) => {
                verifyCalls += 1;
                return mockVerifiedTip(recipient);
            },
        });
        await isolated.agent
            .post("/posts")
            .set(authHeader())
            .send({ ...samplePost, postId });
    });
    it("GET /posts/:postId/tips returns empty list initially", async () => {
        const res = await isolated.agent.get(`/posts/${postId}/tips`);
        assert.equal(res.status, 200);
        assert.deepEqual(res.body.data, []);
        assert.equal(res.body.count, 0);
        assert.equal(res.body.tipsTotal, "0");
    });
    it("POST /posts/:postId/tips/verify records a verified tip", async () => {
        const res = await isolated.agent
            .post(`/posts/${postId}/tips/verify`)
            .send({ chainId: 84532, txHash: TX_HASH });
        assert.equal(res.status, 201);
        assert.equal(res.body.data.alreadyRecorded, false);
        assert.equal(res.body.data.tip.amount, "2.5");
        assert.equal(res.body.data.post.tipsTotal, "2.5");
        assert.equal(verifyCalls, 1);
    });
    it("replaying the same tx is idempotent", async () => {
        const first = await isolated.agent
            .post(`/posts/${postId}/tips/verify`)
            .send({ chainId: 84532, txHash: TX_HASH });
        assert.equal(first.status, 201);
        const second = await isolated.agent
            .post(`/posts/${postId}/tips/verify`)
            .send({ chainId: 84532, txHash: TX_HASH });
        assert.equal(second.status, 200);
        assert.equal(second.body.data.alreadyRecorded, true);
        assert.equal(second.body.data.post.tipsTotal, "2.5");
        assert.equal(verifyCalls, 2);
        const list = await isolated.agent.get(`/posts/${postId}/tips`);
        assert.equal(list.body.count, 1);
    });
    it("returns 409 when post has no tipAddress", async () => {
        const noTip = buildTestApp({
            verifyUsdcTip: async ({ recipient }) => mockVerifiedTip(recipient),
        });
        const id = "post_no_tip";
        await noTip.agent
            .post("/posts")
            .set(authHeader())
            .send({
            postId: id,
            authorHandle: "@writer",
            title: "No tips",
            content: "Body",
        });
        const res = await noTip.agent
            .post(`/posts/${id}/tips/verify`)
            .send({ chainId: 84532, txHash: TX_HASH });
        assert.equal(res.status, 409);
    });
    it("returns 422 when verification fails", async () => {
        const failing = buildTestApp({
            verifyUsdcTip: async () => {
                throw new TipVerificationError("tx missing", "TX_NOT_FOUND");
            },
        });
        await failing.agent
            .post("/posts")
            .set(authHeader())
            .send({ ...samplePost, postId: "post_fail_verify" });
        const res = await failing.agent
            .post("/posts/post_fail_verify/tips/verify")
            .send({ chainId: 84532, txHash: TX_HASH });
        assert.equal(res.status, 422);
        assert.equal(res.body.code, "TX_NOT_FOUND");
    });
    it("returns 400 for unsupported chain from verifier", async () => {
        const failing = buildTestApp({
            verifyUsdcTip: async () => {
                throw new TipVerificationError("bad chain", "UNSUPPORTED_CHAIN");
            },
        });
        await failing.agent
            .post("/posts")
            .set(authHeader())
            .send({ ...samplePost, postId: "post_bad_chain" });
        const res = await failing.agent
            .post("/posts/post_bad_chain/tips/verify")
            .send({ chainId: 999999, txHash: TX_HASH });
        assert.equal(res.status, 400);
        assert.equal(res.body.code, "UNSUPPORTED_CHAIN");
        assert.ok(Array.isArray(res.body.supportedChainIds));
    });
    it("returns 400 for invalid txHash format", async () => {
        const res = await isolated.agent
            .post(`/posts/${postId}/tips/verify`)
            .send({ chainId: 84532, txHash: "0xshort" });
        assert.equal(res.status, 400);
        assert.equal(res.body.error, "ValidationError");
    });
});
//# sourceMappingURL=tips.test.js.map