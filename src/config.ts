import "dotenv/config";

function required(name: string, value: string | undefined): string {
  if (!value || value.trim() === "") {
    throw new Error(
      `Missing required environment variable: ${name}. See .env.example.`
    );
  }
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 8080),
  nodeEnv: process.env.NODE_ENV ?? "development",
  // Token required to perform write operations (POST/PUT/PATCH/DELETE).
  // Reads are public and do not require this token.
  apiToken: required("API_TOKEN", process.env.API_TOKEN),
} as const;
