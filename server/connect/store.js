import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export const LINK_TTL_MS = 14 * 24 * 60 * 60 * 1000;

// 32 random bytes, base64url: 43 characters nobody can guess.
export const newState = () => randomBytes(32).toString("base64url");
export const isState = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
// For logs: enough to tell links apart, never enough to use one.
export const shortState = (state) => `${String(state).slice(0, 6)}…`;

const iso = (ms) => (ms ? new Date(ms).toISOString() : null);

// Connect links and the accounts connected through them, kept in one small JSON file
// (or only in memory without a path). Writes are atomic: a temp file, then a rename.
// Expired links are dropped whenever the store is read or written.
export function createLinkStore({ path = "", ttlMs = LINK_TTL_MS, now = Date.now, log = console } = {}) {
  let links = {};

  if (path) {
    try {
      links = JSON.parse(readFileSync(path, "utf8")).links ?? {};
    } catch (error) {
      if (error.code !== "ENOENT") log.warn?.(`[connect] couldn't read the link store, starting empty: ${error.message}`);
    }
  }

  const save = () => {
    if (!path) return;
    mkdirSync(dirname(path), { recursive: true });
    const temp = `${path}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify({ links }), { mode: 0o600 });
    renameSync(temp, path);
  };

  const prune = () => {
    let removed = 0;
    for (const [state, link] of Object.entries(links)) {
      if (link.expiresAt <= now()) {
        delete links[state];
        removed += 1;
      }
    }
    return removed;
  };

  const find = (state) => {
    if (!isState(state)) return null;
    if (prune()) save();
    return links[state] ?? null;
  };

  if (prune()) save();

  return {
    create({ clientName, platforms }) {
      prune();
      const state = newState();
      const createdAt = now();
      links[state] = { state, clientName, platforms, createdAt, expiresAt: createdAt + ttlMs, accounts: [] };
      save();
      return links[state];
    },

    get: find,

    // What the public page may see: no tokens, no account ids.
    publicInfo(state) {
      const link = find(state);
      if (!link) return null;
      return {
        clientName: link.clientName,
        platforms: link.platforms,
        expiresAt: iso(link.expiresAt),
        accounts: link.accounts.map(({ platform, username, connectedAt }) => ({
          platform,
          username,
          connectedAt: iso(connectedAt),
        })),
      };
    },

    // Reconnecting the same account replaces its tokens; a different account is added.
    addAccount(state, account) {
      const link = find(state);
      if (!link) return null;
      const entry = { ...account, connectedAt: now() };
      const index = link.accounts.findIndex((a) => a.platform === account.platform && a.accountID === account.accountID);
      if (index === -1) link.accounts.push(entry);
      else link.accounts[index] = entry;
      save();
      return entry;
    },

    // Hands over the accounts whose tokens haven't been collected yet, then deletes those
    // tokens. The account stays listed (without tokens) so the page still shows it connected.
    collect(state) {
      const link = find(state);
      if (!link) return null;
      const ready = link.accounts.filter((a) => a.accessToken);
      const accounts = ready.map((a) => ({
        platform: a.platform,
        accountID: a.accountID,
        username: a.username,
        accessToken: a.accessToken,
        refreshToken: a.refreshToken ?? null,
        accessTokenExpiresAt: iso(a.accessTokenExpiresAt),
        refreshTokenExpiresAt: iso(a.refreshTokenExpiresAt),
        scopes: a.scopes ?? [],
        connectedAt: iso(a.connectedAt),
      }));
      for (const account of ready) {
        delete account.accessToken;
        delete account.refreshToken;
        account.collectedAt = now();
      }
      if (ready.length) save();
      const connected = new Set(link.accounts.map((a) => a.platform));
      return {
        state,
        clientName: link.clientName,
        platforms: link.platforms,
        expiresAt: iso(link.expiresAt),
        accounts,
        waitingFor: link.platforms.filter((p) => !connected.has(p)),
      };
    },

    prune() {
      const removed = prune();
      if (removed) save();
      return removed;
    },

    get size() {
      prune();
      return Object.keys(links).length;
    },
  };
}
