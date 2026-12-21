import { ConnectError, expiresAt, form, requestJson, requireScopes, scopeList } from "./oauth.js";

// Instagram API with Instagram Login: the client signs in to their Instagram professional
// (business or creator) account. No Facebook Page needed.
export const INSTAGRAM_SCOPES = ["instagram_business_basic", "instagram_business_content_publish"];

export function createInstagram({ config, fetch: fetchImpl = fetch, now = Date.now }) {
  const appId = config.metaIgAppId;
  const appSecret = config.metaIgAppSecret;

  return {
    id: "instagram",
    label: "Instagram",
    multipleAccounts: true,
    configured: Boolean(appId && appSecret),

    authorizeUrl({ state, redirectUri, another = false }) {
      const url = new URL("https://www.instagram.com/oauth/authorize");
      url.search = new URLSearchParams({
        client_id: appId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: INSTAGRAM_SCOPES.join(","),
        state,
      });
      // "Add another account": ask Instagram to show its login again instead of reusing
      // the account the browser is already signed in to.
      if (another) url.searchParams.set("force_reauth", "true");
      return url.href;
    },

    async exchange({ code, redirectUri }) {
      // Instagram appends "#_" to the redirect; browsers keep it out of the query, but be safe.
      const cleanCode = String(code).replace(/#_$/, "");
      const short = await requestJson(
        fetchImpl,
        "https://api.instagram.com/oauth/access_token",
        form({
          client_id: appId,
          client_secret: appSecret,
          grant_type: "authorization_code",
          redirect_uri: redirectUri,
          code: cleanCode,
        }),
        "instagram code exchange",
      );
      // Newer responses wrap the result in data[]; older ones don't.
      const granted = Array.isArray(short.data) ? short.data[0] ?? {} : short;
      if (!granted.access_token) throw new ConnectError("failed", "instagram code exchange: no access token");
      const scopes = scopeList(granted.permissions);
      requireScopes(scopes, INSTAGRAM_SCOPES, "instagram");

      // Short-lived (1 hour) → long-lived (60 days, refreshable with ig_refresh_token).
      const longUrl = new URL("https://graph.instagram.com/access_token");
      longUrl.search = new URLSearchParams({
        grant_type: "ig_exchange_token",
        client_secret: appSecret,
        access_token: granted.access_token,
      });
      const long = await requestJson(fetchImpl, longUrl, { headers: { Accept: "application/json" } }, "instagram long-lived token");
      if (!long.access_token) throw new ConnectError("failed", "instagram long-lived token: no access token");

      const meUrl = new URL("https://graph.instagram.com/me");
      meUrl.search = new URLSearchParams({ fields: "user_id,username", access_token: long.access_token });
      const me = await requestJson(fetchImpl, meUrl, { headers: { Accept: "application/json" } }, "instagram profile");
      // user_id is the professional account id the publishing API uses.
      const accountID = String(me.user_id ?? granted.user_id ?? me.id ?? "");
      if (!accountID) throw new ConnectError("failed", "instagram profile: no account id");

      return {
        platform: "instagram",
        accountID,
        username: me.username ?? "",
        accessToken: long.access_token,
        refreshToken: null,
        accessTokenExpiresAt: expiresAt(now, long.expires_in),
        refreshTokenExpiresAt: null,
        scopes,
      };
    },
  };
}
