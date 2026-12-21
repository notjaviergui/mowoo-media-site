# Moowo Media

Performance content creation and management, supported by AI automation.

## Local development

Use Node 20 or newer and the existing npm lockfile:

```sh
npm ci
npm run dev
```

Optional settings are documented in `.env.example`. By default the site is fully static: demo requests go through the existing Formspree endpoint, and the agent section shows a labeled scripted preview and a call link to Mia's demo number.

Mia, the voice and SMS agent, runs on OpenAI GPT-Live from the server in `server/` (see `server/agents/README.md` and `docs/INTEGRATIONS.md`). On calls and texts she can also build a short test agent for the caller's own business from its website, then send the link to book a call. To work on it locally:

```sh
cd server && npm ci && cp .env.example .env   # add OPENAI_API_KEY
npm run dev                                   # http://localhost:3001
npm test
```

Then set `VITE_API_BASE_URL=http://localhost:3001` in a Git-ignored `.env.local` at the repository root. The site will show "Talk to Mia now", which runs a real browser voice session.

```sh
npm run build
npm run preview
node --test tests/*.test.mjs
```

## Publishing

GitHub Actions builds and deploys the site from `main` using [the Pages workflow](.github/workflows/pages.yml). Pull requests run tests and a production build without deploying. Merging into `main` publishes the resulting `dist/` artifact automatically; local builds and `npm run deploy` are no longer needed.

In **Settings → Pages → Build and deployment**, select **GitHub Actions** as the source. Keep the custom domain `www.moowomedia.com` and HTTPS enabled. The build preserves `CNAME` and the `404.html` SPA fallback, and Vite's `/` base matches the custom domain.

To redeploy the current `main` manually, open **Actions → Build and deploy site → Run workflow** and select `main`. Deployment uses GitHub's built-in token and needs no personal token or provider API credentials. Provider keys must never be added to frontend build variables.

The legacy `npm run deploy` script still commits local changes and publishes to `gh-pages`; do not use it with this Actions deployment. The agent/API server in `server/` is a separate service and is not deployed by GitHub Pages. Its tests run in the same workflow. Public site settings (`VITE_API_BASE_URL`, `VITE_AGENT_SMS_VERIFIED`, `VITE_AGENT_WEB_ENABLED`, `VITE_NEWSLETTER_ENABLED`) are read from the repository's Actions **variables** at build time.

- [Architecture review and section decisions](docs/ARCHITECTURE-REVIEW.md)
- [Provider setup and configuration](docs/INTEGRATIONS.md)
- [Client connect links: settings, redirect URIs and the MOOWO Studio API](docs/CLIENT-CONNECT.md)
- [Verification and remaining limitations](docs/VALIDATION.md)

The site bundle has no new dependencies. The server adds `twilio` (webhook signatures, TwiML, sending texts), `ws` (call audio), and `cheerio` with `undici` (reading business websites for demos, through a network guard). Original assets and legacy source components remain available; unused legacy components are not part of the browser bundle.
