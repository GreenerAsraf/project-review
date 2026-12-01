import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { Request, Response } from "express";
import { AuthenticatedRequest } from "./auth";

/**
 * Keys authenticated endpoints by userId when authenticated, falling back to normalized IP.
 * Prevents shared-NAT / campus Wi-Fi users from exhausting another student's quota.
 */
export function userOrIpKeyGenerator(req: Request): string {
  const authReq = req as AuthenticatedRequest;
  if (authReq.user?.userId) {
    return `user:${authReq.user.userId}`;
  }
  return `ip:${ipKeyGenerator(req.ip || "127.0.0.1")}`;
}

function createEndpointLimiter(options: {
  windowMs: number;
  max: number;
  message: string;
  keyByUser?: boolean;
}) {
  return rateLimit({
    windowMs: options.windowMs,
    max: options.max,
    standardHeaders: true,
    legacyHeaders: true,
    keyGenerator: options.keyByUser ? userOrIpKeyGenerator : undefined,
    handler: (_req: Request, res: Response) => {
      const retryAfterSec = Math.ceil(options.windowMs / 1000);
      if (!res.getHeader("Retry-After")) {
        res.setHeader("Retry-After", String(retryAfterSec));
      }
      res.status(429).json({ message: options.message });
    },
  });
}

// Rate limiter for student project submission: max 5 requests per 15 minutes
export const submissionLimiter = createEndpointLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyByUser: true,
  message: "Too many submission attempts. Please try again after 15 minutes.",
});

// Rate limiter for authentication attempts (login/signup)
export const authLimiter = createEndpointLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: "Too many authentication attempts. Please try again later.",
});

// Strict rate limiters for email verification & password reset endpoints
export const createAuthRecoveryLimiter = (maxRequests = 10) =>
  createEndpointLimiter({
    windowMs: 15 * 60 * 1000,
    max: maxRequests,
    message:
      "Too many verification or password reset requests. Please try again after 15 minutes.",
  });

// Social interaction limiters (user-scoped to protect shared campus networks)
export const likeLimiter = createEndpointLimiter({
  windowMs: 60 * 1000, // 1 minute
  max: 30,
  keyByUser: true,
  message: "Too many like requests. Please slow down and try again shortly.",
});

export const commentLimiter = createEndpointLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyByUser: true,
  message: "Too many comments posted. Please wait a few minutes before commenting again.",
});

export const profileUpdateLimiter = createEndpointLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  keyByUser: true,
  message: "Too many profile update attempts. Please try again after 15 minutes.",
});

export const resubmitLimiter = createEndpointLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyByUser: true,
  message: "Too many resubmission attempts. Please try again after 15 minutes.",
});

export const githubRefreshLimiter = createEndpointLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  keyByUser: true,
  message: "Too many repository refresh requests. Please try again shortly.",
});
