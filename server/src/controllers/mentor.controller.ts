import { Response } from "express";
import { prisma } from "../services/prisma";
import { AuthenticatedRequest } from "../middlewares/auth";
import { NotificationType, Prisma, SubmissionStatus } from "@prisma/client";
import { UpdateSubmissionStatusInput, UpdateReviewInput } from "../schemas";
import { createNotificationInTx, truncateSnippet } from "../services/notification.service";

/**
 * Mentor-only endpoint: List all submissions with server-side pagination,
 * status filtering, newest-first sorting, and aggregated statistics.
 *
 * Query params:
 * - page: number (default 1)
 * - pageSize: number (default 10)
 * - status: 'PENDING' | 'APPROVED' | 'REJECTED' (optional filter)
 * - search: string (optional — project name, student name or email)
 * - sortBy: 'oldest' | 'project' | default newest
 */
export const getMentorSubmissions = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    if (!req.user || req.user.role !== "MENTOR") {
      res.status(403).json({ message: "Forbidden: Access requires MENTOR role" });
      return;
    }

    const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
    const pageSize = Math.max(1, Math.min(50, parseInt(req.query.pageSize as string, 10) || 10));
    const statusQuery = req.query.status as string | undefined;
    const search = (req.query.search as string)?.trim();
    const sortBy = (req.query.sortBy as string)?.toLowerCase();

    // Filter validation
    let statusFilter: SubmissionStatus | undefined = undefined;
    if (statusQuery && ["PENDING", "APPROVED", "REJECTED"].includes(statusQuery.toUpperCase())) {
      statusFilter = statusQuery.toUpperCase() as SubmissionStatus;
    }

    const whereClause: Record<string, unknown> = statusFilter ? { status: statusFilter } : {};

    if (search) {
      whereClause.OR = [
        { projectName: { contains: search, mode: "insensitive" } },
        { student: { name: { contains: search, mode: "insensitive" } } },
        { student: { email: { contains: search, mode: "insensitive" } } },
      ];
    }

    const orderBy =
      sortBy === "oldest"
        ? { createdAt: "asc" as const }
        : sortBy === "project"
        ? { projectName: "asc" as const }
        : { createdAt: "desc" as const };

    // Execute optimized parallel database queries
    const [totalRecords, submissions, pendingCount, approvedCount, rejectedCount] =
      await Promise.all([
        prisma.submission.count({ where: whereClause }),
        prisma.submission.findMany({
          where: whereClause,
          skip: (page - 1) * pageSize,
          take: pageSize,
          orderBy,
          select: {
            id: true,
            projectName: true,
            repoUrl: true,
            liveUrl: true,
            description: true,
            category: true,
            screenshotUrl: true,
            status: true,
            rating: true,
            feedback: true,
            reviewedAt: true,
            resubmittedAt: true,
            resubmissionCount: true,
            githubStars: true,
            githubForks: true,
            githubLanguage: true,
            githubDescription: true,
            githubUpdatedAt: true,
            githubStatus: true,
            createdAt: true,
            updatedAt: true,
            student: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
          },
        }),
        prisma.submission.count({ where: { status: "PENDING" } }),
        prisma.submission.count({ where: { status: "APPROVED" } }),
        prisma.submission.count({ where: { status: "REJECTED" } }),
      ]);

    const totalPages = Math.ceil(totalRecords / pageSize) || 1;

    res.status(200).json({
      submissions,
      pagination: {
        totalRecords,
        totalPages,
        currentPage: page,
        pageSize,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
      stats: {
        pending: pendingCount,
        approved: approvedCount,
        rejected: rejectedCount,
        total: pendingCount + approvedCount + rejectedCount,
      },
    });
  } catch (error) {
    console.error("Mentor get submissions error:", error);
    res.status(500).json({ message: "An unexpected error occurred while fetching mentor submissions." });
  }
};

/**
 * Mentor-only endpoint: Approve or Reject a submission with optional star rating and feedback
 * PATCH /api/mentor/submissions/:id/status
 */
