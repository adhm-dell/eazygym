"use client";

import { io, type Socket } from "socket.io-client";
import { getStoredToken, refreshAccessToken } from "./api";

let socketInstance: Socket | null = null;
let connectingPromise: Promise<Socket | null> | null = null;
const statusListeners = new Set<(connected: boolean) => void>();
let currentConnected = false;

function notifyStatus(connected: boolean) {
  currentConnected = connected;
  statusListeners.forEach((cb) => {
    try {
      cb(connected);
    } catch {
      // ignore
    }
  });
}

function getWsUrl(): string {
  if (process.env.NEXT_PUBLIC_WS_URL) {
    return process.env.NEXT_PUBLIC_WS_URL.replace(/\/$/, "");
  }
  if (typeof window !== "undefined") {
    return `${window.location.protocol}//${window.location.hostname}:4000`;
  }
  return "http://localhost:4000";
}

export async function ensureMemberSocket(): Promise<Socket | null> {
  if (typeof window === "undefined") return null;
  if (socketInstance?.connected) return socketInstance;
  if (connectingPromise) return connectingPromise;

  connectingPromise = (async () => {
    let token = getStoredToken();
    if (!token) {
      token = await refreshAccessToken();
    }
    if (!token) return null;

    if (!socketInstance) {
      socketInstance = io(`${getWsUrl()}/realtime`, {
        auth: { token },
        transports: ["websocket", "polling"],
        reconnection: true,
        reconnectionDelay: 1500,
        reconnectionDelayMax: 8000,
      });

      socketInstance.on("connect", () => {
        notifyStatus(true);
      });

      socketInstance.on("disconnect", () => {
        notifyStatus(false);
      });

      socketInstance.on("connect_error", async () => {
        notifyStatus(false);
        const fresh = await refreshAccessToken();
        if (fresh && socketInstance) {
          socketInstance.auth = { token: fresh };
        }
      });
    } else {
      socketInstance.auth = { token };
      if (!socketInstance.connected) {
        socketInstance.connect();
      }
    }

    return socketInstance;
  })();

  try {
    return await connectingPromise;
  } finally {
    connectingPromise = null;
  }
}

export function disconnectMemberSocket() {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
  notifyStatus(false);
}

export function subscribeMemberRealtime<T = any>(
  event: string,
  handler: (payload: T) => void
): () => void {
  let active = true;
  let boundSocket: Socket | null = null;

  ensureMemberSocket().then((sock) => {
    if (!active || !sock) return;
    boundSocket = sock;
    sock.on(event, handler);
  });

  return () => {
    active = false;
    if (boundSocket) {
      boundSocket.off(event, handler);
    } else if (socketInstance) {
      socketInstance.off(event, handler);
    }
  };
}

export function subscribeMemberConnectionStatus(
  cb: (connected: boolean) => void
): () => void {
  statusListeners.add(cb);
  cb(currentConnected);
  ensureMemberSocket();
  return () => {
    statusListeners.delete(cb);
  };
}
