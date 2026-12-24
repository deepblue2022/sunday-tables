// The Christmas Day pool (RULES.md rule 6): the Thanksgiving Day pool's rules on December 25, as
// "christmas_table". The rules themselves are tested in test/thanksgiving.test.js; this checks that
// the Christmas table goes through the same scoring, checks, page, CLI and commentary under its own name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreWeek, validateWeekFile, thanksgivingProblems, dayPool, rostered } from "../js/scoring.js";
import { renderThanksgiving, renderSettlement } from "../js/render.js";
import { formatWeek } from "../cli/lib.mjs";
import { weekShareText } from "../js/share.js";
import { build, league, OWNERS } from "./helpers.js";
import { liveBanter } from "../js/banter.js";

const TEAMS = ["GB", "CHI", "BUF", "DEN", "LAR", "SEA"];
const COLS = ["QB", "RB", "RB", "WR", "WR", "K"];

function week({ pts = {}, kick = {}, states = {} } = {}) {
  const { weekFile, playersById } = build();
  const rosters = {};
  for (const o of OWNERS) {
    rosters[o] = COLS.map((c, i) => ({ name: `${o} X${i}`, id: `X-${o}-${i}`, team: TEAMS[i] }));
    COLS.forEach((c, i) => {
      const id = `X-${o}-${i}`;
      const k = kick[o] ?? {};
      playersById[id] =
        c === "K"
          ? { points: 0, state: states[id] ?? "final", stats: { fgMade: k.fgMade ?? 0, fgAtt: k.fgMade ?? 0, xpMade: k.xpMade ?? 0, xpAtt: k.xpMade ?? 0 } }
          : { points: pts[o]?.[i] ?? 0, state: states[id] ?? "final" };
    });
  }
  weekFile.christmas_table = { columns: COLS, rosters };
  return { weekFile, playersById };
}

test("the Christmas Day pool: December 25, its own name, the Thanksgiving rules", () => {
  const { weekFile, playersById } = week({ pts: { Art: [20, 10, 10, 10, 10], Kevin: [20, 10, 10, 10, 9] } });
  const pool = dayPool(weekFile);
  assert.equal(pool.key, "christmas_table");
  assert.equal(pool.name, "Christmas Day pool");
  assert.equal(pool.date, `${weekFile.season}-12-25`);
  assert.doesNotThrow(() => validateWeekFile(weekFile, league));
  const r = scoreWeek(weekFile, playersById, league);
  assert.equal(r.thanksgiving.holiday, "Christmas");
  assert.equal(r.thanksgiving.rows.Art.total, 60);
  assert.deepEqual(r.thanksgiving.winners, ["Art"]);
  assert.equal(r.settlement.Art.thanksgiving, 12000);
  assert.equal(r.settlement.Kevin.thanksgiving, -2000);
  // every Christmas pick is fetched with the week
  assert.ok(rostered(weekFile).some((p) => p.id === "X-Art-5"));
  // the settlement column and the CLI say Christmas, not Thanksgiving
  assert.match(renderSettlement(r, league, { key: "total", dir: "desc" }), />Xmas</);
  assert.doesNotMatch(renderSettlement(r, league, { key: "total", dir: "desc" }), /Turkey/);
  assert.match(renderThanksgiving(r, league, COLS), /Art wins \$140/);
  const st = { recordedThrough: 0, base: Object.fromEntries(OWNERS.map((o) => [o, 0])), open: [], totals: Object.fromEntries(OWNERS.map((o) => [o, 0])), order: Object.fromEntries(OWNERS.map((o) => [o, 1])) };
  const text = formatWeek(r, st, league);
  assert.match(text, /== Christmas Day pool ==/);
  assert.match(text, /Christmas pot/);
  assert.doesNotMatch(text, /Thanksgiving/);
  assert.match(weekShareText({ week: weekFile.week, result: r }, league), /Christmas Day pool: Art won it with 60\./);
});

test("the Christmas Day pool: only one holiday pool a week, and the checks name Christmas Day", () => {
  const { weekFile } = week();
  assert.throws(() => validateWeekFile({ ...weekFile, thanksgiving_table: weekFile.christmas_table }, league), /a week can have only one holiday pool/);
  // two picks from one team
  weekFile.christmas_table.rosters.Art[1] = { ...weekFile.christmas_table.rosters.Art[1], team: "GB" };
  assert.deepEqual(thanksgivingProblems(weekFile, league), ["Christmas Day pool: Art has more than one pick from GB (Art X0, Art X1)"]);
  // a pick not playing on December 25 (Christmas Eve's game doesn't count)
  const scoreboard = {
    games: [
      { kickoff: `${weekFile.season}-12-25T01:15Z`, teams: ["HOU", "PHI"] }, // 8:15 PM ET on the 24th
      { kickoff: `${weekFile.season}-12-25T18:00Z`, teams: ["GB", "CHI"] },
      { kickoff: `${weekFile.season}-12-25T21:30Z`, teams: ["BUF", "DEN"] },
      { kickoff: `${weekFile.season}-12-26T01:15Z`, teams: ["LAR", "SEA"] }, // 8:15 PM ET on the 25th
    ],
  };
  weekFile.christmas_table.rosters.Art[1] = { ...weekFile.christmas_table.rosters.Art[1], team: "CHI" };
  assert.deepEqual(thanksgivingProblems(weekFile, league, scoreboard), []);
  weekFile.christmas_table.rosters.Kevin[0] = { name: "C.J. Stroud", id: "x", team: "HOU" };
  assert.deepEqual(thanksgivingProblems(weekFile, league, scoreboard), ["Christmas Day pool: Kevin's C.J. Stroud (HOU) isn't playing on Christmas Day"]);
});

test("the Christmas Day pool: the commentary is Christmas, not Thanksgiving", () => {
  const live = { "X-Art-0": "live" };
  const { weekFile, playersById } = week({ pts: { Art: [30, 10, 10, 10, 10] }, states: live });
  const r = scoreWeek(weekFile, playersById, league);
  const lines = liveBanter({ result: r, league, weekFile });
  const pool = lines.filter((t) => /Christmas Day pool|Christmas \$140/.test(t));
  assert.ok(pool.length >= 1, lines.join("\n"));
  for (const t of lines) {
    assert.doesNotMatch(t, /Thanksgiving|turkey|Pilgrims|gravy|pie\b/i, t);
    assert.ok(t.length <= 200, t);
  }
  // finished: the winner and the bottom
  const done = week({ pts: { Art: [30, 10, 10, 10, 10], JD: [1, 0, 0, 0, 0], Kevin: [5, 5, 5, 5, 5] } });
  const fr = scoreWeek(done.weekFile, done.playersById, league);
  const fl = liveBanter({ result: fr, league, weekFile: done.weekFile });
  assert.ok(fl.some((t) => /Art (takes the Christmas \$140|wins the Christmas Day pool|unwraps the Christmas Day pool)/.test(t)), fl.join("\n"));
  for (const t of fl) assert.doesNotMatch(t, /Thanksgiving|turkey|gravy|dishes|leftovers/i, t);
});
