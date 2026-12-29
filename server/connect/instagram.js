import { ConnectError, bearer, expiresAt, requestJson, requireScopes } from "./oauth.js";

// Instagram through Facebook Login for Business: the client signs in with Facebook, picks the
// Page(s) their Instagram professional (business or creator) account is linked to, and we
// post with that sign-in on graph.facebook.com. The permissions come from the login
// configuration in the Meta app (META_LOGIN_CONFIG_ID), not from a scope parameter.
export const INSTAGRAM_SCOPES = ["instagram_basic", "instagram_content_publish", "pages_show_list", "pages_read_engagement"];

const GRAPH_VERSION = "v26.0";
const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;
// A long-lived user token lasts about 60 days; Meta doesn't always say.
const LONG_LIVED_SECONDS = 60 * 24 * 60 * 60;

export function createInstagram({ config, fetch: fetchImpl = fetch, now = Date.now }) {
  const appId = config.metaAppId;
  const appSecret = config.metaAppSecret;
  const configId = config.metaLoginConfigId;

  const tokenUrl = (params) => {
    const url = new URL(`${GRAPH}/oauth/access_token`);
    url.search = new URLSearchParams({ client_id: appId, client_secret: appSecret, ...params });
    return url;
  };
  const read = (url, what) => requestJson(fetchImpl, url, { headers: { Accept: "application/json" } }, what);

  return {
    id: "instagram",
    label: "Instagram",
    multipleAccounts: true,
    configured: Boolean(appId && appSecret && configId),

    authorizeUrl({ state, redirectUri, another = false }) {
      const url = new URL(`https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth`);
      url.search = new URLSearchParams({
        client_id: appId,
        config_id: configId,
        redirect_uri: redirectUri,
        response_type: "code",
        state,
      });
      // "Add another account": ask again, so they can choose other Pages.
      if (another) url.searchParams.set("auth_type", "rerequest");
      return url.href;
    },

    // One sign-in can cover several Pages, so this returns one entry per Instagram account.
    async exchange({ code, redirectUri }) {
      const short = await read(tokenUrl({ redirect_uri: redirectUri, code: String(code) }), "instagram code exchange");
      if (!short.access_token) throw new ConnectError("failed", "instagram code exchange: no access token");

      const long = await read(
        tokenUrl({ grant_type: "fb_exchange_token", fb_exchange_token: short.access_token }),
        "instagram long-lived token",
      );
      if (!long.access_token) throw new ConnectError("failed", "instagram long-lived token: no access token");
      const token = long.access_token;

      const permissions = await requestJson(fetchImpl, `${GRAPH}/me/permissions`, bearer(token), "instagram permissions");
      const scopes = (permissions.data ?? []).filter((p) => p.status === "granted").map((p) => p.permission);
      requireScopes(scopes, INSTAGRAM_SCOPES, "instagram");

      const pagesUrl = new URL(`${GRAPH}/me/accounts`);
      pagesUrl.search = new URLSearchParams({ fields: "name,instagram_business_account{id,username}", limit: "100" });
      const pages = await requestJson(fetchImpl, pagesUrl, bearer(token), "instagram pages");
      const found = (pages.data ?? []).map((page) => page.instagram_business_account).filter((ig) => ig?.id);
      if (!found.length) throw new ConnectError("no_instagram_account", "instagram: no Instagram account linked to the chosen Pages");

      return found.map((ig) => ({
        platform: "instagram",
        accountID: String(ig.id),
        username: ig.username ?? "",
        accessToken: token,
        refreshToken: null,
        accessTokenExpiresAt: expiresAt(now, long.expires_in ?? LONG_LIVED_SECONDS),
        refreshTokenExpiresAt: null,
        scopes,
      }));
    },
  };
}
