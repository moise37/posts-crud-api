# posts-crud-api

A small, portable CRUD API for blog posts. **Reads are public; writes require a Bearer token.** It ships as a single Docker image so the *same artifact* deploys to **GCP Cloud Run**, **AWS App Runner**, and **Render**.

## Resource shape

```json
{
  "postId": "post_98765xyz",
  "authorHandle": "@tech_writer_01",
  "title": "The Future of Generalized Data Structures",
  "content": "In this post, we will explore...",
  "createdAt": "2026-06-14T14:22:33.000Z",
  "likes": 42,
  "dislikes": 1,
  "featuredImage": "https://example.com/images/blog-thumbnail-1.jpg",
  "location": "San Francisco, CA",
  "tipAddress": "0xAuthorWalletAddress...",
  "tipsTotal": "3.50"
}
```

On create, `postId` and `createdAt` are generated if you omit them; `likes`/`dislikes` default to `0`; `featuredImage`/`location`/`tipAddress` may be `null`. `tipsTotal` is server-maintained from verified USDC tips and defaults to `"0"`.

## Endpoints

| Method | Path             | Auth         | Description            |
| ------ | ---------------- | ------------ | ---------------------- |
| GET    | `/health`        | none         | Liveness/readiness     |
| GET    | `/posts`         | **public**   | List posts             |
| GET    | `/posts/:postId` | **public**   | Get one post           |
| POST   | `/posts`         | Bearer token | Create a post          |
| PUT    | `/posts/:postId` | Bearer token | Replace a post         |
| PATCH  | `/posts/:postId` | Bearer token | Partially update       |
| DELETE | `/posts/:postId` | Bearer token | Delete a post          |
| GET    | `/posts/:postId/tips`        | **public** | List verified USDC tips |
| POST   | `/posts/:postId/tips/verify` | **public** | Verify & credit a USDC tip |

### Authentication

Write requests must include:

```
Authorization: Bearer <API_TOKEN>
```

`API_TOKEN` is a single shared secret read from the environment and compared in constant time. Missing token → `401`; wrong token → `403`. This is the simplest model that works identically on every platform. If you later add real users, swap `requireToken` for JWT verification — the routes don't change.

## Run locally

```bash
cp .env.example .env        # then edit API_TOKEN
npm install
npm run dev                 # hot-reload on http://localhost:8080
```

Example calls:

```bash
# public read
curl localhost:8080/posts

# authenticated create
curl -X POST localhost:8080/posts \
  -H "authorization: Bearer $API_TOKEN" \
  -H "content-type: application/json" \
  -d '{"authorHandle":"@me","title":"Hello","content":"World"}'
```

## Run with Docker

```bash
docker build -t posts-crud-api .
docker run -p 8080:8080 -e API_TOKEN=your-secret posts-crud-api
```

## Deploy

The same `Dockerfile` powers all three targets. Generate a strong token first:

```bash
openssl rand -hex 32
```

### Render

`render.yaml` is a Blueprint. Push the repo to GitHub, then in Render: **New → Blueprint**, pick the repo, and set the `API_TOKEN` secret when prompted. Render builds the Dockerfile, injects `PORT`, and health-checks `/health`.

### GCP Cloud Run

One-liner from source (Cloud Build builds the container for you):

```bash
gcloud run deploy posts-crud-api \
  --source . \
  --region us-central1 \
  --allow-unauthenticated \
  --port 8080 \
  --set-env-vars NODE_ENV=production \
  --set-env-vars API_TOKEN=your-secret   # or use --set-secrets with Secret Manager
```

A full build→push→deploy pipeline is in `deploy/cloudbuild.yaml`.

### AWS App Runner (image-based)

