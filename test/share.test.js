// Sharing to the group chat (js/share.js): the text for a stats card and for the week, and the
// share sheet / clipboard fallback.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cardShareText, weekShareText, shareText, siteLink } from "../js/share.js";
import { scoreWeek } from "../js/scoring.js";
import { build, column, league } from "./helpers.js";

const read = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"));

test("a stats card: player, owner and spot, the stat line, points and the game state", () => {
  const cell = { name: "Derrick Henry", points: 26, state: "live", stats: { rushAtt: 23, rushYds: 142, rushTD: 2 } };
  assert.equal(cardShareText(cell, "JohnO · RB3"), "Derrick Henry (JohnO · RB3): Rush 23 car, 142 yds, 2 TD = 26 points · LIVE");
  assert.equal(cardShareText({ name: "A", points: 0, state: "dnp" }, "Art · QB2"), "A (Art · QB2): 0 points · Did not play");
  assert.equal(cardShareText({ name: "B", points: 0, state: "not_started" }, "Kevin · WR2"), "B (Kevin · WR2): Not started");
  assert.equal(cardShareText({ name: "C", points: 1, state: "final", stats: { rec: 1, recYds: 15 } }), "C: Rec 1 rec, 15 yds = 1 point · Final");
});

test("the week: everyone's money best first, the pots, and who leads Lightning (real Week 12, final)", () => {
  const f = read("weeks/2026-12.json");
  const real = read("league.json");
  const text = weekShareText({ week: 12, result: scoreWeek(f, f.recorded.players, real) }, real);
  assert.equal(
    text,
    [
      "Week 12: Galli +$464, Art +$342, JohnO +$44, Mxue −$172, Kevin −$186, Vince −$228, JD −$264.",
      "Thanksgiving Day pool: Galli won it with 97.",
      "Team table: Mxue won it with 109.",
      "Lightning: Art won 4 columns.",
    ].join("\n"),
  );
});

test("the week so far: 'so far', who leads, ties shared", () => {
  const { weekFile, playersById } = build({ Art: [10, 10, 10, 10, 10], JD: [10, 10, 10, 10, 10] }, column(1, { Kevin: 20 }), { "T-Mxue-0": "live" });
  const text = weekShareText({ week: 13, result: scoreWeek(weekFile, playersById, league) }, league);
  assert.match(text, /^Week 13 so far: /);
  assert.match(text, /Team table: Art and JD lead with 50\./);
  assert.doesNotMatch(text, /Thanksgiving/);
  assert.equal(weekShareText({ week: 13, result: null }, league), null);
});

test("share: the share sheet when there is one, else copy; a cancel is not an error", async () => {
  const sent = [];
  assert.equal(await shareText("hi", { nav: { share: async (d) => sent.push(d) }, url: "https://x/" }), "shared");
  assert.deepEqual(sent, [{ text: "hi\nhttps://x/" }]); // the link inside the text
  const copied = [];
  assert.equal(await shareText("hi", { nav: { clipboard: { writeText: async (t) => copied.push(t) } }, url: "https://x/" }), "copied");
  assert.deepEqual(copied, ["hi\nhttps://x/"]);
  const abort = Object.assign(new Error("x"), { name: "AbortError" });
  assert.equal(await shareText("hi", { nav: { share: async () => Promise.reject(abort) } }), "cancelled");
  assert.equal(await shareText("hi", { nav: {} }), "failed");
  assert.equal(siteLink({ origin: "https://a.github.io", pathname: "/sunday-tables/", hash: "#x" }), "https://a.github.io/sunday-tables/");
});

test("cards: a kicker shares the tiebreak points; a settled correction says it is the official score; bye, unknown", () => {
  const k = { name: "Jake Bates", points: 0, state: "final", stats: { fgMade: 2, fgAtt: 2, xpMade: 3, xpAtt: 4 } };
  assert.equal(cardShareText(k, "Art · Thanksgiving K"), "Jake Bates (Art · Thanksgiving K): Kick 2/2 FG, 3/4 XP = 9 tiebreak points · Final");
  assert.match(cardShareText({ ...k, state: "live" }), /= 9 tiebreak points so far · LIVE$/);
  const o = { name: "X", points: 20, state: "final", stats: { recYds: 160 }, override: { rules: 16, reason: "r" } };
  assert.match(cardShareText(o), /= 20 points \(settled score\) · Final$/);
  assert.equal(cardShareText({ name: "Y", points: 0, state: "bye" }), "Y: 0 points · Bye");
  assert.equal(cardShareText({ name: "Z", points: 0, state: "unknown" }), "Z: Not settled");
  assert.equal(cardShareText({ name: "W", points: 0, state: "live", stats: {} }), "W: 0 points · LIVE");
});

test("the week: nothing to share before kickoff; a Lightning tie for most columns; the Thanksgiving pool settled before the week", async () => {
  const notStarted = Object.fromEntries([..."0123456"].flatMap((i) => ["Art", "Mxue", "Vince", "Kevin", "Galli", "JD", "JohnO"].flatMap((o) => [[`L-${o}-${i}`, "not_started"], [`T-${o}-${i}`, "not_started"]])));
  const pre = build({}, {}, notStarted);
  assert.equal(weekShareText({ week: 13, result: scoreWeek(pre.weekFile, pre.playersById, league) }, league), null);
  // Art wins columns 0 and 1, Kevin columns 2 and 3, all final
  const light = Object.fromEntries(["Art", "Mxue", "Vince", "Kevin", "Galli", "JD", "JohnO"].map((o) => [o, [o === "Art" ? 9 : 0, o === "Art" ? 9 : 0, o === "Kevin" ? 9 : 0, o === "Kevin" ? 9 : 0, 0, 0, 0]]));
  const tie = build({ Art: [10, 10, 10, 10, 10] }, light);
  assert.match(weekShareText({ week: 13, result: scoreWeek(tie.weekFile, tie.playersById, league) }, league), /Lightning: Art and Kevin won 2 columns each\./);
  // the real Week 12 with Sunday's games still on: the Thanksgiving Day pool is already won
  const f = read("weeks/2026-12.json");
  const real = read("league.json");
  const players = structuredClone(f.recorded.players);
  const sundayQB = f.lightning_table.rosters.Vince[0].id; // Trevor Lawrence, not in a Thanksgiving game
  players[sundayQB] = { ...players[sundayQB], state: "live" };
  const text = weekShareText({ week: 12, result: scoreWeek(f, players, real) }, real);
  assert.match(text, /^Week 12 so far: /);
  assert.match(text, /Thanksgiving Day pool: Galli won it with 97\./);
  assert.match(text, /Lightning: Art leads 4 columns\./);
});

test("share: a refused share falls back to copying; no navigator at all fails quietly", async () => {
  const copied = [];
  const refused = Object.assign(new Error("no"), { name: "NotAllowedError" });
  const nav = { share: async () => Promise.reject(refused), clipboard: { writeText: async (t) => copied.push(t) } };
  assert.equal(await shareText("hi", { nav }), "copied");
  assert.deepEqual(copied, ["hi"]);
  assert.equal(await shareText("hi", { nav: undefined }), "failed");
});

test("the page has the three share buttons and a status note above everything", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  for (const id of ["quip-share", "card-share", "share-week"]) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(html, /<div id="toast" role="status" popover="manual"><\/div>/);
  assert.doesNotMatch(html, /quip-close/);
});
