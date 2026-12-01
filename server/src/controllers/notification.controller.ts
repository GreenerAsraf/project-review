import { Response } from "express";
import { AuthenticatedRequest } from "../middlewares/auth";
import { prisma } from "../services/prisma";

/**
 * GET /api/notifications
 * Lists authenticated user's notifications with pagination and unread count.
 */
export const getMyNotifications = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: "Authentication required" });
      return;
    }

    const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
    const pageSize = Math.max(
      1,
      Math.min(50, parseInt(req.query.pageSize as string, 10) || 20)
    );
    const unreadOnly = String(req.query.unreadOnly || "").toLowerCase() === "true";

    const whereClause = {
      userId: req.user.userId,
      ...(unreadOnly ? { readAt: null } : {}),
    };

    const [totalRecords, unreadCount, notifications] = await Promise.all([
      prisma.notification.count({ where: whereClause }),
      prisma.notification.count({
        where: { userId: req.user.userId, readAt: null },
      }),
      prisma.notification.findMany({
        where: whereClause,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          type: true,
          title: true,
          message: true,
          link: true,
          submissionId: true,
          readAt: true,
          createdAt: true,
          actor: {
            select: {
              id: true,
              name: true,
              role: true,
              avatarUrl: true,
            },
          },
        },
      }),
    ]);

    const totalPages = Math.ceil(totalRecords / pageSize) || 1;

    res.status(200).json({
      notifications,
      unreadCount,
      pagination: {
        totalRecords,
        totalPages,
        currentPage: page,
        pageSize,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });
  } catch (error) {
    console.error("Get notifications error:", error);
    res.status(500).json({ message: "Failed to fetch notifications." });
  }
};

/**
 * GET /api/notifications/unread-count
 * Fast polling endpoint returning unread notification count for current user.
 */
export const getUnreadNotificationCount = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: "Authentication required" });
      return;
    }

    const unreadCount = await prisma.notification.count({
      where: {
        userId: req.user.userId,
        readAt: null,
      },
    });

    res.status(200).json({ unreadCount });
  } catch (error) {
    console.error("Unread notification count error:", error);
    res.status(500).json({ message: "Failed to fetch unread notification count." });
  }
};

/**
 * PATCH /api/notifications/:id/read
 * Marks a single notification as read after verifying ownership.
 */
export const markNotificationRead = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: "Authentication required" });
      return;
    }

    const id = req.params.id as string;

    const existing = await prisma.notification.findUnique({
      where: { id },
      select: {
        id: true,
        userId: true,
        readAt: true,
      },
    });

    if (!existing) {
      res.status(404).json({ message: "Notification not found" });
      return;
    }

    if (existing.userId !== req.user.userId) {
      res.status(403).json({
        message: "Forbidden: You cannot modify another user's notification",
      });
      return;
    }

    const updated = await prisma.notification.update({
      where: { id },
      data: {
        readAt: existing.readAt ?? new Date(),
      },
      select: {
        id: true,
        type: true,
        title: true,
        message: true,
        link: true,
        submissionId: true,
        readAt: true,
        createdAt: true,
      },
    });

    res.status(200).json({
      message: "Notification marked as read",
      notification: updated,
    });
  } catch (error) {
    console.error("Mark notification read error:", error);
    res.status(500).json({ message: "Failed to mark notification as read." });
  }
};

/**
 * PATCH /api/notifications/read-all
 * Marks all unread notifications belonging to the authenticated user as read.
 */
export const markAllNotificationsRead = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: "Authentication required" });
      return;
    }

    const result = await prisma.notification.updateMany({
      where: {
        userId: req.user.userId,
        readAt: null,
      },
      data: {
        readAt: new Date(),
      },
    });

    res.status(200).json({
      message: "All notifications marked as read",
      updatedCount: result.count,
    });
  } catch (error) {
    console.error("Mark all notifications read error:", error);
    res.status(500).json({ message: "Failed to mark notifications as read." });
  }
};
