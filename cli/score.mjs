#!/usr/bin/env node
// League scoring CLI. Run through `npm run score -- ...` (adds --use-system-ca, which this
// network's proxy certificate needs).
//
//   npm run score -- resolve <draft.json> [--out <file>]   resolve names to ESPN players
//   npm run score -- <season> <week>                       print tables, settlement, standings
//   npm run score -- <season> <week> --record              freeze a final week into its week file
import { readFile, writeFile, rename } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { scoreWeek, standings, derivePlayers, relevantGames, validateWeekFile, twoPtWarnings, pickOrder, pickOrderProblem, onEveryTeamTable, thanksgivingProblems } from "../js/scoring.js";
import { loadLive, fetchRosters, fetchScoreboard, playedTeams, API } from "../js/espn.js";
import { banterStale } from "../js/banter.js";
import { poolFromSummary } from "../js/pool.js";
import { form, mockTurns, resolveMockPicks, mockProblems } from "../js/mock.js";
import { lightningOffLimits, duplicatePicks } from "../js/draft.js";
import { assertReplaceable, resolveDraft, applyPlayedTeams, recordWeek, zeros, teamMismatches, formatWeek, gatherWeeks, assertWeekIdentity, parseArgs } from "./lib.mjs";

const DATA = fileURLToPath(new URL("../data/", import.meta.url));
const weekName = (season, week) => `${season}-${String(week).padStart(2, "0")}.json`;
const weekPath = (season, week) => path.join(DATA, "weeks", weekName(season, week));

