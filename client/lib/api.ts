const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api";

export interface User {
  id: string;
  name: string;
  email: string;
  role: "STUDENT" | "MENTOR";
  avatarUrl?: string | null;
  emailVerified?: boolean;
  createdAt?: string;
}

export interface SubmissionHistoryItem {
  id: string;
  eventType: string;
  previousStatus: "PENDING" | "APPROVED" | "REJECTED";
  newStatus: "PENDING" | "APPROVED" | "REJECTED";
  rating?: number | null;
  feedback?: string | null;
  reviewedAt?: string | null;
  note?: string | null;
  createdAt: string;
}

export interface Submission {
  id: string;
  projectName: string;
  repoUrl: string;
  liveUrl?: string | null;
  description: string;
  category?: string | null;
  screenshotUrl?: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  studentId: string;
  rating?: number | null;
  feedback?: string | null;
  reviewedAt?: string | null;
  resubmittedAt?: string | null;
  resubmissionCount?: number;
  history?: SubmissionHistoryItem[];
  githubStars?: number | null;
  githubForks?: number | null;
  githubLanguage?: string | null;
  githubDescription?: string | null;
  githubUpdatedAt?: string | null;
  githubStatus?: string | null;
  createdAt: string;
  updatedAt: string;
  likesCount?: number;
  commentsCount?: number;
  isLikedByMe?: boolean;
  student?: {
    id: string;
    name: string;
    email?: string;
  };
}

export interface ProjectComment {
  id: string;
  content: string;
  createdAt: string;
  userId: string;
  user: {
    id: string;
    name: string;
    role: "STUDENT" | "MENTOR";
  };
}

export interface MentorStats {
  pending: number;
  approved: number;
  rejected: number;
  total: number;
}

