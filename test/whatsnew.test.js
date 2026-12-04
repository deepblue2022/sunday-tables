// Versions and "What's new" (js/whatsnew.js, data/whats-new.json).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compareVersions, versionsOf, latestVersion, hasUnseen, tickerNote, whatsNewHtml } from "../js/whatsnew.js";

const data = JSON.parse(readFileSync(new URL("../data/whats-new.json", import.meta.url), "utf8"));

test("the real list: major.minor.fix versions, newest first, no repeats, dated, with notes", () => {
  const list = data.versions;
  assert.ok(list.length >= 1);
  for (const v of list) {
    assert.match(v.version, /^\d+\.\d+\.\d+$/);
    assert.match(v.date, /^\d{4}-\d\d-\d\d$/);
    assert.ok(Array.isArray(v.notes) && v.notes.length && v.notes.every((n) => typeof n === "string" && n.length <= 300));
    assert.doesNotMatch(JSON.stringify(v), /\b(he|him|his|she|her|hers)\b|dinner/i);
  }
  for (let i = 1; i < list.length; i++) {
    assert.ok(compareVersions(list[i - 1].version, list[i].version) > 0, `${list[i - 1].version} must be newer than ${list[i].version}`);
    assert.ok(list[i - 1].date >= list[i].date, "dates go back in time down the list");
  }
  assert.equal(versionsOf(data).length, list.length, "every entry is usable");
});

test("compareVersions compares numbers, not text", () => {
  assert.ok(compareVersions("1.10.0", "1.9.0") > 0);
  assert.ok(compareVersions("1.9.1", "1.9.0") > 0);
  assert.ok(compareVersions("2.0.0", "1.99.99") > 0);
  assert.equal(compareVersions("1.2.3", "1.2.3"), 0);
  assert.ok(compareVersions("junk", "0.0.1") < 0);
});

test("the newest version, and the dot for a viewer who hasn't seen it", () => {
  const d = { versions: [{ version: "1.9.0", date: "2026-12-01", notes: ["a"] }, { version: "1.10.0", date: "2026-12-03", notes: ["b"] }, { version: "x", date: "?", notes: [] }] };
  assert.equal(latestVersion(d), "1.10.0");
  assert.equal(hasUnseen(d, null), true);
  assert.equal(hasUnseen(d, "1.9.0"), true);
  assert.equal(hasUnseen(d, "1.10.0"), false);
  assert.equal(latestVersion(null), null);
  assert.equal(hasUnseen(null, null), false);
});

test("the ticker note shows for a week after the version's date", () => {
  const d = { versions: [{ version: "1.10.0", date: "2026-12-03", notes: ["b"], ticker: "New: share buttons." }] };
  assert.equal(tickerNote(d, new Date("2026-12-03T20:00:00Z")), "New: share buttons.");
  assert.equal(tickerNote(d, new Date("2026-12-10T10:00:00Z")), "New: share buttons.");
  assert.equal(tickerNote(d, new Date("2026-12-11T13:00:00Z")), null);
  assert.equal(tickerNote({ versions: [{ version: "1.10.0", date: "2026-12-03", notes: ["b"] }] }, new Date("2026-12-03T20:00:00Z")), null);
});

test("the list's HTML is escaped, newest first", () => {
  const html = whatsNewHtml({ versions: [{ version: "1.0.0", date: "2026-11-10", notes: ["<b>x</b>"] }, { version: "1.1.0", date: "2026-11-11", notes: ["y"] }] });
  assert.ok(html.indexOf("v1.1.0") < html.indexOf("v1.0.0"));
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/);
  assert.match(html, /Nov 10, 2026/);
  assert.match(whatsNewHtml(null), /Nothing here yet/);
});

test("the page shows the version and the What's new button", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /id="version"/);
  assert.match(html, /id="whatsnew-open"/);
  assert.match(html, /<dialog id="whatsnew"/);
});

test("malformed entries are left out: an impossible date, a ticker line that isn't text", () => {
  assert.deepEqual(versionsOf({ versions: [{ version: "1.0.0", date: "2026-13-45", notes: ["a"] }] }), []);
  assert.equal(tickerNote({ versions: [{ version: "1.0.0", date: "2026-12-03", notes: ["a"], ticker: { x: 1 } }] }, new Date("2026-12-03T20:00:00Z")), null);
});

test("the page: the toast takes no room while empty (no Popover API), and the footer separator lives in the button", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /#toast:empty \{ display: none; \}/);
  assert.match(html, /<span id="version"><\/span><button type="button" id="whatsnew-open"[^>]*><span aria-hidden="true">· <\/span>What's new/);
});

test("the ticker note leads the comments, whatever the commentary switch", () => {
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(app, /const note = tickerNote\(whatsNew\);\s*return \[\.\.\.\(note \? \[note\] : \[\]\), \.\.\.mixComments\(/);
});