export const updateSubmissionStatus = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    if (!req.user || req.user.role !== "MENTOR") {
      res.status(403).json({ message: "Forbidden: Access requires MENTOR role" });
      return;
    }

    const id = req.params.id as string;
    const { status, rating, feedback, rubricScores } =
      req.body as UpdateSubmissionStatusInput;

    const existingSubmission = await prisma.submission.findUnique({
      where: { id },
    });

    if (!existingSubmission) {
      res.status(404).json({ message: "Submission not found" });
      return;
    }

    const reviewerId = req.user.userId;

    const updatedSubmission = await prisma.$transaction(async (tx) => {
      let effectiveRating: number | null = rating ?? null;

      // Multi-reviewer persistence: record/update this mentor's review while keeping Submission summary synced
      if (tx.submissionReview) {
        const reviewRating = rating ?? 3;
        await tx.submissionReview.upsert({
          where: {
            unique_submission_reviewer: {
              submissionId: id,
              reviewerId,
            },
          },
          update: {
            decision: status,
            rating: reviewRating,
            feedback: feedback ?? null,
            rubricScores: (rubricScores as Prisma.InputJsonValue | undefined) ?? Prisma.JsonNull,
          },
          create: {
            submissionId: id,
            reviewerId,
            decision: status,
            rating: reviewRating,
            feedback: feedback ?? null,
            rubricScores: (rubricScores as Prisma.InputJsonValue | undefined) ?? Prisma.JsonNull,
          },
        });

        if (rating !== undefined) {
          const allReviews = await tx.submissionReview.findMany({
            where: { submissionId: id },
            select: { rating: true },
          });
          if (allReviews.length > 0) {
            const sum = allReviews.reduce((acc, r) => acc + r.rating, 0);
            effectiveRating = Math.round(sum / allReviews.length);
          }
        }
      }

      const updated = await tx.submission.update({
        where: { id },
        data: {
          status,
          rating: effectiveRating,
          feedback: feedback ?? null,
          reviewedAt: new Date(),
        },
        select: {
          id: true,
          projectName: true,
          repoUrl: true,
          liveUrl: true,
          description: true,
          category: true,
          screenshotUrl: true,
          status: true,
          rating: true,
          feedback: true,
          reviewedAt: true,
          createdAt: true,
          updatedAt: true,
          student: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      });

      const recipientId = existingSubmission.studentId ?? updated.student?.id;
      if (recipientId) {
        const projectLabel = existingSubmission.projectName ?? updated.projectName ?? "your project";
        const isApproved = status === "APPROVED";
        const notifType: NotificationType = isApproved
          ? NotificationType.SUBMISSION_APPROVED
          : NotificationType.SUBMISSION_REJECTED;
        const ratingNote = effectiveRating ? ` (${effectiveRating}/5 stars)` : "";
        const feedbackNote = feedback ? ` Feedback: "${truncateSnippet(feedback)}"` : "";

        await createNotificationInTx(tx, {
          userId: recipientId,
          actorId: reviewerId,
          submissionId: id,
          type: notifType,
          title: isApproved ? "Project Approved!" : "Revision Requested",
          message: isApproved
            ? `"${projectLabel}" was approved${ratingNote}.${feedbackNote}`
            : `"${projectLabel}" needs revisions.${feedbackNote}`,
          link: isApproved ? `/showcase?project=${id}` : "/student",
        });
      }

      return updated;
    });

    res.status(200).json({
      message: `Submission status successfully updated to ${status}`,
      submission: updatedSubmission,
    });
  } catch (error) {
    console.error("Update submission status error:", error);
    res.status(500).json({ message: "An unexpected error occurred while updating submission status." });
  }
};

/**
 * Mentor-only endpoint: List all historical & multi-mentor reviews for a submission
 * GET /api/mentor/submissions/:id/reviews
 */
export const getSubmissionReviews = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    if (!req.user || req.user.role !== "MENTOR") {
      res.status(403).json({ message: "Forbidden: Access requires MENTOR role" });
      return;
    }

    const submissionId = req.params.id as string;
    const reviews = await prisma.submissionReview.findMany({
      where: { submissionId },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        submissionId: true,
        reviewerId: true,
        decision: true,
        rating: true,
        feedback: true,
        rubricScores: true,
        createdAt: true,
        updatedAt: true,
        reviewer: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    res.status(200).json({ reviews });
  } catch (error) {
    console.error("Get submission reviews error:", error);
    res.status(500).json({ message: "Failed to fetch submission reviews." });
  }
};

/**
 * Mentor-only endpoint: Update own review (enforces reviewer ownership)
 * PATCH /api/mentor/reviews/:reviewId
 */
export const updateOwnReview = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    if (!req.user || req.user.role !== "MENTOR") {
      res.status(403).json({ message: "Forbidden: Access requires MENTOR role" });
      return;
    }

    const reviewId = req.params.reviewId as string;
    const { decision, rating, feedback, rubricScores } = req.body as UpdateReviewInput;

    const existing = await prisma.submissionReview.findUnique({
      where: { id: reviewId },
      include: {
        submission: {
          select: {
            id: true,
            studentId: true,
            projectName: true,
          },
        },
      },
    });

    if (!existing) {
      res.status(404).json({ message: "Review not found" });
      return;
    }

    if (existing.reviewerId !== req.user.userId) {
      res.status(403).json({
        message: "Forbidden: You can only modify your own reviews",
      });
      return;
    }

    const reviewerId = req.user.userId;

    const updated = await prisma.$transaction(async (tx) => {
      const savedReview = await tx.submissionReview.update({
        where: { id: reviewId },
        data: {
          ...(decision ? { decision } : {}),
          ...(rating !== undefined ? { rating } : {}),
          ...(feedback !== undefined ? { feedback } : {}),
          ...(rubricScores !== undefined
            ? { rubricScores: rubricScores as Prisma.InputJsonValue }
            : {}),
        },
        select: {
          id: true,
          submissionId: true,
          reviewerId: true,
          decision: true,
          rating: true,
          feedback: true,
          rubricScores: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      if (existing.submission?.studentId) {
        const snippet = feedback ? ` "${truncateSnippet(feedback)}"` : "";
        await createNotificationInTx(tx, {
          userId: existing.submission.studentId,
          actorId: reviewerId,
          submissionId: existing.submissionId,
          type: NotificationType.SUBMISSION_FEEDBACK,
          title: "Mentor Feedback Updated",
          message: `A mentor updated feedback on "${existing.submission.projectName}".${snippet}`,
          link: "/student",
        });
      }

      return savedReview;
    });

    res.status(200).json({
      message: "Review updated successfully",
      review: updated,
    });
  } catch (error) {
    console.error("Update review error:", error);
    res.status(500).json({ message: "Failed to update review." });
  }
};
