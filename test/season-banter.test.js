// The season commentary worked out from the recorded weeks (js/season-banter.js): every line is
// checked against the real data, and each rule goes quiet when its fact stops being true.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { seasonBanter, seasonStats } from "../js/season-banter.js";
import { tickerCommentary, banterStale } from "../js/banter.js";
import { scoreWeek } from "../js/scoring.js";

const read = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"));
const league = read("league.json");
const baseline = read("baseline.json");
const banter = read("banter.json");
const recorded = readdirSync(new URL("../data/weeks/", import.meta.url))
  .filter((f) => /^\d{4}-\d\d\.json$/.test(f))
  .map((f) => read(`weeks/${f}`))
  .filter((f) => f.recorded)
  .sort((a, b) => a.week - b.week);
const through = (n) => recorded.filter((f) => f.week <= n);
const text = (lines) => lines.map((l) => (typeof l === "string" ? l : l.text));
const has = (lines, re) => assert.ok(text(lines).some((l) => re.test(l)), `no line matches ${re}:\n  ${text(lines).join("\n  ")}`);
const hasNot = (lines, re) => assert.ok(!text(lines).some((l) => re.test(l)), `unexpected line ${re}:\n  ${text(lines).join("\n  ")}`);
const gen = (n, extra = {}) => seasonBanter({ weekFiles: through(n), league, baseline, banter, ...extra });