```bash
AWS_REGION=us-east-1
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
REPO=posts-crud-api

# 1. Build & push to ECR
aws ecr create-repository --repository-name $REPO 2>/dev/null || true
aws ecr get-login-password --region $AWS_REGION \
  | docker login --username AWS --password-stdin $ACCOUNT.dkr.ecr.$AWS_REGION.amazonaws.com
docker build -t $REPO .
docker tag $REPO:latest $ACCOUNT.dkr.ecr.$AWS_REGION.amazonaws.com/$REPO:latest
docker push $ACCOUNT.dkr.ecr.$AWS_REGION.amazonaws.com/$REPO:latest

# 2. Create the App Runner service from the image (port 8080, health path /health).
#    Set API_TOKEN as a runtime environment variable in the console or via the API.
```

`deploy/apprunner.yaml` documents the runtime contract for source-based builds. ECS Fargate or Elastic Beanstalk work too — they all consume the same image.

> Tip: This plugin's AWS tooling (`/deploy`) can generate Infrastructure-as-Code and cost estimates for the AWS path once the `awsiac`/`awspricing` MCP servers are healthy.

## USDC tips (Circle)

Authors can attach a USDC wallet to a post (`tipAddress`), and readers can tip
them in USDC on any supported EVM chain. Built with the Circle `use-usdc` skill,
the API **verifies the payment on-chain** rather than trusting the client.

How it works:

1. Author sets a `tipAddress` on a post (on create or via `PATCH`).
2. A reader sends USDC to that address from their own wallet (any standard
   ERC-20 transfer — the API never holds keys or moves funds).
3. The reader POSTs the resulting transaction hash to `/posts/:postId/tips/verify`.
4. The server fetches the confirmed receipt, decodes Transfer events emitted by
   the **canonical Circle-issued USDC contract** for that chain, confirms a
   transfer to the author's `tipAddress`, and credits `tipsTotal`.

Verification is **read-only** (no private key or Circle API key required) and
**idempotent** per `(chainId, txHash)`, so replaying the same transaction never
double-counts. USDC is treated as 6-decimals everywhere, per the skill.

```bash
# Attach a tip wallet to a post (author action)
curl -X PATCH localhost:8080/posts/$POST_ID \
  -H "authorization: Bearer $API_TOKEN" \
  -H "content-type: application/json" \
  -d '{"tipAddress":"0xAuthorWalletAddress..."}'

# After paying in USDC, a reader submits the tx hash to be credited
curl -X POST localhost:8080/posts/$POST_ID/tips/verify \
  -H "content-type: application/json" \
  -d '{"chainId":84532,"txHash":"0x<usdc_transfer_tx_hash>"}'

# Read the tips a post has received
curl localhost:8080/posts/$POST_ID/tips
```

Supported chains (canonical native USDC):
**testnets** — Base Sepolia (`84532`), Ethereum Sepolia (`11155111`),
Arbitrum Sepolia (`421614`);
**mainnets** — Base (`8453`), Ethereum (`1`), Arbitrum (`42161`), Polygon (`137`).
Pass an optional `rpcUrl` in the body to use a custom RPC endpoint; otherwise a
public default is used. Get testnet USDC at <https://faucet.circle.com>.

## Persistence

Storage defaults to **in-memory** (`InMemoryPostRepository`) so the service runs anywhere with zero dependencies — note that data resets on restart and is **not shared** across multiple instances. For production, implement the `PostRepository` interface (`src/posts/post.repository.ts`) against Postgres/Mongo/etc. and swap the single line in `src/posts/post.routes.ts`. No route changes required.

## Project layout

```
src/
  index.ts                 # bootstrap + graceful shutdown
  app.ts                   # express wiring (helmet, cors, json, routes)
  config.ts                # env config (PORT, API_TOKEN)
  middleware/
    auth.ts                # Bearer-token guard for writes
    errorHandler.ts        # zod/validation/404/500 handling
  posts/
    post.schema.ts         # zod schemas + types
    post.repository.ts     # storage interface + in-memory impl
    post.routes.ts         # CRUD routes + USDC tip routes
  payments/
    usdc.ts                # read-only on-chain USDC tip verification (Circle)
Dockerfile                 # multi-stage, non-root runtime
render.yaml                # Render Blueprint
deploy/cloudbuild.yaml     # GCP Cloud Run pipeline
deploy/apprunner.yaml      # AWS App Runner runtime contract
```
