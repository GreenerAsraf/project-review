import { Router } from "express";
import {
  getMentorSubmissions,
  updateSubmissionStatus,
  getSubmissionReviews,
  updateOwnReview,
} from "../controllers/mentor.controller";
import { authenticateJWT, requireRole } from "../middlewares/auth";
import { validateRequest } from "../middlewares/validate";
import { updateSubmissionStatusSchema, updateReviewSchema } from "../schemas";

const router = Router();

// Strict Mentor route protection: Requires valid JWT and verified MENTOR role
router.use(authenticateJWT);
router.use(requireRole(["MENTOR"]));

// GET /api/mentor/submissions - List with pagination, filters, stats
router.get("/submissions", getMentorSubmissions);

// PATCH /api/mentor/submissions/:id/status - Approve or reject a submission
router.patch(
  "/submissions/:id/status",
  validateRequest(updateSubmissionStatusSchema),
  updateSubmissionStatus
);

// GET /api/mentor/submissions/:id/reviews - View all mentor reviews on a submission
router.get("/submissions/:id/reviews", getSubmissionReviews);

// PATCH /api/mentor/reviews/:reviewId - Edit own review
router.patch(
  "/reviews/:reviewId",
  validateRequest(updateReviewSchema),
  updateOwnReview
);

export default router;
