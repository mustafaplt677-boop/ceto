"use client";

import { useEffect, useRef } from "react";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/**
 * Subscribes to a Supabase Realtime broadcast topic so screens can refresh instantly.
 * Optional: when Supabase env vars are missing (or the socket drops) polling keeps working.
 */
export function useRealtime(topic: string, event: string, onMessage: () => void) {
  const callbackRef = useRef(onMessage);
  useEffect(() => {
    callbackRef.current = onMessage;
  });

  useEffect(() => {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || typeof WebSocket === "undefined") return;
    let socket: WebSocket | null = null;
    let closed = false;
    let attempt = 0;
    let reconnectTimer = 0;
    let heartbeat = 0;

    const connect = () => {
      if (closed) return;
      try {
        const base = SUPABASE_URL.replace(/^http/, "ws").replace(/\/$/, "");
        socket = new WebSocket(
          `${base}/realtime/v1/websocket?apikey=${encodeURIComponent(SUPABASE_ANON_KEY)}&vsn=1.0.0`,
        );
      } catch {
        return;
      }
      socket.onopen = () => {
        attempt = 0;
        socket?.send(
          JSON.stringify({
            topic: `realtime:${topic}`,
            event: "phx_join",
            payload: {
              config: { broadcast: { ack: false, self: false }, presence: { key: "" } },
              access_token: SUPABASE_ANON_KEY,
            },
            ref: "1",
          }),
        );
        heartbeat = window.setInterval(() => {
          try {
            socket?.send(
              JSON.stringify({ topic: "phoenix", event: "heartbeat", payload: {}, ref: String(Date.now()) }),
            );
          } catch {
            // ignored
          }
        }, 25_000);
      };
      socket.onmessage = (message) => {
        try {
          const data = JSON.parse(String(message.data));
          if (data.event === "broadcast" && data.payload?.event === event) callbackRef.current();
        } catch {
          // ignored
        }
      };
      socket.onclose = () => {
        window.clearInterval(heartbeat);
        if (closed) return;
        attempt = Math.min(attempt + 1, 6);
        reconnectTimer = window.setTimeout(connect, 1_000 * 2 ** attempt);
      };
      socket.onerror = () => {
        try {
          socket?.close();
        } catch {
          // ignored
        }
      };
    };

    connect();
    return () => {
      closed = true;
      window.clearInterval(heartbeat);
      window.clearTimeout(reconnectTimer);
      try {
        socket?.close();
      } catch {
        // ignored
      }
    };
  }, [topic, event]);
}
