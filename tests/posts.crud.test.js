import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { authHeader, buildTestApp, samplePost, } from "./helpers.js";
describe("posts CRUD API", () => {
    const { agent } = buildTestApp();
    it("GET /health returns ok", async () => {
        const res = await agent.get("/health");
        assert.equal(res.status, 200);
        assert.equal(res.body.status, "ok");
        assert.ok(typeof res.body.uptime === "number");
    });
    describe("authentication on writes", () => {
        it("POST /posts without token returns 401", async () => {
            const res = await agent
                .post("/posts")
                .send({ authorHandle: "@x", title: "t", content: "c" });
            assert.equal(res.status, 401);
            assert.equal(res.body.error, "Unauthorized");
        });
        it("POST /posts with invalid token returns 403", async () => {
            const res = await agent
                .post("/posts")
                .set(authHeader("wrong-token"))
                .send({ authorHandle: "@x", title: "t", content: "c" });
            assert.equal(res.status, 403);
            assert.equal(res.body.error, "Forbidden");
        });
        it("DELETE /posts/:id without token returns 401", async () => {
            const res = await agent.delete("/posts/some-id");
            assert.equal(res.status, 401);
        });
    });
    describe("create and read", () => {
        const isolated = buildTestApp();
        it("POST /posts creates a post with full payload", async () => {
            const res = await isolated.agent
                .post("/posts")
                .set(authHeader())
                .send(samplePost);
            assert.equal(res.status, 201);
            assert.equal(res.body.data.postId, samplePost.postId);
            assert.equal(res.body.data.tipsTotal, "0");
            assert.equal(res.body.data.tipAddress, samplePost.tipAddress);
        });
        it("GET /posts lists posts publicly", async () => {
            const res = await isolated.agent.get("/posts");
            assert.equal(res.status, 200);
            assert.ok(res.body.count >= 1);
            assert.ok(Array.isArray(res.body.data));
        });
        it("GET /posts/:postId returns one post publicly", async () => {
            const res = await isolated.agent.get(`/posts/${samplePost.postId}`);
            assert.equal(res.status, 200);
            assert.equal(res.body.data.title, samplePost.title);
        });
        it("GET /posts/:postId returns 404 for missing post", async () => {
            const res = await isolated.agent.get("/posts/does-not-exist");
            assert.equal(res.status, 404);
        });
    });
    describe("update and delete", () => {
        let isolated = buildTestApp();
        const postId = "post_update_flow";
        beforeEach(async () => {
            isolated = buildTestApp();
            await isolated.agent
                .post("/posts")
                .set(authHeader())
                .send({
                postId,
                authorHandle: "@writer",
                title: "Original",
                content: "Body",
                tipAddress: samplePost.tipAddress,
            });
        });
        it("PATCH /posts/:postId partially updates", async () => {
            const res = await isolated.agent
                .patch(`/posts/${postId}`)
                .set(authHeader())
                .send({ likes: 99 });
            assert.equal(res.status, 200);
            assert.equal(res.body.data.likes, 99);
            assert.equal(res.body.data.title, "Original");
        });
        it("PUT /posts/:postId replaces editable fields", async () => {
            const res = await isolated.agent
                .put(`/posts/${postId}`)
                .set(authHeader())
                .send({
                authorHandle: "@writer",
                title: "Replaced",
                content: "New body",
                likes: 1,
                dislikes: 0,
                featuredImage: null,
                location: "Austin, TX",
                tipAddress: samplePost.tipAddress,
            });
            assert.equal(res.status, 200);
            assert.equal(res.body.data.title, "Replaced");
            assert.equal(res.body.data.location, "Austin, TX");
            assert.equal(res.body.data.tipsTotal, "0");
        });
        it("DELETE /posts/:postId removes the post", async () => {
            const del = await isolated.agent
                .delete(`/posts/${postId}`)
                .set(authHeader());
            assert.equal(del.status, 204);
            const get = await isolated.agent.get(`/posts/${postId}`);
            assert.equal(get.status, 404);
        });
    });
    describe("validation", () => {
        it("POST /posts with invalid body returns 400", async () => {
            const res = await agent
                .post("/posts")
                .set(authHeader())
                .send({ title: "" });
            assert.equal(res.status, 400);
            assert.equal(res.body.error, "ValidationError");
            assert.ok(Array.isArray(res.body.details));
        });
        it("POST /posts with duplicate postId returns 409", async () => {
            const local = buildTestApp();
            const body = {
                postId: "post_dup",
                authorHandle: "@a",
                title: "One",
                content: "Content",
            };
            const first = await local.agent
                .post("/posts")
                .set(authHeader())
                .send(body);
            assert.equal(first.status, 201);
            const second = await local.agent
                .post("/posts")
                .set(authHeader())
                .send(body);
            assert.equal(second.status, 409);
            assert.equal(second.body.error, "Conflict");
        });
    });
});
//# sourceMappingURL=posts.crud.test.js.map