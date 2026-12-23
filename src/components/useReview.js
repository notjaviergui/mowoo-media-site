import { useCallback, useEffect, useRef, useState } from "react";
import { site } from "../config/site";
import { applyOutbox, loadOutbox, outboxRequest, outboxResult, retryDelay, reviewInfoUrl, saveOutbox } from "../lib/review.mjs";

const newId = () =>
  crypto.randomUUID?.() ??
  "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));

// Loads the link and sends what the client says, one thing at a time and in order, until each arrives.
export function useReview(state) {
  const [info, setInfo] = useState(null);
  const [status, setStatus] = useState(!site.apiBase ? "unavailable" : state ? "loading" : "missing");
  const [outbox, setOutbox] = useState(() => (state ? loadOutbox(localStorage, state) : []));
  const [stuck, setStuck] = useState(false);
  const [refused, setRefused] = useState(0);
  const loadedAt = useRef(0);

  const load = useCallback(async () => {
    try {
      // The server can take a while to wake up, so be patient.
      const response = await fetch(reviewInfoUrl(site.apiBase, state), { signal: AbortSignal.timeout(75_000) });
      if (response.status === 404 || response.status === 410) return setStatus((await response.json()).error ?? "missing");
      if (!response.ok) throw new Error();
      loadedAt.current = Date.now();
      setInfo(await response.json());
      setStatus("ready");
    } catch {
      setStatus((s) => (s === "loading" ? "load" : s)); // keep showing the videos if they were already here
    }
  }, [state]);

  useEffect(() => {
    if (status === "loading") load();
  }, [status, load]);

  // The videos' addresses stop working after a few hours: get new ones when the page comes back.
  const refresh = useCallback(() => {
    if (Date.now() - loadedAt.current > 60_000) load();
  }, [load]);
  useEffect(() => {
    if (status !== "ready") return;
    const back = () => document.visibilityState === "visible" && Date.now() - loadedAt.current > 3_600_000 && load();
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [status, load]);

  useEffect(() => {
    if (state) saveOutbox(localStorage, state, outbox);
  }, [state, outbox]);

  const first = status === "ready" ? outbox[0] : undefined;
  useEffect(() => {
    if (!first) return setStuck(false);
    let live = true;
    let timer = 0;
    let tries = 0;
    let sending = false;
    const send = async () => {
      if (sending) return;
      sending = true;
      clearTimeout(timer);
      const [url, options] = outboxRequest(site.apiBase, state, first);
      const code = await fetch(url, { ...options, signal: AbortSignal.timeout(75_000) }).then((r) => r.status, () => 0);
      sending = false;
      if (!live) return;
      const result = outboxResult(code);
      if (result === "closed") return load().then(() => live && setStatus((s) => (s === "ready" ? "missing" : s)));
      if (result === "again") {
        setStuck(true);
        timer = setTimeout(send, retryDelay(tries++));
        return;
      }
      if (result === "sent") {
        setInfo((now) => now && { ...now, feedback: applyOutbox(now.feedback, [first]).map(({ sending: _, ...item }) => item) });
      } else setRefused((n) => n + 1);
      setOutbox((list) => list.slice(1));
    };
    send();
    window.addEventListener("online", send);
    return () => {
      live = false;
      clearTimeout(timer);
      window.removeEventListener("online", send);
    };
  }, [first, state, load]);

  const say = useCallback((item) => {
    const id = newId();
    setRefused(0);
    setOutbox((list) => [...list, { op: "say", item: { atSec: null, text: "", ...item, id, createdAt: new Date().toISOString() } }]);
    return id;
  }, []);
  const withdraw = useCallback((ids) => setOutbox((list) => [...list, ...ids.map((id) => ({ op: "withdraw", id }))]), []);

  return {
    info,
    status,
    retry: () => setStatus("loading"),
    refresh,
    feedback: applyOutbox(info?.feedback, outbox),
    unsent: stuck ? outbox.length : 0,
    lost: status !== "ready" && status !== "loading" && outbox.length > 0,
    refused,
    say,
    withdraw,
  };
}
