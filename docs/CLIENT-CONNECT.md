# Client connect links

MOOWO Studio sends a client one link. The client opens it on their phone, signs in to Instagram, TikTok and/or YouTube on each platform's own page, and MOOWO Studio can then post their approved videos.

```
MOOWO Studio ──POST /connect/links──▶ server ──▶ { state, url }
client's phone ──▶ https://moowomedia.com/connect?l=<state>       (src/pages/Connect.jsx)
   tap "Connect Instagram" ──▶ server /connect/instagram/start?l=<state>
                          ──▶ instagram.com sign-in and consent
                          ──▶ server /connect/instagram/callback?code=…&state=<state>
                               (swaps the code for tokens at once, stores them on the link)
                          ──▶ moowomedia.com/connect?l=<state>&done=instagram   (or &error=…)
MOOWO Studio ──GET /connect/links/<state>──▶ tokens, handed over once, then deleted from the server
```

The code is in `server/connect/` (`index.js` routes, `store.js`, one module per platform) and the page is `src/pages/Connect.jsx`. Tests: `server/tests/connect.test.mjs` and `tests/connect.test.mjs`.

## Where the server runs

The OAuth callbacks need the API server in `server/` at a **public, fixed HTTPS address**. GitHub Pages only serves the static site, so the callbacks can't go there.

- The server's public address is `PUBLIC_BASE_URL` (read in `server/agent/config.js` by `loadConfig`, with any trailing `/` removed). Today it's the Render service **`https://moowo-mia.onrender.com`** (see `docs/INTEGRATIONS.md`). Every redirect URI below is built from it: `<PUBLIC_BASE_URL>/connect/<platform>/callback`.
- If the server moves (for example to `https://agent.moowomedia.com`), change `PUBLIC_BASE_URL` **and** the redirect URI in all three developer portals at the same time. Each platform rejects a redirect URI that doesn't match exactly.
- **Persistent disk needed.** Links and not-yet-collected tokens are kept in a JSON file (`CONNECT_STORE_PATH`). Render's free plan has no persistent disk: the file is wiped on every deploy, restart and spin-down, so links stop working. Use a paid Render instance with a disk (for example mounted at `/var/data`) and set `CONNECT_STORE_PATH=/var/data/connect-links.json`. The file is written with owner-only permissions (`0600`).
- On the free plan the server also sleeps when idle. The page waits up to 60 seconds for the first answer, but the client may see "Loading your link…" for a while.
- The site finds the server through the Actions variable `VITE_API_BASE_URL` (already used for Mia). It must be set for `/connect` to work. The server answers the page only from `ALLOWED_ORIGINS` (it includes `https://moowomedia.com` by default).

## Server settings

Set these on the host, next to the existing ones in `server/.env.example`. None of them may be a `VITE_` variable.

| Variable | What it is |
| --- | --- |
| `STUDIO_CONNECT_KEY` | Long random secret shared with MOOWO Studio, for example `openssl rand -base64 32`. Without it, creating and collecting links is off (503). |
| `PUBLIC_BASE_URL` | The server's public HTTPS address (already set for Twilio). |
| `CONNECT_STORE_PATH` | JSON file for links and tokens. Default `server/data/connect-links.json` (ignored by Git). Put it on a persistent disk. |
| `CONNECT_PAGE_URL` | The page clients use. Default `https://moowomedia.com/connect`. |
| `CONNECT_LINK_DAYS` | How long a link works. Default `14`. |
| `META_IG_APP_ID`, `META_IG_APP_SECRET` | Instagram app ID and secret: the **Instagram** ones from "API setup with Instagram login", not the Meta app's own ID. |
| `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` | TikTok app's client key and secret. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth client (type "Web application"). |

A platform without its credentials sends clients back to the page with "We can't connect … just yet". `GET /healthz` shows `connect: true` once the key and public URL are set.

## Redirect URIs to register

With today's server (`PUBLIC_BASE_URL=https://moowo-mia.onrender.com`):

| Platform | Where | Redirect URI |
| --- | --- | --- |
| Instagram | Meta for Developers → your app → Instagram → API setup with Instagram login → Set up Instagram business login → **OAuth redirect URIs** | `https://moowo-mia.onrender.com/connect/instagram/callback` |
| TikTok | TikTok for Developers → your app → Login Kit → **Web** → Redirect URI | `https://moowo-mia.onrender.com/connect/tiktok/callback` |
| YouTube | Google Cloud console → APIs & Services → Credentials → your OAuth client (Web application) → **Authorized redirect URIs** | `https://moowo-mia.onrender.com/connect/youtube/callback` |

Scopes the server asks for:

