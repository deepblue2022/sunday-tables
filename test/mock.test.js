// The player pools, the draft turn order, the AI mock draft and the owner pages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { columnPosition, tablePosition, poolFromSummary, poolAt } from "../js/pool.js";
import { roundOrder, takenBefore, offLimits, lightningOffLimits } from "../js/draft.js";
import { form, mockTurns, resolveMockPicks, compareMock, mockProblems, draftedBeforeKickoff } from "../js/mock.js";
import { ownerProfile, renderOwner } from "../js/owner.js";
import { renderMock, renderMockSummary } from "../js/render.js";
import { scoreWeek, validateWeekFile, rostered, tablePlayers, twoPtWarnings, relevantGames } from "../js/scoring.js";
import { recordWeek, zeros, teamMismatches, resolveDraft, parseArgs } from "../cli/lib.mjs";
import { build, league, OWNERS } from "./helpers.js";

const read = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"));
const realLeague = read("league.json");

test("positions: columns and players map to QB / RB / WR (tight ends count as WR)", () => {
  assert.deepEqual(["QB2", "RB4", "WR3", "TE1", "K"].map(columnPosition), ["QB", "RB", "WR", "WR", "K"]);
  assert.equal(tablePosition("TE"), "WR");
  assert.equal(tablePosition("FB"), "RB");
  assert.equal(tablePosition("LB"), null);
  assert.equal(tablePosition(undefined, { passAtt: 20 }), "QB");
  assert.equal(tablePosition(undefined, { rushAtt: 5, rec: 1 }), "RB");
  assert.equal(tablePosition(undefined, { rec: 3, recYds: 30 }), "WR");
});

test("a game's pool: every offensive player with points under the league rules, 2-pt included", () => {
  const json = {
    boxscore: {
      players: [
        {
          team: { abbreviation: "AAA" },
          statistics: [
            { name: "passing", keys: ["completions/passingAttempts", "passingYards", "passingTouchdowns"], athletes: [{ athlete: { id: "1", displayName: "Q One" }, stats: ["20/30", "250", "2"] }] },
            { name: "receiving", keys: ["receptions", "receivingYards", "receivingTouchdowns"], athletes: [{ athlete: { id: "2", displayName: "W Two" }, stats: ["5", "61", "1"] }] },
          ],
        },
      ],
    },
    scoringPlays: [{ text: "W Two 5 Yd pass from Q One (Q One Pass to W Two for Two-Point Conversion)", team: { abbreviation: "AAA" } }],
  };
  const pool = poolFromSummary(json, { 1: "QB", 2: "TE" });
  assert.deepEqual(pool["1"], { name: "Q One", team: "AAA", pos: "QB", points: 12 + 6 + 1 });
  assert.deepEqual(pool["2"], { name: "W Two", team: "AAA", pos: "WR", points: 6 + 6 + 2 });
  assert.deepEqual(poolAt({ players: pool }, "WR").map((p) => p.id), ["2"]);
});

test("the real pools match every recorded score (Weeks 1-13)", () => {
  for (let w = 1; w <= 13; w++) {
    const n = String(w).padStart(2, "0");
    const f = read(`weeks/2026-${n}.json`);
    const pool = read(`pools/2026-${n}.json`).players;
    for (const t of ["team_table", "lightning_table"]) {
      for (const p of Object.values(f[t].rosters).flat()) {
        const rec = f.recorded.players[p.id];
        if (rec.state === "final") assert.equal(pool[p.id]?.points, rec.points, `Week ${w} ${p.name}`);
      }
    }
  }
});

test("round order: the round's chooser first, then the pick order, wrapping", () => {
  const { weekFile } = build();
  assert.equal(roundOrder(weekFile, league, 0), null);
  weekFile.lightning_table.pick_order = ["Vince", "Art", "Galli", "Kevin", "JohnO", "Mxue", "JD"];
  assert.deepEqual(roundOrder(weekFile, league, 0), ["Vince", "Art", "Galli", "Kevin", "JohnO", "Mxue", "JD"]);
  assert.deepEqual(roundOrder(weekFile, league, 2), ["Galli", "Kevin", "JohnO", "Mxue", "JD", "Vince", "Art"]);
  assert.deepEqual(roundOrder(weekFile, league, 7), roundOrder(weekFile, league, 0));
});

