import { Router } from "express";
import {
  createSubmission,
  getMySubmissions,
  getSubmissionById,
  updateSubmission,
  resubmitSubmission,
  deleteSubmission,
  toggleLikeSubmission,
  addComment,
  deleteComment,
  refreshSubmissionGitHub,
} from "../controllers/submission.controller";
import { authenticateJWT, requireRole } from "../middlewares/auth";
import { validateRequest } from "../middlewares/validate";
import {
  createSubmissionSchema,
  updateSubmissionSchema,
  resubmitSubmissionSchema,
  createCommentSchema,
} from "../schemas";
import {
  submissionLimiter,
  likeLimiter,
  commentLimiter,
  resubmitLimiter,
  githubRefreshLimiter,
} from "../middlewares/rateLimit";

const router = Router();

// All submission routes require a verified token
router.use(authenticateJWT);

// Endpoint for students to view their own submissions
router.get("/my", requireRole(["STUDENT"]), getMySubmissions);

// Social interaction: Like / Unlike project
router.post("/:id/like", likeLimiter, toggleLikeSubmission);

// Social interaction: Post comment
router.post(
  "/:id/comments",
  commentLimiter,
  validateRequest(createCommentSchema),
  addComment
);

// Delete comment by ID
router.delete("/comments/:commentId", deleteComment);

// Endpoint to view a specific submission by ID
router.get("/:id", getSubmissionById);

// Edit a PENDING or REJECTED submission (student owner only)
router.patch(
  "/:id",
  requireRole(["STUDENT"]),
  validateRequest(updateSubmissionSchema),
  updateSubmission
);

// Resubmit a REJECTED submission back to PENDING (student owner only)
router.post(
  "/:id/resubmit",
  resubmitLimiter,
  requireRole(["STUDENT"]),
  validateRequest(resubmitSubmissionSchema),
  resubmitSubmission
);

// Refresh cached GitHub repository metadata (owner or mentor)
router.post("/:id/github-refresh", githubRefreshLimiter, refreshSubmissionGitHub);

// Delete submission (student owner or mentor)
router.delete("/:id", deleteSubmission);

// Only authenticated STUDENT users can create submissions
// Protected by rate limiter, role guard, and Zod validator
router.post(
  "/",
  submissionLimiter,
  requireRole(["STUDENT"]),
  validateRequest(createSubmissionSchema),
  createSubmission
);

export default router;