- **Instagram** (Instagram API with Instagram Login): `instagram_business_basic`, `instagram_business_content_publish`. The client needs a business or creator account. Until App Review grants Advanced Access, only people added under App roles → Instagram testers can connect.
- **TikTok**: `user.info.basic`, `video.publish`, `video.upload` (add the Login Kit and Content Posting API products). Until the app passes TikTok's audit, only test users can connect and posts are private. `user.info.basic` doesn't include the @handle, so the display name is stored as the username (add `user.info.profile` later if the handle is needed).
- **YouTube**: `youtube.upload`, `youtube.readonly`, with `access_type=offline` and `prompt=consent` so a refresh token always comes back. Enable YouTube Data API v3. While the consent screen is in **Testing**, only listed test users can connect and **refresh tokens expire after 7 days**. Publish and verify the app for lasting connections. Uploads from an unaudited API project are private.

If someone unticks a posting permission on a consent screen, the connection is refused and the page asks them to try again with every permission switched on.

## API for MOOWO Studio

Studio sends the key as `Authorization: Bearer <STUDIO_CONNECT_KEY>` (or `X-Studio-Key: <key>`). After 20 wrong keys in an hour from one address, the server answers 429.

### Create a link: `POST /connect/links`

```json
{ "clientName": "Luna Café", "platforms": ["instagram", "tiktok", "youtube"] }
```

Answers `201`:

```json
{
  "state": "43-character random id",
  "url": "https://moowomedia.com/connect?l=<state>",
  "clientName": "Luna Café",
  "platforms": ["instagram", "tiktok", "youtube"],
  "expiresAt": "2027-01-03T12:00:00.000Z"
}
```

`clientName` is 1–80 characters. `platforms` lists one or more of `instagram`, `tiktok` and `youtube`. Anything else gets `400`.

### Collect tokens: `GET /connect/links/<state>`

```json
{
  "state": "…",
  "clientName": "Luna Café",
  "platforms": ["instagram", "tiktok", "youtube"],
  "expiresAt": "2027-01-03T12:00:00.000Z",
  "accounts": [
    {
      "platform": "instagram",
      "accountID": "17841400000000000",
      "username": "lunacafe",
      "accessToken": "…",
      "refreshToken": null,
      "accessTokenExpiresAt": "2027-02-18T12:00:00.000Z",
      "refreshTokenExpiresAt": null,
      "scopes": ["instagram_business_basic", "instagram_business_content_publish"],
      "connectedAt": "2026-12-20T12:00:00.000Z"
    }
  ],
  "waitingFor": ["tiktok", "youtube"]
}
```

- `accounts` holds only accounts **not collected before**. Their tokens are deleted from the server as they're returned, so save them first. Ask again later to pick up platforms in `waitingFor`, or extra Instagram accounts.
- Several Instagram (and YouTube) accounts can be connected through one link. Reconnecting the same account replaces its tokens.
- `404` means the link doesn't exist or expired.
- Token details: Instagram gives a 60-day long-lived token, refreshed with `GET https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token`, with no refresh token. TikTok's access token lasts 24 hours with a 365-day refresh token. Google's access token lasts 1 hour with a refresh token. `accountID` is the Instagram professional account `user_id`, the TikTok `open_id` and the YouTube channel id.

### Renew a TikTok or YouTube sign-in: `POST /connect/refresh`

TikTok and Google tokens were issued to this server's apps, so only this server's secrets can refresh them. Studio
sends the refresh token it holds; nothing is stored here.

```json
{ "platform": "tiktok", "refreshToken": "…" }
```

Answers `200` with `{ platform, accessToken, refreshToken, accessTokenExpiresAt, refreshTokenExpiresAt }`.
`refreshToken` is the new one when the platform rotated it (TikTok can), or `null`: keep the one you have (Google).
`410 {"error":"expired"}` means the sign-in was revoked or expired and the client has to connect again (Google refresh
tokens last 7 days while the consent screen is in Testing). `502` is any other failure, `503` a platform without its
credentials, `400` a bad request. Instagram isn't accepted here: Studio renews Instagram tokens with Instagram directly.

### Public routes (used by the page)

- `GET /connect/link-info/<state>`: client name, platforms, expiry, and connected accounts (platform, username and time only, never tokens or ids).
- `GET /connect/<platform>/start?l=<state>[&another=1]`: sends the client to the platform's sign-in. `another=1` asks Instagram to show its login again, and Google to show its account picker.
- `GET /connect/<platform>/callback`: the redirect URI above.

On the way back the page gets `&done=<platform>`, or `&error=<code>&platform=<platform>` with one of these codes: `expired`, `denied`, `missing_permission`, `no_channel`, `not_configured`, `not_requested` or `failed`.

## Security notes

- The link `state` is 32 random bytes (`crypto.randomBytes`), checked for shape before any lookup, and doubles as the OAuth `state`. A callback whose state isn't a live link that asked for that platform is turned away before its code is used.
- Codes are swapped for tokens straight away, server-side, with the app secrets from the environment. Tokens never reach the browser.
- Logs show the first 6 characters of a link, the platform and the username. They never show tokens, codes or platform response bodies.
- Every `/connect` response is `Cache-Control: no-store`, and the page tells search engines not to index it.
- Expired links (and any tokens on them) are deleted from the file whenever the store is read or written.