async function readJson(file) {
  let text;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    throw new Error(`cannot read ${file}: ${err.code ?? err.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`${file} is not valid JSON: ${err.message}`);
  }
}

// Write via a temporary file so a crash cannot leave a half-written data file.
async function writeJson(file, data) {
  await writeFile(`${file}.tmp`, JSON.stringify(data, null, 1) + "\n");
  await rename(`${file}.tmp`, file);
}

async function fetchFn(url) {
  let r;
  try {
    r = await fetch(url);
  } catch (err) {
    throw new Error(`${url}: ${err.cause?.code ?? err.cause?.message ?? err.message}`);
  }
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

// The week's player pool (js/pool.js) from every finished game's box score, for the owner pages
// and the AI mock draft: data/pools/<season>-<NN>.json.
async function writePool(season, week, { replace = false } = {}) {
  const scoreboard = await fetchScoreboard(season, week, fetchFn);
  const file = path.join(DATA, "pools", weekName(season, week));
  // a pool that already has every game is finished: only --record (re-)writes it
  const old = await readJson(file).catch(() => null);
  if (!replace && old?.games >= scoreboard.games.length) throw new Error(`Not saved: data/pools/${weekName(season, week)} already has all ${old.games} games. To rebuild it, delete the file first.`);
  const done = scoreboard.games.filter((g) => g.phase === "done");
  const posById = Object.fromEntries((await fetchRosters(fetchFn)).map((p) => [p.id, p.pos]));
  const players = {};
  for (const g of done) Object.assign(players, poolFromSummary(await fetchFn(`${API}/summary?event=${g.id}`), posById));
  await writeJson(file, { season, week, games: done.length, players });
  return { file, games: done.length, all: scoreboard.games.length, players: Object.keys(players).length };
}

async function cmdPool({ season, week }) {
  const p = await writePool(season, week);
  console.log(`Wrote ${path.relative(process.cwd(), p.file)}: ${p.players} players from ${p.games} of ${p.all} games`);
  if (p.games < p.all) console.log(`WARNING: ${p.all - p.games} game(s) not finished: run this again once they are`);
}

// The AI mock draft (RULES.md scorekeeping): list each owner's Lightning turns with the players
// available there, or save the AI's picks (--picks) before the week's first kickoff.
async function cmdMock({ season, week, picks }) {
  const league = await readJson(path.join(DATA, "league.json"));
  const file = weekPath(season, week);
  const weekFile = await readJson(file);
  assertWeekIdentity(weekFile, season, week, weekName(season, week));
  if (weekFile.recorded) throw new Error(`Week ${week} is already recorded: too late for the AI mock draft`);
  const scoreboard = await fetchScoreboard(season, week, fetchFn);
  const started = scoreboard.games.filter((g) => g.phase !== "pre");
  const opponents = {};
  for (const g of scoreboard.games) if (g.teams.length === 2) (opponents[g.teams[0]] = `${g.home === g.teams[0] ? "vs" : "@"} ${g.teams[1]}`), (opponents[g.teams[1]] = `${g.home === g.teams[1] ? "vs" : "@"} ${g.teams[0]}`);
  const players = await fetchRosters(fetchFn);
  const pools = [];
  for (let w = 1; w < week; w++) {
    const p = await readJson(path.join(DATA, "pools", weekName(season, w))).catch(() => null);
    if (p) pools.push(p);
  }
  const turns = mockTurns(weekFile, league, players, opponents, form(pools));
  if (!picks) {
    if (started.length) console.log(`WARNING: ${started.length} game(s) already started: picks can no longer be saved for this week\n`);
    for (const t of turns) {
      console.log(`${t.owner} round ${t.round} ${t.column}  (real pick: ${weekFile.lightning_table.rosters[t.owner][t.round - 1].name})`);
      for (const p of t.available.slice(0, 12)) {
        console.log(`   ${p.name} (${p.team} ${p.opp})  avg ${p.avg} in ${p.games} wk  last ${p.last3.join("/") || "-"}${p.injury ? `  [${p.injury}]` : ""}`);
      }
    }
    return;
  }
  if (started.length) throw new Error(`Not saved: ${started.length} of this week's games have already started (the AI picks before kickoff)`);
  const rosters = resolveMockPicks(await readJson(path.resolve(process.cwd(), picks)), turns, league);
  const first = scoreboard.games.map((g) => g.kickoff).filter(Boolean).sort()[0] ?? null;
  await writeJson(file, { ...weekFile, ai_draft: { made_at: new Date().toISOString(), first_kickoff: first, rosters } });
  console.log("Now commit and push the AI picks on their own, before the first kickoff (GitHub's push time is the proof).");
  console.log(`Saved the AI mock draft in data/weeks/${weekName(season, week)}`);
}

async function currentTeams() {
  return Object.fromEntries((await fetchRosters(fetchFn)).map((p) => [p.id, p.team]));
}

async function cmdResolve({ draft: draftArg, out }) {
  const league = await readJson(path.join(DATA, "league.json"));
  const draft = await readJson(path.resolve(process.cwd(), draftArg));
  // refuse a locked week before anything else
  const existing = out
    ? assertReplaceable(
        await readFile(path.resolve(process.cwd(), out), "utf8").catch((err) => {
          if (err.code === "ENOENT") return null;
          throw new Error(`cannot read ${out}: ${err.code ?? err.message}`);
        }),
        out,
        draft,
      )
    : null;
  const resolved = resolveDraft(draft, await fetchRosters(fetchFn), league);
  // If some of the week's games have already been played, use the team each player played for.
  const scoreboard = await fetchScoreboard(resolved.season, resolved.week, fetchFn);
  const played = {};
  for (const g of scoreboard.games.filter((g) => g.phase === "in" || g.phase === "done")) {
    Object.assign(played, playedTeams(await fetchFn(`${API}/summary?event=${g.id}`)));
  }
  const { weekFile, changes } = applyPlayedTeams(resolved, played);
  const orderProblem = pickOrderProblem(weekFile, league);
  if (orderProblem) console.error(`WARNING: ${orderProblem}`);
  for (const name of onEveryTeamTable(weekFile, league)) console.error(`WARNING: ${name} is on all ${league.owners.length} Team tables (RULES.md rule 3: everyone re-picks)`);
  for (const p of thanksgivingProblems(weekFile, league, scoreboard)) console.error(`WARNING: ${p} (RULES.md rule 6)`);
  for (const p of [...lightningOffLimits(weekFile, league), ...duplicatePicks(weekFile, league)]) console.error(`WARNING: ${p}`);
  for (const c of changes) console.error(`Note: ${c.name} is on ${c.from} now but played this week for ${c.to}; using ${c.to}.`);
  if (out) {
    // a week file that already has the AI's mock draft keeps it (it can't be redone after kickoff)
    if (existing?.ai_draft) {
      const rounds = weekFile.lightning_table.columns.length;
      const fits = league.owners.every((o) => existing.ai_draft.rosters?.[o.key]?.length === rounds);
      if (fits) {
        weekFile.ai_draft = existing.ai_draft;
        validateWeekFile(weekFile, league);
        console.error("Note: kept the AI mock draft already in that file.");
        for (const p of mockProblems(weekFile, league)) console.error(`WARNING: AI PICK: ${p}`);
      } else {
        console.error(`WARNING: AI PICK: the AI mock draft in that file doesn't fit the Lightning table any more (${rounds} rounds now), so it was dropped`);
      }
    }
    await writeJson(path.resolve(process.cwd(), out), weekFile);
    console.log(`Resolved ${weekFile.season} week ${weekFile.week} -> ${out}`);
  } else {
    process.stdout.write(JSON.stringify(weekFile, null, 1) + "\n");
  }
}

async function cmdWeek({ season, week, record }) {
  const league = await readJson(path.join(DATA, "league.json"));
  const baseline = await readJson(path.join(DATA, "baseline.json"));
  const index = await readJson(path.join(DATA, "weeks", "index.json"));
  if (!index.some((w) => w.season === season && w.week === week)) {
    throw new Error(`${season} week ${week} is not in data/weeks/index.json`);
  }

  // Score one week: from its recorded results if it has them, otherwise live from ESPN.
  const load = async (entry) => {
    const weekFile = await readJson(weekPath(entry.season, entry.week));
    assertWeekIdentity(weekFile, entry.season, entry.week, weekName(entry.season, entry.week));
    if (weekFile.recorded) {
      const players = weekFile.recorded.players;
      return { weekFile, players, result: scoreWeek(weekFile, players, league), errors: [] };
    }
    const live = await loadLive(weekFile, fetchFn);
    const players = derivePlayers(weekFile, live.scoreboard, live.gamesById);
    const twoPt = twoPtWarnings(weekFile, live.scoreboard, live.gamesById);
    // a game only the AI mock draft's picks are in never blocks recording
    const real = new Set(relevantGames(weekFile, live.scoreboard, { ai: false }).map((g) => g.id));
    const blocking = live.errors.filter((_, i) => real.has(live.failed[i]));
    const aiOnly = live.errors.filter((_, i) => !real.has(live.failed[i]));
    return { weekFile, players, result: scoreWeek(weekFile, players, league), errors: blocking, aiErrors: aiOnly, twoPt, scoreboard: live.scoreboard };
  };
  const { weeks, selected, warnings } = await gatherWeeks(index.filter((w) => w.season === season), week, load);
  const { weekFile, players, result, errors, twoPt = [], aiErrors = [] } = selected;

  const status = weekFile.recorded ? "recorded" : result.final ? "final, not recorded" : "provisional";
  console.log(`${season} week ${week} (${status})\n`);
  console.log(formatWeek(result, standings(baseline, weeks, league), league, pickOrder(weekFile, league)));
  const orderProblem = pickOrderProblem(weekFile, league);
  if (orderProblem) console.log(`\nWARNING: ${orderProblem}`);
  for (const name of onEveryTeamTable(weekFile, league)) console.log(`\nWARNING: ${name} is on all ${league.owners.length} Team tables (RULES.md rule 3: everyone re-picks)`);
  for (const p of thanksgivingProblems(weekFile, league, selected.scoreboard ?? null)) console.log(`\nWARNING: ${p} (RULES.md rule 6)`);
  for (const p of [...lightningOffLimits(weekFile, league), ...duplicatePicks(weekFile, league)]) console.log(`\nWARNING: ${p}`);
  for (const w of warnings) console.log(`\nWARNING: ${w}`);
  for (const e of errors) console.log(`\nWARNING: could not load ${e}`);
  for (const e of aiErrors) console.log(`\nAI PICK: could not load ${e} (only the AI mock draft's picks are in it; it doesn't block recording)`);
  for (const p of mockProblems(weekFile, league)) console.log(`\nAI PICK: ${p}`);
  for (const t of twoPt) console.log(`\n2-PT CHECK: ${t}`);
  if (twoPt.length) console.log("Settle each one with a two_pt_fixes entry in the week file (see RULES.md).");

  // the hand-written commentary's reminder: once, at the end (after recording, if recording)
  const latest = Math.max(0, ...weeks.filter((w) => w.recorded).map((w) => w.week));
  if (weekFile.recorded) {
    if (record) throw new Error(`Week ${week} is already recorded. To re-record, delete "recorded" from its week file first.`);
    await warnStaleBanter(latest);
    return;
  }
  const teams = await currentTeams();
  for (const m of teamMismatches(weekFile, teams)) {
    console.log(`\nWARNING: ${m.name} is ${m.team} in the week file but ESPN now lists ${m.current}`);
  }
  if (!record) {
    await warnStaleBanter(latest);
    return;
  }

  if (errors.length) throw new Error("Not recording: some games could not be loaded.");
  if (twoPt.length) throw new Error("Not recording: settle the 2-PT CHECK items above first.");
  const recorded = recordWeek(weekFile, players, result, teams);
  const zero = zeros(weekFile, players);
  console.log(zero.length ? "\nScored 0 for not playing (confirm each is real):" : "\nNo DNP or BYE players.");
  for (const z of zero) console.log(`  ${z.name} (${z.team}) ${z.state.toUpperCase()}`);
  await writeJson(weekPath(season, week), recorded);
  console.log(`\nRecorded week ${week} in data/weeks/${weekName(season, week)}`);
  try {
    const p = await writePool(season, week, { replace: true });
    console.log(`Player pool: ${path.relative(process.cwd(), p.file)} (${p.players} players)`);
    if (p.games < p.all) console.log(`\nWARNING: ${p.all - p.games} game(s) not finished, so the pool is missing them: run npm run score -- pool ${season} ${week} once they are`);
  } catch (err) {
    console.log(`\nWARNING: the week's player pool was not written (${err.message}): run npm run score -- pool ${season} ${week}`);
  }
  await warnStaleBanter(Math.max(latest, week));
}

// The hand-written ticker commentary quotes season numbers: say when a newer week is recorded.
async function warnStaleBanter(latestRecorded) {
  const banter = await readJson(path.join(DATA, "banter.json")).catch(() => null);
  const stale = banterStale(banter, latestRecorded);
  if (stale) console.log(`\nWARNING: ${stale}`);
}

const parsed = parseArgs(process.argv.slice(2));
try {
  if (!parsed) {
    console.log("usage:\n  npm run score -- resolve <draft.json> [--out <file>]\n  npm run score -- <season> <week> [--record]\n  npm run score -- pool <season> <week>\n  npm run score -- mock <season> <week> [--picks <file.json>]");
    process.exitCode = 2;
  } else if (parsed.cmd === "mock") {
    await cmdMock(parsed);
  } else if (parsed.cmd === "pool") {
    await cmdPool(parsed);
  } else if (parsed.cmd === "resolve") {
    await cmdResolve(parsed);
  } else {
    await cmdWeek(parsed);
  }
} catch (err) {
  console.error(`ERROR: ${err.message}`);
  process.exitCode = 1;
}
