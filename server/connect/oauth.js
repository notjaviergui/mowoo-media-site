// Shared pieces for the platform modules. Error messages carry status codes and the
// platform's error code only: never a response body, URL or token, so they're safe to log.

// A failure the page can explain. `code` goes back to the page as ?error=<code>.
export class ConnectError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const TIMEOUT_MS = 15_000;

export async function requestJson(fetchImpl, url, init, what) {
  let response;
  try {
    response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    throw new ConnectError("failed", `${what}: request failed (${error.name})`);
  }
  let body = null;
  try {
    body = await response.json();
  } catch {}
  if (!response.ok) {
    const code = body?.error?.code ?? body?.error_type ?? body?.error ?? body?.error_code ?? "unknown";
    const shown = typeof code === "string" || typeof code === "number" ? code : "error";
    const error = new ConnectError("failed", `${what}: HTTP ${response.status} (${shown})`);
    error.status = response.status;
    error.platformCode = shown;
    throw error;
  }
  if (!body || typeof body !== "object") throw new ConnectError("failed", `${what}: response wasn't JSON`);
  return body;
}

export const form = (fields) => ({
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
  body: new URLSearchParams(fields),
});

export const bearer = (token) => ({ headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });

// Scopes arrive as "a,b", "a b" or ["a", "b"].
export const scopeList = (value) =>
  (Array.isArray(value) ? value : String(value ?? "").split(/[\s,]+/)).map((s) => String(s).trim()).filter(Boolean);

// The person can untick permissions on the consent screen. Without the posting ones the
// connection is useless, so it's refused with a clear message instead of stored.
export function requireScopes(granted, required, platform) {
  if (!granted.length) return; // Some responses omit scopes; the first API call will tell.
  const missing = required.filter((scope) => !granted.includes(scope));
  if (missing.length) throw new ConnectError("missing_permission", `${platform}: missing ${missing.join(", ")}`);
}

export const expiresAt = (now, seconds) => (Number(seconds) > 0 ? now() + Number(seconds) * 1000 : null);
