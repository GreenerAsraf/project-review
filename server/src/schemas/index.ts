import { z } from "zod";

/**
 * Reusable HTTP/HTTPS protocol check using standard URL parsing.
 * Rejects javascript:, data:, ftp:, file:, blob:, vbscript:, etc.
 */
export function isSafeHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function requiredHttpUrlSchema(invalidMsg: string) {
  return z
    .string()
    .trim()
    .url(invalidMsg)
    .refine(isSafeHttpUrl, "URL must use http:// or https:// protocol");
}

export function optionalHttpUrlSchema(invalidMsg: string) {
  return z
    .string()
    .trim()
    .refine(
      (val) => val === "" || (z.string().url().safeParse(val).success && isSafeHttpUrl(val)),
      invalidMsg
    )
    .optional();
}

// Strict signup schema: Public registration ONLY allows STUDENT role
export const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters long")
    .max(100, "Name cannot exceed 100 characters"),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Invalid email address format"),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters long")
    .max(128, "Password cannot exceed 128 characters"),
});

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Invalid email address format"),
  password: z
    .string()
    .min(1, "Password is required"),
});

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(16, "Invalid verification token"),
});

export const resendVerificationSchema = z.object({
  email: z.string().trim().toLowerCase().email("Invalid email address format"),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email("Invalid email address format"),
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(16, "Invalid password reset token"),
  newPassword: z
    .string()
    .min(6, "Password must be at least 6 characters long")
    .max(128, "Password cannot exceed 128 characters"),
});

export const createSubmissionSchema = z.object({
  projectName: z
    .string()
    .trim()
    .min(3, "Project name must be at least 3 characters long")
    .max(150, "Project name cannot exceed 150 characters"),
  description: z
    .string()
    .trim()
    .min(10, "Description must be at least 10 characters long")
    .max(5000, "Description cannot exceed 5000 characters"),
  repoUrl: requiredHttpUrlSchema("Valid repository URL is required"),
  liveUrl: optionalHttpUrlSchema("Live URL must be a valid http:// or https:// URL"),
  category: z
    .enum(["Full Stack", "Frontend", "API & Backend", "Mobile", "UI/UX"])
    .optional(),
  screenshotUrl: optionalHttpUrlSchema(
    "Screenshot URL must be a valid URL starting with http:// or https://"
  ),
});

// Rubric breakdown schema (1-5 per engineering dimension)
export const rubricScoresSchema = z
  .object({
    codeQuality: z.number().int().min(1).max(5).optional(),
    architecture: z.number().int().min(1).max(5).optional(),
    uiUx: z.number().int().min(1).max(5).optional(),
    documentation: z.number().int().min(1).max(5).optional(),
    security: z.number().int().min(1).max(5).optional(),
    performance: z.number().int().min(1).max(5).optional(),
  })
  .optional();

// Mentor review / evaluation schema — includes star rating, feedback, and optional rubric
export const updateSubmissionStatusSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED"], {
    message: "Status must be either APPROVED or REJECTED",
  }),
  rating: z
    .number()
    .int()
    .min(1, "Rating must be at least 1")
    .max(5, "Rating cannot exceed 5")
    .optional(),
  feedback: z
    .string()
    .trim()
    .min(5, "Feedback must be at least 5 characters")
    .max(2000, "Feedback cannot exceed 2000 characters")
    .optional(),
  rubricScores: rubricScoresSchema,
});

export const updateReviewSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]).optional(),
  rating: z.number().int().min(1).max(5).optional(),
  feedback: z.string().trim().min(5).max(2000).optional(),
  rubricScores: rubricScoresSchema,
});

// Student edit submission schema (allowed on PENDING or REJECTED submissions)
export const updateSubmissionSchema = z.object({
  projectName: z
    .string()
    .trim()
    .min(3, "Project name must be at least 3 characters long")
    .max(150, "Project name cannot exceed 150 characters")
    .optional(),
  description: z
    .string()
    .trim()
    .min(10, "Description must be at least 10 characters long")
    .max(5000, "Description cannot exceed 5000 characters")
    .optional(),
  liveUrl: optionalHttpUrlSchema("Live URL must be a valid http:// or https:// URL"),
  category: z
    .enum(["Full Stack", "Frontend", "API & Backend", "Mobile", "UI/UX"])
    .optional(),
  screenshotUrl: optionalHttpUrlSchema(
    "Screenshot URL must be a valid URL starting with http:// or https://"
  ),
});

// Student resubmit schema (for REJECTED -> PENDING transition with optional edits and note)
export const resubmitSubmissionSchema = updateSubmissionSchema.extend({
  note: z
    .string()
    .trim()
    .max(1000, "Resubmission note cannot exceed 1000 characters")
    .optional(),
});

// User profile and password update schema
export const updateProfileSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Name must be at least 2 characters long")
      .max(100, "Name cannot exceed 100 characters")
      .optional(),
    avatarUrl: optionalHttpUrlSchema(
      "Avatar URL must be a valid URL starting with http:// or https://"
    ).nullable(),
    currentPassword: z
      .string()
      .min(1, "Current password is required to change password")
      .optional(),
    newPassword: z
      .string()
      .min(6, "New password must be at least 6 characters long")
      .max(128, "New password cannot exceed 128 characters")
      .optional(),
  })
  .refine(
    (data) => {
      if (data.newPassword && !data.currentPassword) return false;
      return true;
    },
    {
      message: "Current password must be provided to set a new password",
      path: ["currentPassword"],
    }
  );

// Comment creation schema
export const createCommentSchema = z.object({
  content: z
    .string()
    .trim()
    .min(2, "Comment must be at least 2 characters long")
    .max(400, "Comment cannot exceed 400 characters"),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type ResendVerificationInput = z.infer<typeof resendVerificationSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type CreateSubmissionInput = z.infer<typeof createSubmissionSchema>;
export type UpdateSubmissionStatusInput = z.infer<typeof updateSubmissionStatusSchema>;
export type UpdateReviewInput = z.infer<typeof updateReviewSchema>;
export type UpdateSubmissionInput = z.infer<typeof updateSubmissionSchema>;
export type ResubmitSubmissionInput = z.infer<typeof resubmitSubmissionSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type CreateCommentInput = z.infer<typeof createCommentSchema>;
