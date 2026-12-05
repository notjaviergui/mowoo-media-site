import { useCallback, useEffect, useRef, useState } from "react";
import { applyLiveEvent, describeError, startMiaCall } from "../lib/miaLive.mjs";

// React state for the in-browser voice demo: idle → connecting → live → ended (or error).
export function useMiaLive(apiBase) {
  const [status, setStatus] = useState("idle");
  const [turns, setTurns] = useState([]);
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState(null);
  const stopRef = useRef(null);
  const cancelled = useRef(false);
  const busy = useRef(false);

  const start = useCallback(async () => {
    if (busy.current || !apiBase) return;
    busy.current = true;
    cancelled.current = false;
    setTurns([]);
    setError(null);
    try {
      const stop = await startMiaCall({
        apiBase,
        onStatus: (next) => {
          if (next === "ended") {
            stopRef.current = null;
            busy.current = false;
          }
          if (!cancelled.current || next === "ended") setStatus(next);
        },
        onEvent: (event) => setTurns((current) => applyLiveEvent(current, event)),
        onSpeaking: setSpeaking,
      });
      if (cancelled.current) stop();
      else stopRef.current = stop;
    } catch (failure) {
      busy.current = false;
      if (cancelled.current) setStatus("ended");
      else {
        setError(describeError(failure));
        setStatus("error");
      }
    }
  }, [apiBase]);

  const stop = useCallback(() => {
    cancelled.current = true;
    if (stopRef.current) stopRef.current();
    else setStatus((current) => (current === "connecting" ? "ended" : current));
  }, []);

  const reset = useCallback(() => {
    stop();
    setStatus("idle");
    setTurns([]);
    setError(null);
  }, [stop]);

  useEffect(
    () => () => {
      cancelled.current = true;
      stopRef.current?.();
    },
    [],
  );

  return { status, turns, speaking, error, start, stop, reset };
}
