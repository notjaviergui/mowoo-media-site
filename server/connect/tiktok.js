import { ConnectError, bearer, expiresAt, form, requestJson, requireScopes, scopeList } from "./oauth.js";

// TikTok Login Kit (web) plus the Content Posting API scopes.
export const TIKTOK_SCOPES = ["user.info.basic", "video.publish", "video.upload"];

export function createTikTok({ config, fetch: fetchImpl = fetch, now = Date.now }) {
  const clientKey = config.tiktokClientKey;
  const clientSecret = config.tiktokClientSecret;

  return {
    id: "tiktok",
    label: "TikTok",
    multipleAccounts: false,
    configured: Boolean(clientKey && clientSecret),

    authorizeUrl({ state, redirectUri }) {
      const url = new URL("https://www.tiktok.com/v2/auth/authorize/");
      url.search = new URLSearchParams({
        client_key: clientKey,
        scope: TIKTOK_SCOPES.join(","),
        response_type: "code",
        redirect_uri: redirectUri,
        state,
      });
      return url.href;
    },

    async exchange({ code, redirectUri }) {
      const token = await requestJson(
        fetchImpl,
        "https://open.tiktokapis.com/v2/oauth/token/",
        form({
          client_key: clientKey,
          client_secret: clientSecret,
          code,
          grant_type: "authorization_code",
          redirect_uri: redirectUri,
        }),
        "tiktok code exchange",
      );
      // TikTok can answer 200 with { error, error_description } instead of a token.
      if (!token.access_token) throw new ConnectError("failed", `tiktok code exchange: ${typeof token.error === "string" ? token.error : "no access token"}`);
      const scopes = scopeList(token.scope);
      requireScopes(scopes, TIKTOK_SCOPES, "tiktok");

      // user.info.basic gives open_id and display_name. The @handle ("username") needs the
      // separate user.info.profile scope, so the display name stands in for it.
      const info = await requestJson(
        fetchImpl,
        "https://open.tiktokapis.com/v2/user/info/?fields=open_id,union_id,display_name,avatar_url",
        bearer(token.access_token),
        "tiktok user info",
      );
      if (info.error?.code && info.error.code !== "ok") throw new ConnectError("failed", `tiktok user info: ${info.error.code}`);
      const user = info.data?.user ?? {};
      const accountID = String(user.open_id ?? token.open_id ?? "");
      if (!accountID) throw new ConnectError("failed", "tiktok user info: no open_id");

      return {
        platform: "tiktok",
        accountID,
        username: user.username ?? user.display_name ?? "",
        accessToken: token.access_token,
        refreshToken: token.refresh_token ?? null,
        accessTokenExpiresAt: expiresAt(now, token.expires_in),
        refreshTokenExpiresAt: expiresAt(now, token.refresh_expires_in),
        scopes,
      };
    },

    // Swaps a refresh token for a new access token. TikTok can hand back a new refresh token
    // too: the caller must keep it and drop the old one.
    async refresh({ refreshToken }) {
      let token;
      try {
        token = await requestJson(
          fetchImpl,
          "https://open.tiktokapis.com/v2/oauth/token/",
          form({ client_key: clientKey, client_secret: clientSecret, grant_type: "refresh_token", refresh_token: refreshToken }),
          "tiktok refresh",
        );
      } catch (error) {
        if (error.status === 400 || error.status === 401) throw new ConnectError("expired", error.message);
        throw error;
      }
      if (!token.access_token) {
        const code = typeof token.error === "string" ? token.error : "no access token";
        throw new ConnectError(code === "invalid_grant" ? "expired" : "failed", `tiktok refresh: ${code}`);
      }
      return {
        accessToken: token.access_token,
        refreshToken: token.refresh_token ?? null,
        accessTokenExpiresAt: expiresAt(now, token.expires_in),
        refreshTokenExpiresAt: expiresAt(now, token.refresh_expires_in),
      };
    },
  };
}
