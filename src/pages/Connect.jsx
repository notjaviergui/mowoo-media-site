import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { site } from "../config/site";
import {
  accountName,
  allConnected,
  errorMessage,
  linkInfoUrl,
  platformLabel,
  platformRows,
  readConnectParams,
  startUrl,
} from "../lib/connect.mjs";

const Check = () => (
  <svg className="connect-check-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// The page a client opens from the link MOOWO Studio creates: one button per platform,
// each going through our server to the platform's own sign-in screen and back here.
export default function Connect() {
  const [params] = useState(() => readConnectParams(window.location.search));
  const [info, setInfo] = useState(null);
  const [status, setStatus] = useState(!site.apiBase ? "unavailable" : params.state ? "loading" : "invalid");

  useEffect(() => {
    // Keep only ?l= so a refresh doesn't repeat the message, and keep the link out of search engines.
    if (params.state) window.history.replaceState(window.history.state, "", `${window.location.pathname}?l=${params.state}`);
    const robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex";
    document.head.append(robots);
    return () => robots.remove();
  }, [params.state]);

  useEffect(() => {
    if (status !== "loading") return;
    let live = true;
    // The server can take a while to wake up, so be patient.
    fetch(linkInfoUrl(site.apiBase, params.state), { signal: AbortSignal.timeout(60_000) })
      .then(async (response) => {
        if (!live) return;
        if (response.status === 404) return setStatus("expired");
        if (!response.ok) throw new Error();
        setInfo(await response.json());
        setStatus("ready");
      })
      .catch(() => live && setStatus("error"));
    return () => {
      live = false;
    };
  }, [status, params.state]);

  const rows = platformRows(info);
  const done = allConnected(rows);
  const problem =
    status === "unavailable"
      ? errorMessage("unavailable")
      : status === "invalid" || status === "expired"
      ? errorMessage("expired")
      : status === "error"
        ? errorMessage("load")
        : errorMessage(params.error, params.platform);

  return (
    <>
      <section className="page-intro section-shell connect-intro">
        <p className="eyebrow">Connect your accounts</p>
        {info ? (
          <h1>
            {info.clientName}, connect your accounts
            <br />
            <span>so MOOWO Media can post your approved videos.</span>
          </h1>
        ) : (
          <h1>
            Connect your accounts
            <br />
            <span>so MOOWO Media can post your approved videos.</span>
          </h1>
        )}
        <p>
          Tap each button and sign in on the app’s own page. We never see your password, and we only post videos
          you’ve approved.
        </p>
      </section>

      <section className="connect-panel section-shell" aria-live="polite">
        {problem && (
          <p className="connect-message is-error" role="alert">
            {problem}
          </p>
        )}
        {!problem && params.done && status === "ready" && (
          <p className="connect-message is-done" role="status">
            <Check /> {platformLabel(params.done)} is connected.
          </p>
        )}
        {status === "loading" && <p className="connect-loading">Loading your link…</p>}

        {status === "ready" && (
          <ul className="connect-list">
            {rows.map((row) => {
              const connected = row.accounts.length > 0;
              return (
                <li key={row.id} className={`connect-card${connected ? " is-connected" : ""}`}>
                  <div className="connect-card-copy">
                    <h2>{row.label}</h2>
                    {connected ? (
                      <ul className="connect-accounts">
                        {row.accounts.map((account, index) => (
                          <li key={`${account.username}-${index}`}>
                            <Check /> Connected{account.username ? ` as ${accountName(account)}` : ""}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>{row.hint}</p>
                    )}
                  </div>
                  <div className="connect-card-actions">
                    {connected ? (
                      <span className="connect-badge">
                        <Check /> Connected
                      </span>
                    ) : (
                      <a className="button button-dark" href={startUrl(site.apiBase, row.id, params.state)}>
                        Connect {row.label} <span>↗︎</span>
                      </a>
                    )}
                    {connected && row.id === "instagram" && (
                      <a className="text-link" href={startUrl(site.apiBase, row.id, params.state, { another: true })}>
                        Add another Instagram account <span>+</span>
                      </a>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {status === "ready" && done && (
          <p className="connect-all-set">All set. Thank you! You can close this page.</p>
        )}

        <p className="connect-fineprint">
          MOOWO Media gets permission to read your basic profile and publish videos. You can remove access at any time
          in each app’s settings. See our <Link to="/privacy">privacy policy</Link>, or email{" "}
          <a href={`mailto:${site.email}`}>{site.email}</a> with any questions.
        </p>
      </section>
    </>
  );
}
