// Owners vs the AI (js/ai-board.js), on the real recorded weeks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aiBoard, renderAiBoard } from "../js/ai-board.js";
import { scoreWeek } from "../js/scoring.js";

const read = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"));
const league = read("league.json");
const files = read("weeks/index.json").map((w) => read(`weeks/${w.season}-${String(w.week).padStart(2, "0")}.json`));
// Frozen at Week 14 (the first AI week, recorded), so the tests don't move as weeks are recorded.
const upTo14 = files.filter((f) => f.season === 2026 && f.week <= 14);
const week14 = upTo14.find((f) => f.week === 14);

test("vs the AI: Week 14 as recorded, owner minus AI, best first", () => {
  const b = aiBoard(upTo14, league);
  assert.equal(b.weeks.length, 1);
  const w = b.weeks[0];
  assert.deepEqual(w.diffs, { Art: 21, Mxue: 51, Vince: -32, Kevin: -3, Galli: 31, JD: -7, JohnO: 11 });
  assert.deepEqual(w.best, ["Mxue"]);
  assert.deepEqual(w.worst, ["Vince"]);
  assert.deepEqual(b.owners.map((o) => o.key), ["Mxue", "Galli", "Art", "JohnO", "Kevin", "JD", "Vince"]);
  assert.deepEqual(b.ai, { beat: 3, lost: 4, level: 0 });
  assert.equal(b.recorded, 1);
});

test("vs the AI: a week on now shows live but stays out of the season totals", () => {
  // Week 14 played again as if it weren't recorded yet
  const { recorded, ...live } = week14;
  const result = scoreWeek(live, recorded.players, league);
  const b = aiBoard(upTo14.filter((f) => f.week < 14), league, { weekFile: { ...live, season: 2026 }, result, players: recorded.players });
  assert.equal(b.weeks.length, 1);
  assert.equal(b.weeks[0].live, true);
  assert.equal(b.weeks[0].diffs.Mxue, 51);
  assert.equal(b.recorded, 0);
  assert.ok(b.owners.every((o) => o.total === 0 && o.weeks === 0));
  const html = renderAiBoard(b, league);
  assert.match(html, /Week 14 \(final, not recorded yet\)/);
  assert.match(html, /joins the Season total once it is/);
  // before any game: no verdict
  const none = aiBoard(upTo14.filter((f) => f.week < 14), league, { weekFile: live, result: scoreWeek(live, {}, league), players: {} });
  const noneHtml = renderAiBoard(none, league);
  assert.match(noneHtml, /Week 14 so far:<\/strong> no games yet/);
  assert.doesNotMatch(noneHtml, /<td class="ai-live">0<\/td>/); // dashes before kickoff, not zeros
  assert.match(html, /<span class="ai-sofar">not recorded<\/span>/);
  // everyone level with the AI (the AI's picks the same as the real ones)
  const same = { ...live, ai_draft: { ...live.ai_draft, rosters: live.lightning_table.rosters } };
  const level = aiBoard(upTo14.filter((f) => f.week < 14), league, { weekFile: same, result, players: recorded.players });
  assert.ok(Object.values(level.weeks[0].diffs).every((d) => Object.is(d, 0)));
  assert.match(renderAiBoard(level, league), /everyone level with the AI\./);
  assert.doesNotMatch(renderAiBoard(level, league), /0 of 7/);
});

test("vs the AI: the popup's text and table", () => {
  const html = renderAiBoard(aiBoard(upTo14, league), league);
  assert.match(html, /<strong>Week 14:<\/strong> best against the AI: Mxue \(\+51\); the AI did best against Vince \(−32\); 4 of 7 beat it\./);
  assert.match(html, /<span class="ai-star" aria-label="best that week">★<\/span>\+51/);
  assert.match(html, /The AI's record over 1 recorded week: 3 wins, 4 losses/);
  assert.match(html, /href="#owner\/Vince" data-close>Vince<\/a>/);
  assert.doesNotMatch(html, /\$/); // points only
  assert.equal(aiBoard(files.filter((f) => f.season === 2026 && f.week < 14), league), null);
  assert.match(renderAiBoard(null, league), /once a week has an AI mock draft/);
});
