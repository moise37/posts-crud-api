process.env.API_TOKEN ??= "test-secret-token";
process.env.NODE_ENV = "test";
import supertest from "supertest";
import { createApp } from "../src/app.js";
import { createPostRouter, } from "../src/posts/post.routes.js";
import { InMemoryPostRepository } from "../src/posts/post.repository.js";
export const API_TOKEN = process.env.API_TOKEN;
export const samplePost = {
    postId: "post_test_001",
    authorHandle: "@tech_writer_01",
    title: "The Future of Generalized Data Structures",
    content: "In this post, we will explore flexible JSON formats...",
    createdAt: "2026-06-14T14:22:33.000Z",
    likes: 42,
    dislikes: 1,
    featuredImage: "https://example.com/images/blog-thumbnail-1.jpg",
    location: "San Francisco, CA",
    tipAddress: "0x742d35Cc6634C0532925a3b844Bc9e7595f0bEb0",
};
export function authHeader(token = API_TOKEN) {
    return { Authorization: `Bearer ${token}` };
}
export function buildTestApp(deps = {}) {
    const repository = deps.repository ?? new InMemoryPostRepository();
    const app = createApp({
        postRouter: createPostRouter({ ...deps, repository }),
    });
    return { app, repository, agent: supertest(app) };
}
//# sourceMappingURL=helpers.js.map