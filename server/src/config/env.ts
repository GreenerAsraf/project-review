import crypto from "crypto";
import { z } from "zod";

export type NodeEnv = "development" | "test" | "production";

export interface AppConfig {
  port: number;
  nodeEnv: NodeEnv;
  clientUrl: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  databaseUrl: string;
}

const KNOWN_WEAK_SECRETS = new Set([
  "default_dev_secret_key_change_in_production",
  "your_jwt_signing_secret_here_at_least_32_chars",
  "secret",
  "changeme",
  "jwt_secret",
  "supersecret",
  "password",
  "123456",
]);

const MIN_PRODUCTION_SECRET_LENGTH = 32;
const MIN_SECRET_UNIQUE_CHARS = 8;

const SECRET_GENERATION_HINT =
  'Generate a strong secret with: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"';

function isStrongSecret(secret: string): { valid: boolean; reason?: string } {
  const trimmed = secret.trim();
  if (trimmed.length < MIN_PRODUCTION_SECRET_LENGTH) {
    return {
      valid: false,
      reason: `JWT_SECRET must be at least ${MIN_PRODUCTION_SECRET_LENGTH} characters in production.`,
    };
  }

  if (KNOWN_WEAK_SECRETS.has(trimmed.toLowerCase())) {
    return {
      valid: false,
      reason: "JWT_SECRET cannot use a known placeholder or default fallback value.",
    };
  }

  const uniqueChars = new Set(trimmed).size;
  if (uniqueChars < MIN_SECRET_UNIQUE_CHARS) {
    return {
      valid: false,
      reason: "JWT_SECRET lacks sufficient character diversity (entropy).",
    };
  }

  return { valid: true };
}

const baseEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z
    .string()
    .trim()
    .optional()
    .transform((val, ctx) => {
      if (!val) return 5000;
      const parsed = Number(val);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "PORT must be an integer between 1 and 65535.",
        });
        return z.NEVER;
      }
      return parsed;
    }),
  CLIENT_URL: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => !val || /^https?:\/\/.+/i.test(val),
      "CLIENT_URL must be a valid http:// or https:// URL."
    ),
  JWT_SECRET: z.string().optional(),
  JWT_EXPIRES_IN: z.string().trim().min(1).default("1d"),
  DATABASE_URL: z.string().trim().optional(),
});

// Per-process ephemeral secret for local dev/test when JWT_SECRET is omitted.
// Never reused across processes and never allowed in production.
let ephemeralDevSecret: string | null = null;

function getEphemeralDevSecret(): string {
  if (!ephemeralDevSecret) {
    ephemeralDevSecret = crypto.randomBytes(48).toString("hex");
  }
  return ephemeralDevSecret;
}

/**
 * Validates environment variables and returns typed application configuration.
 * Fails fast on missing or insecure production settings without logging secret values.
 */
export function validateEnv(rawEnv: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = baseEnvSchema.safeParse(rawEnv);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `- ${issue.path.join(".") || "ENV"}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${details}`);
  }

  const env = parsed.data;
  const errors: string[] = [];

  let resolvedJwtSecret = env.JWT_SECRET?.trim() || "";

  if (env.NODE_ENV === "production") {
    if (!resolvedJwtSecret) {
      errors.push(`JWT_SECRET is required in production. ${SECRET_GENERATION_HINT}`);
    } else {
      const check = isStrongSecret(resolvedJwtSecret);
      if (!check.valid) {
        errors.push(`${check.reason} ${SECRET_GENERATION_HINT}`);
      }
    }

    if (!env.DATABASE_URL || !/^postgres(ql)?:\/\/.+/i.test(env.DATABASE_URL)) {
      errors.push(
        "DATABASE_URL is required in production and must be a valid PostgreSQL connection string (postgresql://...)."
      );
    }

    if (!env.CLIENT_URL) {
      errors.push("CLIENT_URL is required in production for strict CORS configuration.");
    }
  } else {
    if (!resolvedJwtSecret) {
      resolvedJwtSecret = getEphemeralDevSecret();
      if (env.NODE_ENV === "development") {
        console.warn(
          `[ConfigWarning] JWT_SECRET is not set. Using an ephemeral process-only secret for development. ${SECRET_GENERATION_HINT}`
        );
      }
    } else if (KNOWN_WEAK_SECRETS.has(resolvedJwtSecret.toLowerCase())) {
      errors.push(
        `JWT_SECRET uses an insecure placeholder value. Set a unique secret or omit it in local dev. ${SECRET_GENERATION_HINT}`
      );
    }
  }

  if (errors.length > 0) {
    throw new Error(
      `Environment validation failed for NODE_ENV=${env.NODE_ENV}:\n${errors
        .map((e) => `- ${e}`)
        .join("\n")}`
    );
  }

  return {
    port: env.PORT,
    nodeEnv: env.NODE_ENV,
    clientUrl: env.CLIENT_URL || "http://localhost:3000",
    jwtSecret: resolvedJwtSecret,
    jwtExpiresIn: env.JWT_EXPIRES_IN,
    databaseUrl: env.DATABASE_URL || "",
  };
}