test("taken before a turn: every Team-table player, replaced Team picks, earlier rounds, and earlier picks this round", () => {
  const { weekFile } = build();
  weekFile.lightning_table.pick_order = ["Vince", "Art", "Galli", "Kevin", "JohnO", "Mxue", "JD"];
  weekFile.team_table.replaced = [{ name: "Replaced Guy", id: "R1", team: "AAA" }];
  // round 2 (index 1) starts with Art: Galli picks third, after Art and Galli... Art, then Galli
  const { taken, orderKnown } = takenBefore(weekFile, league, 1, "Galli");
  assert.equal(orderKnown, true);
  assert.ok(taken.has("T-JD-3") && taken.has("R1")); // Team tables and the replaced pick
  assert.ok(OWNERS.every((o) => taken.has(`L-${o}-0`))); // round 1, everyone
  assert.ok(taken.has("L-Art-1")); // Art picked before Galli in round 2
  assert.ok(!taken.has("L-Galli-1") && !taken.has("L-Kevin-1")); // Galli's own pick and later picks are not
  // without a pick order every other owner's pick in the round counts as taken
  delete weekFile.lightning_table.pick_order;
  assert.ok(takenBefore(weekFile, league, 1, "Galli").taken.has("L-Kevin-1"));
  assert.equal(offLimits(weekFile).size, 7 * 5 + 1);
});

