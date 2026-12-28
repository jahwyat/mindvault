// WebSocket connection to a co-op room, with automatic reconnect.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientMessage, RoomState, ServerMessage } from "../../shared/coop.ts";
import { getCreds } from "./api.ts";
import { SERVER } from "./native.ts";

export interface RoomConnection {
  state: RoomState | null;
  /** Server clock minus local clock, in ms. */
  offset: number;
  status: "connecting" | "open" | "reconnecting" | "closed";
  fatal: string | null;
  lastError: { message: string; at: number } | null;
  send: (msg: ClientMessage) => void;
}

export function useRoom(code: string): RoomConnection {
  const [state, setState] = useState<RoomState | null>(null);
  const [offset, setOffset] = useState(0);
  const [status, setStatus] = useState<RoomConnection["status"]>("connecting");
  const [fatal, setFatal] = useState<string | null>(null);
  const [lastError, setLastError] = useState<RoomConnection["lastError"]>(null);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let stopped = false;
    let attempt = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      const creds = getCreds();
      if (!creds) return setFatal("no profile on this device");
      const ws = new WebSocket(`${(SERVER || location.origin).replace(/^http/, "ws")}/api/ws`);
      wsRef.current = ws;
      ws.onopen = () => {
        attempt = 0;
        setStatus("open");
        ws.send(JSON.stringify({ type: "hello", id: creds.id, token: creds.token, room: code } satisfies ClientMessage));
      };
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data) as ServerMessage;
        if (msg.type === "state") {
          setOffset(msg.state.serverNow - Date.now());
          setState(msg.state);
        } else if (msg.fatal) {
          stopped = true;
          setFatal(msg.message);
          ws.close();
        } else setLastError({ message: msg.message, at: Date.now() });
      };
      ws.onclose = () => {
        if (stopped) return setStatus("closed");
        setStatus("reconnecting");
        retry = setTimeout(connect, Math.min(10_000, 1000 * 2 ** attempt++));
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      wsRef.current?.close();
    };
  }, [code]);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }, []);

  return { state, offset, status, fatal, lastError, send };
}