test("through Week 12: the lines match the recorded data", () => {
  const l = gen(12);
  has(l, /^Vince finished Week 12 in last place, at −\$1,003\./);
  has(l, /^JD leads the season at \+\$560 after Week 12, with 4 Team pots\./);
  has(l, /^Mxue keeps the scores.*in the money at \+\$104|^Mxue: scorekeeper, site builder, and still not first/);
  has(l, /Kevin and JD have each made 16 Team-table picks this season that nobody else made/);
  has(l, /Only 2 of Mxue's Team-table picks this season were ones nobody else made/);
  has(l, /^Jahmyr Gibbs: on Art's Team table in 11 of 12 weeks, Mxue's and Vince's in 10, Galli's in 9\./);
  has(l, /^Christian McCaffrey: on Kevin's Team table in 11 of 12 weeks\./);
  has(l, /^Ja'Marr Chase: on Kevin's Team table in 10 of 12 weeks\./);
  has(l, /^Bijan Robinson: on Galli's Team table in 9 of 12 weeks\./);
  has(l, /Mxue( has gone up, down, up, down for all 12 weeks\. Week 12 was down, so Week 13 is an up week|: up, down, up, down, for all 12 weeks)/);
  has(l, /JohnO is \+\$563 in Lightning and −\$240 in the Team table, with no Team pots/);
  has(l, /Galli has 4 Team pots \(one shared\), plus the Thanksgiving pot, and is −\$120 for the season: the Lightning table has cost Galli \$490/);
  has(l, /JD has been the week's biggest winner 4 times \(Weeks 2, 6, 8 and 11\), then the biggest loser in Week 12\. Easy come, easy go\./);
  has(l, /Kevin has been the week's biggest winner 3 times and the week's biggest loser 3 times/);
  has(l, /^Galli: Team pots in one hand, the week's biggest loser 3 times in the other\. Galli contains multitudes\.$/); // the pots are in the "giveth" line
  assert.equal(text(l).filter((x) => /4 Team pots/.test(x) && /Galli/.test(x)).length, 1);
  has(l, /Vince has the season's two lowest Team tables: 43 in Week 6 and 52 in Week 7\. Back to back/);
  has(l, /Vince has finished a week up only 4 times in 12/);
  has(l, /Kevin and Galli have each had 8 Team and Lightning picks score nothing this season.*\(didn't play: Kevin 3, Galli 5\)/);
  has(l, /Art and JohnO have tied for the top of a Lightning column 3 times/);
});

test("the numbers move with the data: through Week 11 and Week 8 the same rules say something else", () => {
  const w11 = gen(11);
  has(w11, /^Vince finished Week 11 in last place, at −\$775\./);
  has(w11, /^JD leads the season at \+\$824 after Week 11/);
  has(w11, /^JD has made 16 Team-table picks/); // Kevin caught up only in Week 12
  hasNot(w11, /Kevin and JD have each made/);
  has(w11, /JD has been the week's biggest winner 4 times \(Weeks 2, 6, 8 and 11\)\. The rest of the league has started a support group\./); // JD leads, so no restaurant joke twice
  const w8 = gen(8);
  has(w8, /^JohnO leads the season at \+\$592 after Week 8\./); // no Team pots: none mentioned
  has(w8, /^Bijan Robinson: on Galli's Team table in 8 of 8 weeks, Mxue's in 6\./);
  has(w8, /^Mxue keeps the scores and is −\$218 for the season/);
});

test("early weeks read properly: no 'Only 0', no zero did-not-play counts, no week-counting rules too soon", () => {
  const w4 = gen(4);
  hasNot(w4, /Only 0|\b0 times|: \w+ 0\)/);
  has(w4, /^None of JohnO's Team-table picks this season has been one nobody else made\./);
  has(w4, /^Kevin has had 4 Team and Lightning picks score nothing this season, the most in the league\.$/);
  hasNot(w4, /: on .*Team table/); // favorite picks need 6 weeks
  hasNot(w4, /has finished a week up only/); // needs 6 weeks
  const w3 = gen(3);
  hasNot(w3, /allergic to the main event|Strictly by the book/); // need 4 weeks
});

test("a rule goes quiet when its fact stops being true: Mxue's up-down streak ends", () => {
  const files = through(12).map((f) => structuredClone(f));
  const w12 = files.at(-1);
  for (const p of w12.lightning_table.rosters.Mxue) w12.recorded.players[p.id] = { ...w12.recorded.players[p.id], points: 100, state: "final" };
  assert.ok(scoreWeek(w12, w12.recorded.players, league).settlement.Mxue.total > 0);
  hasNot(seasonBanter({ weekFiles: files, league, baseline, banter }), /Mxue has gone up, down|Mxue: (down, up|up, down)/);
});

test("ties stay quiet: shared last place, shared first place", () => {
  const w4 = gen(4); // Vince and Galli both −$214 after Week 4
  hasNot(w4, /finished Week 4 in last place/);
  // the scorekeeper first, alone: the "first" wording; tied for first: not
  const files = through(12).map((f) => structuredClone(f));
  const w12 = files.at(-1);
  for (const p of w12.lightning_table.rosters.Mxue) w12.recorded.players[p.id] = { ...w12.recorded.players[p.id], points: 200, state: "final" };
  const l = seasonBanter({ weekFiles: files, league, baseline, banter });
  has(l, /^Mxue keeps the scores, runs the site and is first\. The league would like an audit\./);
  has(l, /^Mxue leads the season/);
});

test("with past weeks kept in the baseline, only the lines built on season totals are given", () => {
  const files = recorded.filter((f) => f.week >= 4 && f.week <= 12); // through Week 12, whatever has been recorded since
  const totals = Object.fromEntries(league.owners.map((o) => [o.key, 0]));
  for (const f of recorded.filter((f) => f.week < 4)) {
    const r = scoreWeek(f, f.recorded.players, league);
    for (const o of league.owners) totals[o.key] += r.settlement[o.key].total / 100;
  }
  const l = seasonBanter({ weekFiles: files, league, baseline: { through_week: 3, totals }, banter });
  has(l, /^Vince finished Week 12 in last place, at −\$1,003\./); // same totals as the full season
  has(l, /^JD leads the season at \+\$560 after Week 12\./); // no pot count: it would miss Weeks 1-3
  assert.deepEqual(new Set(l.map((x) => x.key)), new Set(["s-last", "s-first", "s-scorekeeper"]));
});

test("the wording changes from week to week, and stays put within a week", () => {
  assert.deepEqual(gen(12), gen(12));
  const sk = (n) => gen(n).find((l) => l.key === "s-scorekeeper").text;
  const seen = new Set([9, 10, 11, 12].map(sk)); // Mxue in the money but not first in all four
  assert.ok(seen.size > 1, [...seen].join("\n"));
});

test("no recorded weeks, no lines; wording stays neutral and every line is short enough", () => {
  assert.deepEqual(seasonBanter({ weekFiles: [], league, baseline, banter }), []);
  const src = readFileSync(new URL("../js/season-banter.js", import.meta.url), "utf8");
  assert.doesNotMatch(src.match(/`[^`]*`/g).join(" "), /\b(he|him|his|she|her|hers)\b|dinner/i);
  for (let n = 1; n <= 12; n++) {
    for (const l of text(gen(n))) {
      assert.ok(l.length <= 280, l);
      assert.doesNotMatch(l, /\b(he|him|his|she|her|hers)\b|dinner|undefined|NaN/i, l);
    }
  }
});

test("the season lines join the ticker only while the commentary is on; the live standings replace the season's first and last", () => {
  const season = [
    { key: "s-last", text: "season last" },
    { key: "s-first", text: "season first" },
    { key: "s-solo", text: "season solo" },
  ];
  const none = { weeks: [], weekFiles: [], scoreboard: { games: [] }, standings: null, league };
  assert.deepEqual(tickerCommentary({ ...none, banter: null, season }), []);
  assert.deepEqual(tickerCommentary({ ...none, banter: { on: true, lines: ["written one"] }, season }), ["season last", "written one", "season first", "season solo"]);
  // a live site week on the ticker: no season first / last
  const weekFile = recorded.at(-1);
  const result = scoreWeek(weekFile, weekFile.recorded.players, league);
  const live = { season: weekFile.season, week: weekFile.week, recorded: false, result, scoreboard: { games: [{ id: "g1" }] } };
  const out = tickerCommentary({ weeks: [live], weekFiles: [weekFile], scoreboard: { games: [{ id: "g1", phase: "in" }] }, standings: null, league, banter: { on: true, lines: [] }, season });
  assert.ok(out.includes("season solo"));
  assert.ok(!out.includes("season first") && !out.includes("season last"));
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(app, /if \(state\.banter\) season = seasonBanter\(/);
  assert.match(app, /season: seasonInsights\(\)\.season/);
});

test("the hand-written file is timeless now: no through_week, no stale reminder; it names the scorekeeper", () => {
  assert.equal(banter.through_week, undefined);
  assert.equal(banterStale(banter, 18), null);
  assert.ok(league.owners.some((o) => o.key === banter.scorekeeper));
  // the lines that assume Vince is last only show while Vince is last
  assert.ok(!banter.lines.some((l) => /four-peat/i.test(l)));
  assert.ok(banter.on_last.Vince.some((l) => /four-peat/i.test(l)));
  const s = seasonStats(through(12), league, baseline);
  assert.equal(s.totals.JD, 56000);
  assert.equal(s.weeks, 12);
});

// the recorded weeks renumbered to end at `last` (for the end-of-season wording)
const shifted = (last) => through(12).map((f) => ({ ...structuredClone(f), week: f.week + (last - 12) }));

test("after Week 18: no prediction for Week 19, no 'if it ends now'", () => {
  const l = seasonBanter({ weekFiles: shifted(18), league, baseline, banter });
  has(l, /^JD finished the season at \+\$560, with 4 Team pots\.$/);
  hasNot(l, /Week 19|If it ends now|after Week 18/);
  has(l, /The season's over; the coin can rest\.|Not a fantasy player, a coin flip\./);
});

test("the scorekeeper: dead even, and tied for first never says 'still not first'", () => {
  const sk = (b) => seasonBanter({ weekFiles: through(12), league, baseline, banter: { ...banter, scorekeeper: b } }).find((l) => l.key === "s-scorekeeper")?.text;
  // a made-up baseline that puts Kevin at exactly $0 after Week 12 (Kevin is −$136 from the weeks)
  const even = seasonBanter({ weekFiles: through(12), league, baseline: { ...baseline, totals: { ...baseline.totals, Kevin: 136 } }, banter: { ...banter, scorekeeper: "Kevin" } });
  assert.equal(even.find((l) => l.key === "s-scorekeeper")?.text, "Kevin keeps the scores and is dead even for the season. The arithmetic is fine; the picks are another matter.");
  // Mxue raised to tie JD for first (+$560): only the "in the money" wording
  const tied = seasonBanter({ weekFiles: through(12), league, baseline: { ...baseline, totals: { ...baseline.totals, Mxue: 456 } }, banter });
  assert.match(tied.find((l) => l.key === "s-scorekeeper").text, /in the money at \+\$560/);
  hasNot(tied, /^JD leads the season/); // shared first: no leader line
  assert.match(sk("Mxue"), /Mxue/);
});

test("counts read naturally: once, twice, n times, and never 'only 0 times'", () => {
  // through Week 6, everyone has been up at least once; look at every count phrase in Weeks 1-12
  for (let n = 1; n <= 12; n++) hasNot(gen(n), /\b0 times|\b1 times|\b2 times|only 0/);
});

test("only the latest season counts", () => {
  const next = { ...structuredClone(recorded[0]), season: 2027, week: 1 };
  const l = seasonBanter({ weekFiles: [...through(12), next], league, baseline, banter });
  has(l, /after Week 1\b/); // the 2027 season, one week in
  hasNot(l, /of 12 weeks|in 12\b/);
});
