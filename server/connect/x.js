import { createHash, createHmac } from "node:crypto";
import { ConnectError, bearer, expiresAt, form, requestJson, requireScopes, scopeList } from "./oauth.js";

// X OAuth 2.0 with PKCE, as a confidential client ("Web App" in the X developer console).
export const X_SCOPES = ["tweet.read", "tweet.write", "users.read", "media", "offline.access"];

const TOKEN_URL = "https://api.x.com/2/oauth2/token";

export function createX({ config, fetch: fetchImpl = fetch, now = Date.now }) {
  const clientId = config.xClientId;
  const clientSecret = config.xClientSecret;

  // Made from the link's state and our secret, so it never has to be stored and nobody else can work it out.
  const verifierFor = (state) => createHmac("sha256", clientSecret).update(state).digest("base64url");

  const tokenRequest = (fields) => {
    const init = form({ client_id: clientId, ...fields });
    init.headers.Authorization = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`;
    return init;
  };

  return {
    id: "x",
    label: "X",
    multipleAccounts: false,
    configured: Boolean(clientId && clientSecret),

    authorizeUrl({ state, redirectUri }) {
      const url = new URL("https://x.com/i/oauth2/authorize");
      url.search = new URLSearchParams({
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: X_SCOPES.join(" "),
        state,
        code_challenge: createHash("sha256").update(verifierFor(state)).digest("base64url"),
        code_challenge_method: "S256",
      });
      return url.href;
    },

    async exchange({ code, redirectUri, state }) {
      const token = await requestJson(
        fetchImpl,
        TOKEN_URL,
        tokenRequest({ code, grant_type: "authorization_code", redirect_uri: redirectUri, code_verifier: verifierFor(state) }),
        "x code exchange",
      );
      if (!token.access_token) throw new ConnectError("failed", "x code exchange: no access token");
      // "media.write" is the older name of "media".
      const scopes = scopeList(token.scope);
      requireScopes(scopes.map((s) => (s === "media.write" ? "media" : s)), X_SCOPES, "x");
      // The access token lasts 2 hours, so without a refresh token the connection is useless.
      if (!token.refresh_token) throw new ConnectError("failed", "x code exchange: no refresh token");

      const me = await requestJson(fetchImpl, "https://api.x.com/2/users/me", bearer(token.access_token), "x user info");
      if (!me.data?.id) throw new ConnectError("failed", "x user info: no id");

      return {
        platform: "x",
        accountID: String(me.data.id),
        username: me.data.username ?? "",
        accessToken: token.access_token,
        refreshToken: token.refresh_token,
        accessTokenExpiresAt: expiresAt(now, token.expires_in),
        refreshTokenExpiresAt: null,
        scopes,
      };
    },

    // Swaps the refresh token for a new access token. X's docs don't say whether the refresh token
    // changes too, so the caller must keep the new one whenever it gets one.
    async refresh({ refreshToken }) {
      let token;
      try {
        token = await requestJson(fetchImpl, TOKEN_URL, tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken }), "x refresh");
      } catch (error) {
        // A 401 is about our own keys, so it doesn't mean the client has to connect again.
        if (["invalid_request", "invalid_grant"].includes(error.platformCode)) throw new ConnectError("expired", error.message);
        throw error;
      }
      if (!token.access_token) throw new ConnectError("failed", "x refresh: no access token");
      return {
        accessToken: token.access_token,
        refreshToken: token.refresh_token ?? null,
        accessTokenExpiresAt: expiresAt(now, token.expires_in),
        refreshTokenExpiresAt: null,
      };
    },
  };
}
