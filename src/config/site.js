// Public configuration only. Never put provider API keys in VITE_ variables.
const httpsUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
};
const number = (
  import.meta.env.VITE_AGENT_PHONE_NUMBER || "+17864630490"
).trim();
const apiBase = (import.meta.env.VITE_API_BASE_URL || "").trim().replace(/\/$/, "");
export const site = {
  email: "hello@moowomedia.com",
  bookingUrl: httpsUrl(import.meta.env.VITE_BOOKING_URL),
  formEndpoint: "https://formspree.io/f/xnnpllly", // Existing contact infrastructure.
  agentPhone: /^\+[1-9]\d{7,14}$/.test(number) ? number : null,
  voiceVerified: import.meta.env.VITE_AGENT_VOICE_VERIFIED !== "false",
  smsVerified: import.meta.env.VITE_AGENT_SMS_VERIFIED === "true",
  apiBase,
  // Newsletter signup also needs a verified Beehiiv key on that server, so it is opt-in.
  newsletterEnabled: Boolean(apiBase) && import.meta.env.VITE_NEWSLETTER_ENABLED === "true",
  // In-browser voice demo (GPT-Live over WebRTC) needs the agent server's public URL.
  agentWebEnabled: Boolean(apiBase) && import.meta.env.VITE_AGENT_WEB_ENABLED !== "false",
};

export const formatPhone = (value) => {
  const us = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(value || "");
  return us ? `(${us[1]}) ${us[2]}-${us[3]}` : value;
};