test("a Lightning pick on a Team table (or replaced) is warned about", () => {
  const { weekFile } = build();
  assert.deepEqual(lightningOffLimits(weekFile, league), []);
  weekFile.lightning_table.rosters.Kevin[2] = { ...weekFile.team_table.rosters.Art[0] };
  assert.match(lightningOffLimits(weekFile, league)[0], /Kevin's QB3 pick Art T0 is on a Team table/);
});

test("the real season: no Lightning pick was ever a Team-table player", () => {
  for (let w = 1; w <= 13; w++) assert.deepEqual(lightningOffLimits(read(`weeks/2026-${String(w).padStart(2, "0")}.json`), realLeague), [], `Week ${w}`);
});

test("mock turns: the available players at each turn, best season average first, only teams playing", () => {
  const { weekFile } = build();
  weekFile.lightning_table.pick_order = ["Vince", "Art", "Galli", "Kevin", "JohnO", "Mxue", "JD"];
  const players = [
    { id: "x1", name: "Free Back", team: "BBB", pos: "RB" },
    { id: "x2", name: "Bye Back", team: "CCC", pos: "RB" },
    { id: "x3", name: "Good Back", team: "BBB", pos: "RB", injury: "Questionable" },
    { id: "L-Vince-0", name: "Vince L0", team: "AAA", pos: "RB" }, // Vince's real round-1 pick (RB2)
    { id: "T-Art-1", name: "Art T1", team: "AAA", pos: "RB" }, // a Team-table player
  ];
  const turns = mockTurns(weekFile, league, players, { BBB: "vs DDD", AAA: "@ EEE" }, { x1: { games: 3, avg: 5, last3: [5] }, x3: { games: 3, avg: 9, last3: [9] } });
  assert.equal(turns.length, 49);
  const vince1 = turns.find((t) => t.owner === "Vince" && t.round === 1);
  assert.deepEqual(vince1.available.map((p) => p.name), ["Good Back", "Free Back", "Vince L0"]); // no bye team, no Team-table player
  const art1 = turns.find((t) => t.owner === "Art" && t.round === 1);
  assert.ok(!art1.available.some((p) => p.id === "L-Vince-0")); // Vince took him first
  assert.equal(vince1.available[0].injury, "Questionable");
  // saving picks: each must have been available at that turn
  const picks = Object.fromEntries(OWNERS.map((o) => [o, Array(7).fill(null)]));
  picks.Vince[0] = "Good Back";
  const rosters = resolveMockPicks(picks, turns, league);
  assert.deepEqual(rosters.Vince[0], { name: "Good Back", id: "x3", team: "BBB" });
  picks.Art[0] = "Vince L0";
  assert.throws(() => resolveMockPicks(picks, turns, league), /Art round 1 \(RB2\): "Vince L0" was not available/);
});

test("form: season average and the last three weeks from the pools", () => {
  const f = form([{ week: 2, players: { a: { points: 10 } } }, { week: 1, players: { a: { points: 4 }, b: { points: 7 } } }, { week: 3, players: { a: { points: 1 } } }]);
  assert.deepEqual(f.a, { games: 3, avg: 5, last3: [4, 10, 1] });
  assert.deepEqual(f.b, { games: 1, avg: 7, last3: [7] });
});

// a week with an AI mock draft: the AI's pick for each owner in round 1 is a player "AI-<owner>"
function aiWeek(aiPoints, states = {}) {
  const { weekFile, playersById } = build({}, { Art: [10], Mxue: [10], Vince: [10], Kevin: [10], Galli: [10], JD: [10], JohnO: [10] });
  weekFile.ai_draft = { made_at: "2026-12-10T20:00:00Z", rosters: Object.fromEntries(OWNERS.map((o) => [o, [{ name: `AI ${o}`, id: `AI-${o}`, team: "AAA" }, null, null, null, null, null, null]])) };
  for (const o of OWNERS) playersById[`AI-${o}`] = { points: aiPoints[o] ?? 10, state: states[o] ?? "final" };
  return { weekFile, playersById };
}

test("the AI mock draft validates, its players are rostered, and it compares in points", () => {
  const { weekFile, playersById } = aiWeek({ Art: 18, Vince: 4 });
  validateWeekFile(weekFile, league);
  assert.ok(rostered(weekFile).some((p) => p.id === "AI-Art"));
  const r = scoreWeek(weekFile, playersById, league);
  const m = compareMock(weekFile, r, playersById, league);
  assert.deepEqual([m.Art.real, m.Art.ai, m.Art.diff, m.Art.aiBetter], [10, 18, 8, 1]);
  assert.deepEqual([m.Vince.diff, m.Vince.realBetter], [-6, 1]);
  assert.equal(m.Mxue.tied, 1);
  assert.equal(m.Art.rounds.length, 1); // null rounds are skipped
  const html = renderMock(m, weekFile, league, r, "Art");
  // Art's table: Art's row has the AI's pick, highlighted, with the real pick under it; the others are real
  assert.match(html, /<tr class="ai-row"><th scope="row"><a class="owner-link" href="#owner\/Art">Art<\/a><\/th><td class="cell ai win"><span class="pname">AI Art<\/span><span class="pts">18<\/span><span class="ai-pts">real: L0 10 \(\+8\) · tops the column<\/span>/);
  assert.match(html, /<td class="cell final"><span class="pname">Mxue L0<\/span><span class="pts">10<\/span>/); // Mxue's real pick, no longer top
  assert.match(html, /Art with the AI's picks: 18 points vs 10 real \(\+8\); top of 1 column instead of 0\./);
  assert.doesNotMatch(html, /data-mock-owner|Real vs AI/); // the table alone: no tabs, no summary
  assert.doesNotMatch(html, /\$/); // points only
  // the week page's summary: one line per owner, each name linking to that owner's page
  const sum = renderMockSummary(m, weekFile, league);
  assert.match(sum, /<strong><a class="owner-link" href="#owner\/Art">Art<\/a><\/strong>: the AI would have scored 8 more \(10 vs 18\); AI better in 1 of 1 round/);
  assert.match(sum, /<strong><a class="owner-link" href="#owner\/Vince">Vince<\/a><\/strong>: beat the AI by 6/);
  assert.match(sum, /Tap a name to see the AI's table in that owner's seat/);
  assert.doesNotMatch(sum, /<table|\$/);
  // broken drafts are refused
  weekFile.ai_draft.rosters.Art = ["x"];
  assert.throws(() => validateWeekFile(weekFile, league), /ai_draft: Art needs 7 picks/);
});

test("the AI rounds still being played are 'so far', with no diff shown until both are in", () => {
  const { weekFile, playersById } = aiWeek({ Art: 3 }, { Art: "not_started" });
  const r = scoreWeek(weekFile, playersById, league);
  const m = compareMock(weekFile, r, playersById, league);
  assert.equal(m.Art.done, false);
  assert.match(renderMockSummary(m, weekFile, league), /Real vs AI so far/);
});

test("the owner page: real season numbers, and the AI section waits for the first AI draft", () => {
  const files = [];
  for (let w = 1; w <= 13; w++) files.push(read(`weeks/2026-${String(w).padStart(2, "0")}.json`));
  const p = ownerProfile({ owner: "Galli", weekFiles: files, league: realLeague, baseline: read("baseline.json") });
  assert.equal(p.total, -34000);
  assert.equal(p.place, 6);
  assert.deepEqual(p.teamPots, [3, 7, 9, 11]);
  assert.deepEqual(p.thanksgiving, [12]);
  assert.equal(p.columnsPlayed, 91);
  assert.equal(p.ai.rounds, 0);
  const html = renderOwner(p);
  assert.match(html, /<h2>Galli<\/h2>/);
  assert.match(html, /6th of 7 · <span class="neg">−\$340<\/span> after Week 13 · \$817 clear of last place/);
  assert.match(html, /Once the AI starts drafting, it makes a pick/);
  // the Picks facts, from the real season
  assert.match(html, /Best pick of the season: Jahmyr Gibbs, 42 points \(Week 12, Team RB\)/);
  assert.match(html, /Biggest Lightning payday: <span class="pos">\+\$282<\/span> from RB3 in Week 12 \(Rhamondre Stevenson, 37\)/);
  assert.match(html, /Same Team table as someone else: Week 2 \(Art\), Week 7 \(Mxue\)/);
  assert.match(html, /Favorite Lightning picks: Drake Maye \(5\)/);
  assert.doesNotMatch(html, /left on the table/i);
  assert.match(renderOwner(ownerProfile({ owner: "Vince", weekFiles: files, league: realLeague, baseline: read("baseline.json") })), /Last place: buying lunch if it ends now/);
  assert.match(renderOwner(null), /No recorded weeks yet/);
});

test("the owner page counts the AI rounds once a recorded week has an AI mock draft", () => {
  const { weekFile, playersById } = aiWeek({ Galli: 25, JD: 2 });
  weekFile.recorded = { players: playersById };
  const p = ownerProfile({ owner: "Galli", weekFiles: [weekFile], league, baseline: { through_week: 0, totals: Object.fromEntries(OWNERS.map((o) => [o, 0])) } });
  assert.deepEqual([p.ai.rounds, p.ai.aiBetter, p.ai.diff], [1, 1, 15]);
  assert.match(renderOwner(p), /Over 1 round, the AI's picks would have scored 15 more/);
});

test("recording waits for the AI picks' games, but nothing about AI picks blocks the money", () => {
  const { weekFile, playersById } = aiWeek({}, { Art: "not_started" });
  const r = scoreWeek(weekFile, playersById, league);
  assert.equal(r.final, true); // the real tables are done
  assert.throws(() => recordWeek(weekFile, playersById, r, {}), /AI mock picks' games aren't over yet[\s\S]*AI Art \(the AI's RB2 pick for Art\)/);
  playersById["AI-Art"].state = "final";
  const rec = recordWeek(weekFile, playersById, r, {});
  assert.equal(rec.recorded.players["AI-Art"].points, 10); // the AI picks are recorded too
  // an AI pick that didn't play, or moved team, is not one of the blocking checks
  playersById["AI-Vince"] = { points: 0, state: "dnp" };
  assert.ok(!zeros(weekFile, playersById).some((z) => z.name === "AI Vince"));
  assert.deepEqual(teamMismatches(weekFile, { "AI-Vince": "ZZZ" }), []);
  assert.equal(tablePlayers(weekFile).length, rostered(weekFile).length - 7);
});

test("games only the AI picks are in: loaded, but left out of the real checks", () => {
  const { weekFile } = aiWeek({});
  weekFile.ai_draft.rosters.Art[0] = { name: "Far Away", id: "FAR", team: "ZZZ" };
  const scoreboard = { games: [{ id: "g1", teams: ["AAA", "BBB"], phase: "done" }, { id: "g2", teams: ["ZZZ", "YYY"], phase: "done" }], byeTeams: [] };
  assert.deepEqual(relevantGames(weekFile, scoreboard).map((g) => g.id), ["g1", "g2"]);
  assert.deepEqual(relevantGames(weekFile, scoreboard, { ai: false }).map((g) => g.id), ["g1"]);
  const gamesById = { g2: { stats: {}, twoPt: [], twoPtIssues: [{ play: "p", problem: "x", text: "y" }] } };
  assert.deepEqual(twoPtWarnings(weekFile, scoreboard, gamesById), []); // an AI-only game's 2-pt issue
});

test("the mock table uses the validated pick order: a broken one falls back to league order with every owner", () => {
  const { weekFile, playersById } = aiWeek({ Art: 18 });
  weekFile.lightning_table.pick_order = ["Art", "Art"]; // broken
  const r = scoreWeek(weekFile, playersById, league);
  const html = renderMock(compareMock(weekFile, r, playersById, league), weekFile, league, r, "Art");
  for (const o of OWNERS) assert.match(html, new RegExp(`href="#owner/${o}"`));
});

test("owners without any AI pick get no summary line; the page says 'before kickoff' only when it was", () => {
  const { weekFile, playersById } = aiWeek({});
  weekFile.ai_draft.rosters.JD = Array(7).fill(null);
  const r = scoreWeek(weekFile, playersById, league);
  const m = compareMock(weekFile, r, playersById, league);
  assert.equal(m.JD, undefined);
  assert.doesNotMatch(renderMockSummary(m, weekFile, league), /#owner\/JD/);
  weekFile.ai_draft.first_kickoff = "2026-12-11T01:15:00Z";
  assert.equal(draftedBeforeKickoff(weekFile.ai_draft), true); // made 20:00Z the day before
  assert.match(renderMock(m, weekFile, league, r, "Art"), /ET, before kickoff\./);
  weekFile.ai_draft.first_kickoff = "2026-12-10T18:00:00Z";
  assert.equal(draftedBeforeKickoff(weekFile.ai_draft), false);
  assert.match(renderMock(m, weekFile, league, r, "Art"), /not confirmed as before kickoff/);
  assert.equal(draftedBeforeKickoff({ made_at: "x" }), false);
});

test("AI picks that are no longer valid for their turn are reported", () => {
  const { weekFile } = aiWeek({});
  assert.deepEqual(mockProblems(weekFile, league), []);
  weekFile.ai_draft.rosters.Kevin[0] = { ...weekFile.team_table.rosters.Art[0] }; // a Team-table player
  assert.match(mockProblems(weekFile, league)[0], /the AI's RB2 pick for Kevin, Art T0, wasn't available at that turn/);
});

test("bad week-file data is refused: a broken replaced list or AI draft", () => {
  const { weekFile } = build();
  weekFile.team_table.replaced = ["Somebody"];
  assert.throws(() => validateWeekFile(weekFile, league), /team_table.replaced must be a list of resolved players/);
  delete weekFile.team_table.replaced;
  weekFile.ai_draft = { rosters: {} };
  assert.throws(() => validateWeekFile(weekFile, league), /ai_draft needs made_at and rosters/);
});

test("resolve keeps the replaced Team-table picks; the CLI understands mock and pool", () => {
  const roster = [
    { id: "1", name: "Rep Laced", team: "AAA", pos: "RB" },
    ...OWNERS.flatMap((o) => [...Array(7)].map((_, i) => ({ id: `${o}${i}`, name: `${o} P${i}`, team: "AAA", pos: "RB" }))),
  ];
  const table = (n) => ({ columns: Array(n).fill("RB"), rosters: Object.fromEntries(OWNERS.map((o) => [o, [...Array(n)].map((_, i) => `${o} P${i}`)])) });
  const draft = { season: 2026, week: 14, team_table: { ...table(5), replaced: ["Rep Laced"] }, lightning_table: table(7) };
  // the Lightning picks reuse the Team-table names in this toy draft, so only check the replaced list
  const w = resolveDraft(draft, roster, null);
  assert.deepEqual(w.team_table.replaced, [{ name: "Rep Laced", id: "1", team: "AAA" }]);
  assert.deepEqual(parseArgs(["mock", "2026", "14"]), { cmd: "mock", season: 2026, week: 14, picks: null });
  assert.deepEqual(parseArgs(["mock", "2026", "14", "--picks", "p.json"]), { cmd: "mock", season: 2026, week: 14, picks: "p.json" });
  assert.equal(parseArgs(["mock", "2026", "14", "--other"]), null);
  assert.deepEqual(parseArgs(["pool", "2026", "13"]), { cmd: "pool", season: 2026, week: 13 });
});

test("saving AI picks: wrong counts and unavailable names are refused, with every problem listed", () => {
  const turns = OWNERS.flatMap((o) => [1, 2].map((round) => ({ owner: o, round, column: "RB2", available: [{ id: "a", name: "Same Name", team: "X" }, { id: "b", name: "Same Name", team: "Y" }] })));
  const picks = Object.fromEntries(OWNERS.map((o) => [o, [null, null]]));
  picks.Art = ["Same Name", null];
  picks.JD = [null];
  assert.throws(() => resolveMockPicks(picks, turns, league), (err) => /JD: needs 2 picks/.test(err.message) && /Art round 1 \(RB2\): "Same Name" matches several available players/.test(err.message));
});

test("the owner page shows the AI in their seat, with a caption, for the latest AI week", () => {
  const { weekFile, playersById } = aiWeek({ Galli: 25 });
  weekFile.recorded = { players: playersById };
  const html = renderOwner(ownerProfile({ owner: "Galli", weekFiles: [weekFile], league, baseline: { through_week: 0, totals: Object.fromEntries(OWNERS.map((o) => [o, 0])) } }));
  assert.match(html, /The AI in your seat<\/h3>[\s\S]*<h4>Week 9<\/h4>/);
  assert.match(html, /only your picks swapped for what the AI would have picked at the same turns, in the same position in the draft/);
  assert.match(html, /<div class="owner-mock">[\s\S]*<td class="cell ai win"><span class="pname">AI Galli<\/span>/);
});

test("the owner page shows this week's AI table live, first, and keeps it out of the record", () => {
  const zero = { through_week: 0, totals: Object.fromEntries(OWNERS.map((o) => [o, 0])) };
  const old = aiWeek({ Galli: 25 });
  old.weekFile.recorded = { players: old.playersById };
  const now = aiWeek({ Galli: 40 });
  now.weekFile.week = 10;
  const result = scoreWeek(now.weekFile, now.playersById, league);
  const p = ownerProfile({ owner: "Galli", weekFiles: [old.weekFile, now.weekFile], league, baseline: zero, current: { weekFile: now.weekFile, result, players: now.playersById } });
  assert.deepEqual(p.aiTables.map((t) => [t.week, t.live]), [[10, true], [9, false]]);
  assert.deepEqual(p.ai.weeks.map((w) => w.week), [9]); // the live week isn't in the record
  const html = renderOwner(p);
  assert.match(html, /<h4>Week 10 \(this week\)<\/h4><div class="owner-mock">/);
  assert.match(html, /<details class="owner-mock-old"><summary>Week 9<\/summary>/);
  assert.match(html, /joins your record above once the week is recorded/);
  // a recorded current week isn't shown twice
  now.weekFile.recorded = { players: now.playersById };
  const q = ownerProfile({ owner: "Galli", weekFiles: [old.weekFile, now.weekFile], league, baseline: zero, current: { weekFile: now.weekFile, result, players: now.playersById } });
  assert.deepEqual(q.aiTables.map((t) => [t.week, t.live]), [[10, false], [9, false]]);
});

test("before kickoff the AI line says no games have started, not 0 vs 0", () => {
  const { weekFile, playersById } = aiWeek({});
  for (const pl of Object.values(playersById)) Object.assign(pl, { points: 0, state: "not_started" });
  const r = scoreWeek(weekFile, playersById, league);
  const html = renderMock(compareMock(weekFile, r, playersById, league), weekFile, league, r, "Art");
  assert.match(html, /Art with the AI's picks: no games have started yet/);
  assert.doesNotMatch(html, /0 points vs 0 real/);
  // the week page: just that the AI has picked, with links to the owner pages
  const sum = renderMockSummary(compareMock(weekFile, r, playersById, league), weekFile, league);
  assert.match(sum, /The AI has made a pick at every owner's Lightning turn/);
  assert.match(sum, /No games have started yet\. Tap a name to see the AI in that owner's seat: .*href="#owner\/Art"/);
  assert.doesNotMatch(sum, /Real vs AI|<table/);
});

test("an AI pick whose game didn't load ('unknown') never holds up recording", () => {
  const { weekFile, playersById } = aiWeek({}, { Art: "unknown" });
  const r = scoreWeek(weekFile, playersById, league);
  const rec = recordWeek(weekFile, playersById, r, {});
  assert.equal(rec.recorded.players["AI-Art"].state, "unknown");
  playersById["AI-Vince"].state = "live";
  assert.throws(() => recordWeek(weekFile, playersById, r, {}), /AI Vince/);
});
