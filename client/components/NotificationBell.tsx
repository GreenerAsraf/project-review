"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import {
  getNotifications,
  getUnreadNotificationCount,
  markAllNotificationsRead,
  markNotificationRead,
  NotificationItem,
} from "@/lib/api";
import {
  Bell,
  CheckCheck,
  Heart,
  MessageCircle,
  CheckCircle2,
  AlertCircle,
  MessageSquareQuote,
} from "lucide-react";

interface NotificationBellProps {
  variant?: "dark" | "light";
}

function getNotificationIcon(type: NotificationItem["type"]) {
  switch (type) {
    case "SUBMISSION_APPROVED":
      return <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />;
    case "SUBMISSION_REJECTED":
      return <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />;
    case "SUBMISSION_FEEDBACK":
      return <MessageSquareQuote className="w-4 h-4 text-amber-400 shrink-0" />;
    case "PROJECT_LIKED":
      return <Heart className="w-4 h-4 text-rose-400 shrink-0" />;
    case "PROJECT_COMMENTED":
      return <MessageCircle className="w-4 h-4 text-blue-400 shrink-0" />;
  }
}

export function NotificationBell({ variant = "dark" }: NotificationBellProps) {
  const { user } = useAuth();
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loadingList, setLoadingList] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const isDark = variant === "dark";

  const refreshUnreadCount = useCallback(async () => {
    if (!user) return;
    try {
      const res = await getUnreadNotificationCount();
      setUnreadCount(res.unreadCount);
    } catch {
      // Silently ignore transient polling failures
    }
  }, [user]);

  const loadNotifications = useCallback(async () => {
    if (!user) return;
    setLoadingList(true);
    try {
      const res = await getNotifications({ page: 1, pageSize: 12 });
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch {
      // Ignore transient errors
    } finally {
      setLoadingList(false);
    }
  }, [user]);

  // Poll unread count every 30s and on window focus while authenticated
  useEffect(() => {
    if (!user) return;

    const initialTimer = setTimeout(() => {
      void refreshUnreadCount();
    }, 0);

    const interval = setInterval(() => {
      void refreshUnreadCount();
    }, 30000);

    const handleFocus = () => {
      void refreshUnreadCount();
    };
    window.addEventListener("focus", handleFocus);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
    };
  }, [user, refreshUnreadCount]);

  // Close dropdown on outside click or Escape
  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  if (!user) return null;

  const handleToggle = () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen) {
      void loadNotifications();
    }
  };

  const handleNotificationClick = async (item: NotificationItem) => {
    if (!item.readAt) {
      setNotifications((prev) =>
        prev.map((n) =>
          n.id === item.id ? { ...n, readAt: new Date().toISOString() } : n
        )
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      try {
        await markNotificationRead(item.id);
      } catch {
        void refreshUnreadCount();
      }
    }

    setOpen(false);
    if (item.link) {
      router.push(item.link);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsRead();
      const nowIso = new Date().toISOString();
      setNotifications((prev) =>
        prev.map((n) => (n.readAt ? n : { ...n, readAt: nowIso }))
      );
      setUnreadCount(0);
    } catch {
      void loadNotifications();
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={handleToggle}
        aria-label="Notifications"
        aria-expanded={open}
        className={`relative p-2 rounded-xl border transition-colors cursor-pointer ${
          isDark
            ? "border-white/10 bg-white/5 text-slate-300 hover:text-white hover:bg-white/10"
            : "border-gray-200 bg-gray-50 text-gray-600 hover:text-gray-900 hover:bg-gray-100"
        }`}
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shadow-md">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className={`absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border shadow-2xl z-50 overflow-hidden ${
            isDark
              ? "bg-slate-900 border-white/15 text-white"
              : "bg-white border-gray-200 text-gray-900"
          }`}
        >
          <div
            className={`px-4 py-3 flex items-center justify-between border-b ${
              isDark ? "border-white/10" : "border-gray-100"
            }`}
          >
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold">Notifications</span>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/20 text-blue-400 border border-blue-500/30">
                  {unreadCount} new
                </span>
              )}
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Mark all read</span>
              </button>
            )}
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-white/5">
            {loadingList ? (
              <div className="p-6 text-center text-xs text-slate-400">
                Loading notifications...
              </div>
            ) : notifications.length === 0 ? (
              <div className="p-8 text-center space-y-1.5">
                <Bell className="w-6 h-6 mx-auto text-slate-500 opacity-60" />
                <p className="text-xs font-medium text-slate-400">
                  No notifications yet
                </p>
                <p className="text-[11px] text-slate-500">
                  Reviews, likes, and comments on your projects appear here.
                </p>
              </div>
            ) : (
              notifications.map((item) => {
                const isUnread = !item.readAt;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNotificationClick(item)}
                    className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors cursor-pointer ${
                      isDark
                        ? isUnread
                          ? "bg-blue-500/10 hover:bg-blue-500/15"
                          : "hover:bg-white/5"
                        : isUnread
                        ? "bg-blue-50 hover:bg-blue-100/70"
                        : "hover:bg-gray-50"
                    }`}
                  >
                    <div className="mt-0.5">{getNotificationIcon(item.type)}</div>
                    <div className="flex-1 min-w-0 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold truncate">
                          {item.title}
                        </p>
                        {isUnread && (
                          <span className="w-2 h-2 rounded-full bg-blue-400 shrink-0" />
                        )}
                      </div>
                      <p
                        className={`text-xs leading-relaxed line-clamp-2 ${
                          isDark ? "text-slate-300" : "text-gray-600"
                        }`}
                      >
                        {item.message}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {new Date(item.createdAt).toLocaleString()}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
