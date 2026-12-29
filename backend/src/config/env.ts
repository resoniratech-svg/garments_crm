import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(5000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  CORS_ORIGIN: z.string().default("http://localhost:5173,http://localhost:3000"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  PLATFORM_JWT_ACCESS_SECRET: z.string().min(32, "PLATFORM_JWT_ACCESS_SECRET must be at least 32 chars"),
  PLATFORM_JWT_REFRESH_SECRET: z.string().min(32, "PLATFORM_JWT_REFRESH_SECRET must be at least 32 chars"),
  TENANT_JWT_ACCESS_SECRET: z.string().min(32, "TENANT_JWT_ACCESS_SECRET must be at least 32 chars"),
  TENANT_JWT_REFRESH_SECRET: z.string().min(32, "TENANT_JWT_REFRESH_SECRET must be at least 32 chars"),
  ACCESS_TOKEN_TTL: z.string().default("15m"),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
});

export type AppEnv = z.infer<typeof envSchema>;

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join("; ");
  throw new Error(`Invalid environment configuration: ${details}`);
}

export const env: AppEnv = parsed.data;
