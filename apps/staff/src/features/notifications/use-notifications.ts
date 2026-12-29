"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { notificationsApi, type NotificationItem } from "./api";
import { useToast } from "@gym/ui";
import { getStoredUser } from "../../lib/api";
import {
  subscribeStaffRealtime,
  subscribeStaffConnectionStatus,
} from "../../lib/realtime";

export function useNotifications() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const { toast } = useToast();
  const eventSourceRef = useRef<EventSource | null>(null);

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await notificationsApi.getNotifications();
      setItems(res.items || []);
      setUnreadCount(res.unreadCount || 0);
    } catch (err) {
      console.warn("Failed to fetch notifications via polling:", err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Connect WebSocket (Socket.IO) with polling fallback
  useEffect(() => {
    const user = getStoredUser();
    if (user?.role === "SUPER_ADMIN") {
      setIsLoading(false);
      return;
    }

    fetchNotifications();

    const unsubStatus = subscribeStaffConnectionStatus((connected) => {
      setIsConnected(connected);
    });

    const unsubNotif = subscribeStaffRealtime<NotificationItem>(
      "notification:new",
      (notif) => {
        if (!notif || !notif.id) return;
        setItems((prev) => {
          if (prev.some((p) => p.id === notif.id)) return prev;
          return [
            {
              id: notif.id,
              type: notif.type,
              title: notif.title,
              body: notif.body,
              createdAt: notif.createdAt || new Date().toISOString(),
              isRead: false,
            },
            ...prev,
          ];
        });
        setUnreadCount((c) => c + 1);

        toast({
          title: notif.title || "إشعار جديد",
          description: notif.body || "",
          variant: "info",
        });
      }
    );

    // Safety fallback polling every 60 seconds
    const interval = setInterval(() => {
      fetchNotifications();
    }, 60000);

    return () => {
      unsubStatus();
      unsubNotif();
      clearInterval(interval);
    };
  }, [fetchNotifications, toast]);

  const markRead = async (id: string) => {
    try {
      await notificationsApi.markRead(id);
      setItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, isRead: true } : item))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch (err) {
      console.error("Failed to mark notification as read:", err);
    }
  };

  const markAllRead = async () => {
    try {
      await notificationsApi.markAllRead();
      setItems((prev) => prev.map((item) => ({ ...item, isRead: true })));
      setUnreadCount(0);
    } catch (err) {
      console.error("Failed to mark all notifications as read:", err);
    }
  };

  return {
    items,
    unreadCount,
    isLoading,
    isConnected,
    fetchNotifications,
    markRead,
    markAllRead,
  };
}

