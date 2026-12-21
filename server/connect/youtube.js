import { ConnectError, bearer, expiresAt, form, requestJson, requireScopes, scopeList } from "./oauth.js";

// Google OAuth (web server flow) for the YouTube Data API.
export const YOUTUBE_SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
];

export function createYouTube({ config, fetch: fetchImpl = fetch, now = Date.now }) {
  const clientId = config.googleClientId;
  const clientSecret = config.googleClientSecret;

  return {
    id: "youtube",
    label: "YouTube",
    multipleAccounts: true,
    configured: Boolean(clientId && clientSecret),

    authorizeUrl({ state, redirectUri, another = false }) {
      const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      url.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: YOUTUBE_SCOPES.join(" "),
        // offline + consent: Google returns a refresh token every time, not only the first.
        access_type: "offline",
        prompt: another ? "select_account consent" : "consent",
        include_granted_scopes: "true",
        state,
      });
      return url.href;
    },

    async exchange({ code, redirectUri }) {
      const token = await requestJson(
        fetchImpl,
        "https://oauth2.googleapis.com/token",
        form({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
        }),
        "youtube code exchange",
      );
      if (!token.access_token) throw new ConnectError("failed", "youtube code exchange: no access token");
      // Google's consent screen lets people untick scopes one by one.
      const scopes = scopeList(token.scope);
      requireScopes(scopes, YOUTUBE_SCOPES, "youtube");

      const channels = await requestJson(
        fetchImpl,
        "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
        bearer(token.access_token),
        "youtube channel",
      );
      const channel = channels.items?.[0];
      // A Google account with no YouTube channel can't upload.
      if (!channel?.id) throw new ConnectError("no_channel", "youtube channel: this Google account has no channel");

      return {
        platform: "youtube",
        accountID: channel.id,
        username: channel.snippet?.customUrl || channel.snippet?.title || "",
        accessToken: token.access_token,
        refreshToken: token.refresh_token ?? null,
        accessTokenExpiresAt: expiresAt(now, token.expires_in),
        refreshTokenExpiresAt: expiresAt(now, token.refresh_token_expires_in),
        scopes,
      };
    },

    // Swaps the refresh token for a new access token. Google keeps the same refresh token, so
    // refreshToken comes back null ("keep yours") unless Google sends a new one.
    async refresh({ refreshToken }) {
      let token;
      try {
        token = await requestJson(
          fetchImpl,
          "https://oauth2.googleapis.com/token",
          form({ client_id: clientId, client_secret: clientSecret, grant_type: "refresh_token", refresh_token: refreshToken }),
          "youtube refresh",
        );
      } catch (error) {
        // invalid_grant: revoked, or expired (7 days while the consent screen is in Testing).
        if (error.platformCode === "invalid_grant" || error.status === 401) throw new ConnectError("expired", error.message);
        throw error;
      }
      if (!token.access_token) throw new ConnectError("failed", "youtube refresh: no access token");
      return {
        accessToken: token.access_token,
        refreshToken: token.refresh_token ?? null,
        accessTokenExpiresAt: expiresAt(now, token.expires_in),
        refreshTokenExpiresAt: expiresAt(now, token.refresh_token_expires_in),
      };
    },
  };
}
