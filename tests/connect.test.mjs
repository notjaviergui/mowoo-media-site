import test from "node:test";
import assert from "node:assert/strict";
import {
  accountName,
  allConnected,
  errorMessage,
  linkInfoUrl,
  platformRows,
  readConnectParams,
  startUrl,
} from "../src/lib/connect.mjs";
import { routes } from "../scripts/spa-routes.mjs";

const STATE = "a".repeat(20) + "B-_" + "9".repeat(20);

test("the connect page reads its link and the server's result from the URL", () => {
  assert.deepEqual(readConnectParams(`?l=${STATE}&done=instagram`), { state: STATE, done: "instagram", error: "", platform: "instagram" });
  assert.deepEqual(readConnectParams(`?l=${STATE}&error=denied&platform=tiktok`), { state: STATE, done: "", error: "denied", platform: "tiktok" });
  assert.equal(readConnectParams("?l=short").state, "");
  assert.equal(readConnectParams(`?l=${STATE}&done=myspace`).done, "");
  assert.equal(readConnectParams("").state, "");
});

test("buttons go through the server's start route with the link", () => {
  assert.equal(startUrl("https://api.example.com", "tiktok", STATE), `https://api.example.com/connect/tiktok/start?l=${STATE}`);
  assert.equal(
    startUrl("https://api.example.com", "instagram", STATE, { another: true }),
    `https://api.example.com/connect/instagram/start?l=${STATE}&another=1`,
  );
  assert.equal(linkInfoUrl("https://api.example.com", STATE), `https://api.example.com/connect/link-info/${STATE}`);
});

test("every error the server can send has plain words", () => {
  assert.equal(errorMessage("", "instagram"), "");
  assert.match(errorMessage("expired"), /expired/);
  assert.match(errorMessage("denied", "instagram"), /^Instagram wasn’t connected/);
  assert.match(errorMessage("missing_permission", "tiktok"), /^TikTok needs every permission/);
  assert.match(errorMessage("no_channel", "youtube"), /YouTube channel/);
  assert.match(errorMessage("no_instagram_account", "instagram"), /Facebook Page/);
  assert.match(errorMessage("not_configured", "youtube"), /YouTube just yet/);
  assert.match(errorMessage("not_requested", "tiktok"), /isn’t set up for TikTok/);
  assert.match(errorMessage("failed", "youtube"), /Something went wrong connecting YouTube/);
  assert.match(errorMessage("anything-else"), /Something went wrong connecting that account/);
});

test("rows follow the requested platforms and know when everything is connected", () => {
  const info = {
    platforms: ["instagram", "youtube"],
    accounts: [
      { platform: "instagram", username: "lunacafe" },
      { platform: "instagram", username: "lunabakery" },
    ],
  };
  const rows = platformRows(info);
  assert.deepEqual(rows.map((row) => [row.id, row.label, row.accounts.length]), [["instagram", "Instagram", 2], ["youtube", "YouTube", 0]]);
  assert.equal(allConnected(rows), false);
  info.accounts.push({ platform: "youtube", username: "@luna" });
  assert.equal(allConnected(platformRows(info)), true);
  assert.equal(allConnected([]), false);
});

test("account names read like handles", () => {
  assert.equal(accountName({ username: "lunacafe" }), "@lunacafe");
  assert.equal(accountName({ username: "@luna" }), "@luna");
  assert.equal(accountName({ username: "Luna Café" }), "Luna Café");
  assert.equal(accountName({ username: "" }), "");
});

test("/connect is built as its own page so the link returns 200", () => {
  assert.ok(routes.includes("connect"));
});

test("X has its own row, messages and return address", () => {
  const [row] = platformRows({ platforms: ["x"], accounts: [] });
  assert.equal(row.label, "X");
  assert.equal(row.hint, "Sign in to the account we post to.");
  assert.equal(readConnectParams(`?l=${STATE}&done=x`).done, "x");
  assert.match(errorMessage("denied", "x"), /^X wasn’t connected/);
});
