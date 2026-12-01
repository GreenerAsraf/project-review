import { validateEnv } from "../src/config/env";

describe("Task 1: Centralized Environment & JWT Secret Validation", () => {
  const validProdSecret = "c9f8e1a2b4d67890f123456789abcdef0123456789abcdef0123456789abcdef";

  it("passes with strong production secrets and required variables", () => {
    const cfg = validateEnv({
      NODE_ENV: "production",
      PORT: "10000",
      CLIENT_URL: "https://projectpilot.vercel.app",
      DATABASE_URL: "postgresql://user:pass@ep-db.neon.tech:5432/app?sslmode=require",
      JWT_SECRET: validProdSecret,
      JWT_EXPIRES_IN: "1d",
    });

    expect(cfg.nodeEnv).toBe("production");
    expect(cfg.port).toBe(10000);
    expect(cfg.jwtSecret).toBe(validProdSecret);
    expect(cfg.clientUrl).toBe("https://projectpilot.vercel.app");
  });

  it("fails fast in production when JWT_SECRET is missing", () => {
    expect(() =>
      validateEnv({
        NODE_ENV: "production",
        CLIENT_URL: "https://projectpilot.vercel.app",
        DATABASE_URL: "postgresql://user:pass@localhost:5432/app",
      })
    ).toThrow(/JWT_SECRET is required in production/);
  });

  it("fails fast in production when JWT_SECRET is shorter than 32 characters", () => {
    expect(() =>
      validateEnv({
        NODE_ENV: "production",
        CLIENT_URL: "https://projectpilot.vercel.app",
        DATABASE_URL: "postgresql://user:pass@localhost:5432/app",
        JWT_SECRET: "short-secret-123",
      })
    ).toThrow(/at least 32 characters/);
  });

  it("fails fast in production when JWT_SECRET uses the old insecure fallback string", () => {
    expect(() =>
      validateEnv({
        NODE_ENV: "production",
        CLIENT_URL: "https://projectpilot.vercel.app",
        DATABASE_URL: "postgresql://user:pass@localhost:5432/app",
        JWT_SECRET: "default_dev_secret_key_change_in_production",
      })
    ).toThrow(/placeholder or default fallback/);
  });

  it("fails fast in production when JWT_SECRET has low entropy (repeated characters)", () => {
    expect(() =>
      validateEnv({
        NODE_ENV: "production",
        CLIENT_URL: "https://projectpilot.vercel.app",
        DATABASE_URL: "postgresql://user:pass@localhost:5432/app",
        JWT_SECRET: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      })
    ).toThrow(/character diversity/);
  });

  it("does not leak secret values in error messages", () => {
    const leakedCandidate = "weak-secret-should-not-appear";
    let caughtMessage = "";
    try {
      validateEnv({
        NODE_ENV: "production",
        CLIENT_URL: "https://projectpilot.vercel.app",
        DATABASE_URL: "postgresql://user:pass@localhost:5432/app",
        JWT_SECRET: leakedCandidate,
      });
    } catch (err) {
      caughtMessage = err instanceof Error ? err.message : "";
    }

    expect(caughtMessage).not.toContain(leakedCandidate);
  });

  it("fails fast in production when DATABASE_URL or CLIENT_URL is missing", () => {
    expect(() =>
      validateEnv({
        NODE_ENV: "production",
        JWT_SECRET: validProdSecret,
      })
    ).toThrow(/DATABASE_URL is required in production/);
  });

  it("rejects invalid PORT values", () => {
    expect(() =>
      validateEnv({
        NODE_ENV: "test",
        PORT: "99999",
      })
    ).toThrow(/PORT must be an integer between 1 and 65535/);
  });

  it("generates an ephemeral random secret in test/dev when JWT_SECRET is omitted", () => {
    const cfg = validateEnv({
      NODE_ENV: "test",
    });

    expect(cfg.jwtSecret).toHaveLength(96); // 48 bytes hex
    expect(cfg.jwtSecret).not.toBe("default_dev_secret_key_change_in_production");
  });

  it("rejects known placeholder secrets even in development", () => {
    expect(() =>
      validateEnv({
        NODE_ENV: "development",
        JWT_SECRET: "default_dev_secret_key_change_in_production",
      })
    ).toThrow(/insecure placeholder value/);
  });
});
