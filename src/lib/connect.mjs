// Pure helpers for the client connect page (/connect?l=<link>). Tested in tests/connect.test.mjs.

export const PLATFORMS = {
  instagram: { label: "Instagram", hint: "Sign in with Facebook. Your business or creator Instagram account must be linked to a Facebook Page." },
  tiktok: { label: "TikTok", hint: "Sign in to the account we post to." },
  youtube: {
    label: "YouTube",
    hint: "Pick the Google account that owns your channel. If Google says this browser isn’t supported, open this link in Safari or Chrome.",
  },
  x: { label: "X", hint: "Sign in to the account we post to." },
};

export const platformLabel = (id) => PLATFORMS[id]?.label ?? "that account";

const STATE = /^[A-Za-z0-9_-]{43}$/;

// Reads ?l=, plus the done= or error= (and platform=) the server adds on the way back.
export function readConnectParams(search) {
  const params = new URLSearchParams(search);
  const state = params.get("l") ?? "";
  const platform = params.get("done") || params.get("platform") || "";
  return {
    state: STATE.test(state) ? state : "",
    done: PLATFORMS[params.get("done")] ? params.get("done") : "",
    error: params.get("error") ?? "",
    platform: PLATFORMS[platform] ? platform : "",
  };
}

export function startUrl(apiBase, platform, state, { another = false } = {}) {
  const url = new URL(`${apiBase}/connect/${platform}/start`);
  url.searchParams.set("l", state);
  if (another) url.searchParams.set("another", "1");
  return url.href;
}

export const linkInfoUrl = (apiBase, state) => `${apiBase}/connect/link-info/${state}`;

export function errorMessage(error, platform) {
  const name = platformLabel(platform);
  const Name = name[0].toUpperCase() + name.slice(1);
  switch (error) {
    case "":
      return "";
    case "expired":
      return "This link has expired or isn’t valid. Ask your MOOWO Media contact for a new one.";
    case "denied":
      return `${Name} wasn’t connected because the sign-in was cancelled. Tap the button to try again.`;
    case "missing_permission":
      return `${Name} needs every permission on the sign-in screen, including posting. Try again and leave them all switched on.`;
    case "no_channel":
      return "That Google account doesn’t have a YouTube channel. Try again and pick the account that owns your channel.";
    case "no_instagram_account":
      return "We didn’t find an Instagram account on the Page you chose. Link your business or creator Instagram account to your Facebook Page, then try again.";
    case "not_configured":
      return `We can’t connect ${name} just yet. Your MOOWO Media contact will let you know when it’s ready.`;
    case "not_requested":
      return `This link isn’t set up for ${name}. Ask your MOOWO Media contact if you’d like to add it.`;
    case "unavailable":
      return "Connecting accounts isn’t available right now. Please email hello@moowomedia.com and we’ll sort it out.";
    case "load":
      return "We couldn’t load this link. Check your connection and refresh the page.";
    default:
      return `Something went wrong connecting ${name}. Please try again. If it keeps happening, email hello@moowomedia.com.`;
  }
}

// One row per requested platform, with the accounts already connected to it.
export function platformRows(info) {
  return (info?.platforms ?? [])
    .filter((id) => PLATFORMS[id])
    .map((id) => ({
      id,
      ...PLATFORMS[id],
      accounts: (info.accounts ?? []).filter((account) => account.platform === id),
    }));
}

export const allConnected = (rows) => rows.length > 0 && rows.every((row) => row.accounts.length > 0);

export const accountName = (account) => {
  const name = account.username || "";
  return name && !name.startsWith("@") && !/\s/.test(name) ? `@${name}` : name;
};
