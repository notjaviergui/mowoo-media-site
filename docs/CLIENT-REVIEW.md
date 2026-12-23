# Client review links

MOOWO Studio sends a client one link with a grid of their videos. The client watches them, writes notes at a moment, and approves. MOOWO Studio collects what they said.

```
MOOWO Studio ──POST /review/links──▶ server ──▶ { state, url, uploads }        (a draft: nobody can open it yet)
MOOWO Studio ──PUT each small copy and poster──▶ private R2 bucket            (signed addresses, straight from the Mac)
MOOWO Studio ──POST /review/links/<state>/activate──▶ the link works; the client's previous one stops
client's phone ──▶ https://moowomedia.com/review?l=<state>                    (src/pages/Review.jsx)
MOOWO Studio ──GET /review/links/<state>/feedback──▶ notes and approvals ──confirm──▶ not sent again
```

The code is in `server/review/` (`index.js` routes, `store.js` links and notes, `r2.js` storage). Tests: `server/tests/review.test.mjs` and `tests/review.test.mjs`.

## Rules

- **One link per client.** A new link goes live only when every upload is in. Then the old link stops and its videos are deleted. If an upload fails, the old link keeps working.
- **Nothing is lost.** Notes on a replaced, stopped or expired link wait 14 days for Studio to collect them.
- **Nothing is doubled.** Each note's id is made on the client's phone, so sending it again changes nothing. A note is a file that's never edited; taking it back and confirming it add files beside it.
- **Nothing is posted.** Approving only tells Studio.

## Setting it up

1. In Cloudflare, make an R2 bucket and leave public access **off**. No CORS rule is needed: the page only plays videos, and Studio uploads from the Mac.
2. Make an R2 API token with **Object Read & Write** on that bucket only.
3. Set these on the server (Render → `moowo-mia` → Environment), then let it restart:

| Variable | What it is |
| --- | --- |
| `STUDIO_CONNECT_KEY` | The key MOOWO Studio already uses for connect links. |
| `R2_ACCOUNT_ID` | Cloudflare account ID. |
| `R2_BUCKET` | The bucket's name. |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | The API token's key pair. |
| `R2_ENDPOINT` | Only for a bucket with a jurisdiction, such as `https://<account id>.eu.r2.cloudflarestorage.com`. |
| `REVIEW_PAGE_URL` | Default `https://moowomedia.com/review`. |
| `REVIEW_LINK_DAYS` | How long a link works. Default `14`. |

`GET /healthz` shows `review: true` once the key and all the R2 settings are there (it doesn't test them).

The server deletes expired files each time a link is made. As a safety net, add a lifecycle rule to the bucket that deletes objects after 60 days.

## API for MOOWO Studio

`Authorization: Bearer <STUDIO_CONNECT_KEY>`, as for connect links.

| Request | Does |
| --- | --- |
| `POST /review/links` `{clientID, clientName, videos: [{id, title, durationSec, width, height, videoBytes, posterBytes}]}` | Makes a draft. Answers `201 {state, url, expiresAt, uploads: [{id, videoURL, posterURL}]}`. Upload with `PUT`, `Content-Type: video/mp4` and `image/jpeg`. 1 to 40 videos. |
| `POST /review/links/<state>/activate` | Checks every upload's size and puts the link live. `409` if something's missing. Safe to repeat. |
| `GET /review/links/<state>/feedback` | `{state, status, expiresAt, items: [{id, videoID, kind, atSec, text, createdAt, withdrawn}]}`: what hasn't been confirmed. `kind` is `note` or `approve`. `atSec` is null for the whole video. `withdrawn` means the client took it back. `status` is `active`, `replaced`, `stopped` or `expired`. |
| `POST /review/links/<state>/feedback/confirm` `{items: [{id, withdrawn}]}` | Studio has saved these, as it saw them. |
| `DELETE /review/links/<state>` | Stops the link and deletes its videos. A draft disappears completely. |

`404` means no such link. `502` means R2 didn't answer; the reason is in the server's log.

## Public routes (used by the page)

- `GET /review/link-info/<state>`: the client's name, the videos with addresses that work for 6 hours, and what the client said.
- `PUT /review/links/<state>/feedback/<uuid>` `{videoID, kind, atSec, text}` and `DELETE` for the same address.
- `410 {"error": "replaced" | "stopped" | "expired"}` once the link has ended.

## Trying it locally

`node server/tests/fake-r2.mjs 9100` keeps files in memory in place of R2. Start the server with `R2_ENDPOINT=http://127.0.0.1:9100`, any bucket name and keys, and `REVIEW_PAGE_URL` pointing at the local site.

## Security notes

- The link is 32 random bytes. Anyone who has it can watch the videos and answer, so it's shown only in MOOWO Studio and the page asks search engines not to index it.
- Logs show the first 6 characters of a link, never notes, keys or signed addresses.
