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

  // The Instagram accounts this sign-in can post to. /me/accounts can leave out Pages held in
  // a business portfolio, so the Pages and accounts named in the token's grant are read too.
  async function instagramAccounts(token) {
    const pagesUrl = new URL(`${GRAPH}/me/accounts`);
    pagesUrl.search = new URLSearchParams({ fields: "name,instagram_business_account{id,username}", limit: "100" });
    const pages = (await requestJson(fetchImpl, pagesUrl, bearer(token), "instagram pages")).data ?? [];

    // A lookup that fails only loses that one source.
    const attempt = (promise) => promise.catch(() => null);
    const debugUrl = new URL(`${GRAPH}/debug_token`);
    debugUrl.search = new URLSearchParams({ input_token: token, access_token: `${appId}|${appSecret}` });
    const grant = (await attempt(read(debugUrl, "instagram grant")))?.data?.granular_scopes ?? [];
    const targets = (scope) => grant.find((entry) => entry.scope === scope)?.target_ids?.map(String) ?? [];
    const node = (id, fields) =>
      attempt(requestJson(fetchImpl, `${GRAPH}/${encodeURIComponent(id)}?fields=${fields}`, bearer(token), "instagram node"));

    const found = new Map();
    const add = (ig) => ig?.id && found.set(String(ig.id), ig);
    pages.forEach((page) => add(page.instagram_business_account));
    const pageIDs = targets("pages_show_list");
    if (!found.size) {
      const granted = await Promise.all(pageIDs.map((id) => node(id, "instagram_business_account{id,username}")));
      granted.forEach((page) => add(page?.instagram_business_account));
    }

    // Empty means "all current and future accounts" (or an unreadable grant): keep what the Pages showed.
    const ticked = targets("instagram_content_publish");
    const missing = ticked.filter((id) => !found.has(id));
    (await Promise.all(missing.map((id) => node(id, "id,username")))).forEach(add);
    if (ticked.length) for (const id of found.keys()) if (!ticked.includes(id)) found.delete(id);

    if (!found.size) {
      throw new ConnectError(
        "no_instagram_account",
        `instagram: no account found (${pages.length} Pages listed, ${pageIDs.length} Pages and ${ticked.length} Instagram accounts in the grant)`,
      );
    }
    return [...found.values()];
  }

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

      const found = await instagramAccounts(token);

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
