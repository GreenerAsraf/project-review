import { NotificationType, Prisma } from "@prisma/client";

export interface NotificationTxClient {
  notification: {
    create: Prisma.TransactionClient["notification"]["create"];
  };
}

export interface CreateNotificationInput {
  userId: string;
  actorId?: string | null;
  submissionId?: string | null;
  type: NotificationType;
  title: string;
  message: string;
  link?: string | null;
}

/**
 * Creates a notification inside an active Prisma transaction.
 * Automatically suppresses self-notifications (when actorId === userId).
 */
export async function createNotificationInTx(
  tx: NotificationTxClient,
  input: CreateNotificationInput
) {
  if (input.actorId && input.actorId === input.userId) {
    return null;
  }

  return tx.notification.create({
    data: {
      userId: input.userId,
      actorId: input.actorId ?? null,
      submissionId: input.submissionId ?? null,
      type: input.type,
      title: input.title,
      message: input.message,
      link: input.link ?? null,
    },
    select: {
      id: true,
      userId: true,
      actorId: true,
      submissionId: true,
      type: true,
      title: true,
      message: true,
      link: true,
      readAt: true,
      createdAt: true,
    },
  });
}

export function truncateSnippet(text: string, maxLength = 90): string {
  const clean = text.trim().replace(/\s+/g, " ");
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, maxLength - 1)}…`;
}