export interface PaginationMeta {
  totalRecords: number;
  totalPages: number;
  currentPage: number;
  pageSize: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface MentorSubmissionsResponse {
  submissions: Submission[];
  pagination: PaginationMeta;
  stats: MentorStats;
}

export interface ShowcaseResponse {
  submissions: Submission[];
  pagination: PaginationMeta;
}

export interface ApiErrorResponse {
  message?: string;
  errors?: Array<{ field: string; message: string }>;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: "STUDENT" | "MENTOR";
  avatarUrl?: string | null;
  emailVerified?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateProfilePayload {
  name?: string;
  avatarUrl?: string | null;
  currentPassword?: string;
  newPassword?: string;
}

export async function getProfile(): Promise<UserProfile> {
  const res = await apiRequest<{ user: UserProfile }>("/users/me");
  return res.user;
}

export async function updateProfile(payload: UpdateProfilePayload): Promise<UserProfile> {
  const res = await apiRequest<{ user: UserProfile; message: string }>("/users/me", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  return res.user;
}

export async function verifyEmail(token: string): Promise<{ message: string }> {
  return apiRequest<{ message: string }>("/auth/verify-email", {
    method: "POST",
    body: JSON.stringify({ token }),
  });
}

export async function resendVerification(email: string): Promise<{ message: string }> {
  return apiRequest<{ message: string }>("/auth/resend-verification", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export async function forgotPassword(email: string): Promise<{ message: string }> {
  return apiRequest<{ message: string }>("/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export async function resetPassword(
  token: string,
  newPassword: string
): Promise<{ message: string }> {
  return apiRequest<{ message: string }>("/auth/reset-password", {
    method: "POST",
    body: JSON.stringify({ token, newPassword }),
  });
}

export function uploadImageFile(
  file: File,
  purpose: "avatar" | "screenshot",
  onProgress?: (percent: number) => void
): Promise<{
  url: string;
  provider: string;
  metadata: { format: string; width: number; height: number; sizeBytes: number };
}> {
  return new Promise((resolve, reject) => {
    const allowedTypes = ["image/png", "image/jpeg", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      reject(new Error("Only PNG, JPEG, and WebP images are supported."));
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      reject(new Error("Image must be 5 MB or smaller."));
      return;
    }

    const token =
      typeof window !== "undefined" ? localStorage.getItem("token") : null;
    if (!token) {
      reject(new Error("You must be signed in to upload images."));
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE}/uploads/image?purpose=${purpose}`);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || "{}");
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed);
        } else {
          reject(new Error(parsed.message || "Failed to upload image."));
        }
      } catch {
        reject(new Error("Invalid server response during image upload."));
      }
    };

    xhr.onerror = () => {
      reject(new Error("Network error occurred while uploading image."));
    };

    xhr.send(file);
  });
}

// ── Showcase & Social API Methods ──────────────────────────────────────────

export async function getPublicShowcase(params?: {
  page?: number;
  pageSize?: number;
  category?: string;
  search?: string;
  filter?: "all" | "my";
  sortBy?: "newest" | "rating" | "likes" | "oldest";
}): Promise<ShowcaseResponse> {
  const query = new URLSearchParams();
  if (params?.page) query.set("page", params.page.toString());
  if (params?.pageSize) query.set("pageSize", params.pageSize.toString());
  if (params?.category) query.set("category", params.category);
  if (params?.search) query.set("search", params.search);
  if (params?.filter) query.set("filter", params.filter);
  if (params?.sortBy) query.set("sortBy", params.sortBy);

  const qs = query.toString();
  return apiRequest<ShowcaseResponse>(`/public/showcase${qs ? `?${qs}` : ""}`);
}

export async function getFeaturedShowcase(): Promise<{ featured: Submission[] }> {
  return apiRequest<{ featured: Submission[] }>("/public/showcase/featured");
}

export async function getSubmissionComments(
  submissionId: string
): Promise<{ comments: ProjectComment[] }> {
  return apiRequest<{ comments: ProjectComment[] }>(`/public/submissions/${submissionId}/comments`);
}

export async function toggleLike(
  submissionId: string
): Promise<{ message: string; isLiked: boolean; likesCount: number }> {
  return apiRequest<{ message: string; isLiked: boolean; likesCount: number }>(
    `/submissions/${submissionId}/like`,
    { method: "POST" }
  );
}

export async function addComment(
  submissionId: string,
  content: string
): Promise<{ message: string; comment: ProjectComment }> {
  return apiRequest<{ message: string; comment: ProjectComment }>(
    `/submissions/${submissionId}/comments`,
    {
      method: "POST",
      body: JSON.stringify({ content }),
    }
  );
}

export async function deleteComment(
  commentId: string
): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(`/comments/${commentId}`, {
    method: "DELETE",
  });
}

export async function deleteSubmission(
  submissionId: string
): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(`/submissions/${submissionId}`, {
    method: "DELETE",
  });
}

export async function resubmitSubmission(
  submissionId: string,
  payload?: {
    projectName?: string;
    description?: string;
    liveUrl?: string;
    category?: string;
    screenshotUrl?: string;
    note?: string;
  }
): Promise<{ message: string; submission: Submission; historyEntry: SubmissionHistoryItem }> {
  return apiRequest<{
    message: string;
    submission: Submission;
    historyEntry: SubmissionHistoryItem;
  }>(`/submissions/${submissionId}/resubmit`, {
    method: "POST",
    body: JSON.stringify(payload || {}),
  });
}

export interface RubricScores {
  codeQuality?: number;
  architecture?: number;
  uiUx?: number;
  documentation?: number;
  security?: number;
  performance?: number;
}

export interface SubmissionReviewItem {
  id: string;
  submissionId: string;
  reviewerId: string;
  decision: "PENDING" | "APPROVED" | "REJECTED";
  rating: number;
  feedback?: string | null;
  rubricScores?: RubricScores | null;
  createdAt: string;
  updatedAt: string;
  reviewer?: {
    id: string;
    name: string;
    email?: string;
  };
}

export async function getSubmissionReviews(
  submissionId: string
): Promise<{ reviews: SubmissionReviewItem[] }> {
  return apiRequest<{ reviews: SubmissionReviewItem[] }>(
    `/mentor/submissions/${submissionId}/reviews`
  );
}

export async function reviewSubmission(
  submissionId: string,
  payload: {
    status: "APPROVED" | "REJECTED";
    rating?: number;
    feedback?: string;
    rubricScores?: RubricScores;
  }
): Promise<{ message: string; submission: Submission }> {
  return apiRequest<{ message: string; submission: Submission }>(
    `/mentor/submissions/${submissionId}/status`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    }
  );
}

export type NotificationType =
  | "SUBMISSION_APPROVED"
  | "SUBMISSION_REJECTED"
  | "SUBMISSION_FEEDBACK"
  | "PROJECT_LIKED"
  | "PROJECT_COMMENTED";

export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  link?: string | null;
  submissionId?: string | null;
  readAt?: string | null;
  createdAt: string;
  actor?: {
    id: string;
    name: string;
    role: "STUDENT" | "MENTOR";
    avatarUrl?: string | null;
  } | null;
}

export interface NotificationsResponse {
  notifications: NotificationItem[];
  unreadCount: number;
  pagination: PaginationMeta;
}

export async function getNotifications(params?: {
  page?: number;
  pageSize?: number;
  unreadOnly?: boolean;
}): Promise<NotificationsResponse> {
  const query = new URLSearchParams();
  if (params?.page) query.set("page", String(params.page));
  if (params?.pageSize) query.set("pageSize", String(params.pageSize));
  if (params?.unreadOnly) query.set("unreadOnly", "true");
  const qs = query.toString();
  return apiRequest<NotificationsResponse>(`/notifications${qs ? `?${qs}` : ""}`);
}

export async function getUnreadNotificationCount(): Promise<{ unreadCount: number }> {
  return apiRequest<{ unreadCount: number }>("/notifications/unread-count");
}

export async function markNotificationRead(
  notificationId: string
): Promise<{ message: string; notification: NotificationItem }> {
  return apiRequest<{ message: string; notification: NotificationItem }>(
    `/notifications/${notificationId}/read`,
    { method: "PATCH" }
  );
}

export async function markAllNotificationsRead(): Promise<{
  message: string;
  updatedCount: number;
}> {
  return apiRequest<{ message: string; updatedCount: number }>(
    "/notifications/read-all",
    { method: "PATCH" }
  );
}

export async function refreshSubmissionGitHub(submissionId: string): Promise<{
  message: string;
  cached: boolean;
  github: {
    githubStars: number | null;
    githubForks: number | null;
    githubLanguage: string | null;
    githubDescription: string | null;
    githubUpdatedAt: string | null;
    githubStatus: string | null;
  };
}> {
  return apiRequest(`/submissions/${submissionId}/github-refresh`, {
    method: "POST",
  });
}

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const error = new Error(data.message || "An unexpected error occurred.") as Error & {
      status: number;
      errors?: Array<{ field: string; message: string }>;
    };
    error.status = res.status;
    error.errors = data.errors;
    throw error;
  }

  return data as T;
}
