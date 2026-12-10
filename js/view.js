// The page's model: scores every week (recorded ones from their file, the rest live from ESPN),
// keeps the last good live result when ESPN is unreachable, and says when to refresh next.
// No DOM here; js/app.js renders the model.
import { scoreWeek, standings, defaultWeek, derivePlayers, relevantGames, validateWeekFile } from "./scoring.js";
import { loadLive, nextPollMs, fetchCurrentScoreboard, tickerPollMs } from "./espn.js";

const RETRY_MS = 60000;
const IDLE_MS = 30 * 60000; // the slowest the page ever checks again while open
const keyOf = (w) => `${w.season}-${w.week}`;

// index.json must be a list of {season, week}; anything else is reported by file name.
export function checkIndex(index) {
  const ok = Array.isArray(index) && index.every((w) => Number.isInteger(w?.season) && Number.isInteger(w?.week));
  if (!ok) throw new Error("data/weeks/index.json must be a list of {season, week} entries");
}

// The recorded week file already loaded for this index entry, or null. A recorded week does not
// change, so a refresh reuses it instead of downloading it again; reloading the page re-reads it.
// Unrecorded weeks are always downloaded again, so a week being recorded shows up.
export function keptRecorded(entry, previous) {
  return previous?.weekFiles.find((f) => f.season === entry.season && f.week === entry.week && f.recorded) ?? null;
}

// `previous` is the state being replaced after the data files were re-read: finished-game
// summaries and the last good live results carry over.
export function newState({ league, baseline, weekFiles, banter = null }, previous = null) {
  return {
    league,
    baseline,
    banter, // data/banter.json, the league commentary for the ticker (or null)
    weekFiles: [...weekFiles].sort((a, b) => a.season - b.season || a.week - b.week),
    caches: previous?.caches ?? new Map(), // week key -> Map of finished game summaries
    last: previous?.last ?? new Map(), // week key -> {result, errors, at} from the last successful live load
    dataFrom: previous?.dataFrom ?? null, // when any live data last loaded successfully
  };
}

const startedAny = (result) =>
  Boolean(result) && (result.team.started || result.lightning.columns.some((c) => c.started) || Boolean(result.thanksgiving?.started));

export async function refresh(state, fetchFn, now = new Date()) {
  const { league, baseline } = state;
  const weeks = [];
  const polls = [];
  // The live score ticker's request (below) starts now, alongside the weeks, so it never holds
  // up the tables.
  const ticker = fetchCurrentScoreboard(fetchFn).then(
    (scoreboard) => ({ scoreboard }),
    () => ({ failed: true }),
  );
  for (const weekFile of state.weekFiles) {
    const key = keyOf(weekFile);
    const w = {
      season: weekFile.season,
      week: weekFile.week,
      recorded: Boolean(weekFile.recorded),
      result: null,
      errors: [],
      problem: null,
      started: false,
      unavailable: false, // live stats could not be reached on this refresh
      dataFrom: null, // when this week's live numbers were loaded
    };
    weeks.push(w);
    try {
      validateWeekFile(weekFile, league);
      if (w.recorded) {
        w.result = scoreWeek(weekFile, weekFile.recorded.players, league);
        w.players = weekFile.recorded.players;
        continue;
      }
      if (!state.caches.has(key)) state.caches.set(key, new Map());
      let live = null;
      try {
        live = await loadLive(weekFile, fetchFn, state.caches.get(key));
      } catch {
        w.unavailable = true;
        polls.push(RETRY_MS);
      }
      if (live) {
        polls.push(RETRY_MS); // replaced below once the week has been scored
        const players = derivePlayers(weekFile, live.scoreboard, live.gamesById);
        // a game only the AI mock draft's picks are in isn't one of "our" games for the warning
        const realGames = new Set(relevantGames(weekFile, live.scoreboard, { ai: false }).map((g) => g.id));
        const errors = live.errors.filter((_, i) => realGames.has(live.failed?.[i]) || !live.failed);
        state.last.set(key, { result: scoreWeek(weekFile, players, league), players, errors, at: now, scoreboard: live.scoreboard });
        state.dataFrom = now;
        // our players' games set the pace; any NFL game being played also refreshes every
        // minute, so the score ticker stays current (the scoreboard is a single request)
        const ours = nextPollMs(relevantGames(weekFile, live.scoreboard));
        const anyLive = live.scoreboard.games.some((g) => g.phase === "in") ? 60000 : null;
        const due = [ours, anyLive].filter((p) => p !== null);
        polls[polls.length - 1] = errors.length ? RETRY_MS : due.length ? Math.min(...due) : null;
      }
      const kept = state.last.get(key);
      if (kept) {
        w.result = kept.result;
        w.players = kept.players ?? {};
        w.errors = kept.errors;
        w.dataFrom = kept.at;
        w.scoreboard = kept.scoreboard ?? null; // every NFL game this week, for the banner ticker
      } else {
        // Nothing loaded yet: the rosters can still be shown, every player unknown, no money.
        w.placeholder = scoreWeek(weekFile, {}, league);
      }
    } catch (err) {
      w.problem = err.message;
    } finally {
      w.started = startedAny(w.result);
    }
  }

  let table = null;
  let standingsProblem = null;
  try {
    const rows = weeks.map((w) => ({
      week: w.week,
      recorded: w.recorded,
      final: w.result?.final ?? false,
      settlement: w.result?.settlement ?? null,
    }));
    table = standings(baseline, rows, league);
  } catch (err) {
    standingsProblem = err.message;
  }

  // The live score ticker's week:
  //  - ESPN's current NFL week, so a Thursday game shows even before that week's tables are on
  //    the site;
  //  - but a week on the site with a game being played wins when ESPN's current week has nothing
  //    live (ESPN can be slow to move on, e.g. a Wednesday game before it has switched);
  //  - and when ESPN can't be reached, the site's week.
  // Nothing else depends on it.
  const current = await ticker;
  const live = (sb) => Boolean(sb?.games?.some((g) => g.phase === "in"));
  // of the site's unrecorded weeks: the latest with a game on, else the latest
  const open = weeks.filter((w) => !w.recorded && w.scoreboard);
  const siteWeek = (open.filter((w) => live(w.scoreboard)).at(-1) ?? open.at(-1))?.scoreboard ?? null;
  let tickerScoreboard;
  if (current.failed) tickerScoreboard = siteWeek;
  else if (!live(current.scoreboard) && live(siteWeek)) tickerScoreboard = siteWeek;
  else tickerScoreboard = current.scoreboard;
  // A failed request tries again in a minute (a game may be on). Otherwise never stop looking
  // altogether: with nothing on and nothing scheduled (ESPN still showing a finished week),
  // check again in half an hour, so a tab left open on a computer all week still notices
  // Thursday's game. Phones reload when the tab comes back.
  polls.push(current.failed ? RETRY_MS : (tickerPollMs(tickerScoreboard, now) ?? IDLE_MS));

  const due = polls.filter((p) => p !== null);
  return {
    weeks,
    standings: table,
    standingsProblem,
    pollMs: due.length ? Math.min(...due) : null,
    tickerScoreboard,
    unavailable: weeks.some((w) => w.unavailable),
    dataFrom: state.dataFrom,
    gameErrors: weeks.some((w) => w.errors.length > 0),
    defaultWeek: defaultWeek(weeks.map((w) => ({ week: w.week, recorded: w.recorded, started: w.started }))),
  };
}

// One line describing the selected week.
export function statusLine(week) {
  const name = `Week ${week.week}`;
  if (week.problem) return `${name} cannot be shown: ${week.problem}`;
  if (week.recorded) return `${name} · final`;
  if (!week.result) return `${name} · scores not loaded yet`;
  if (week.result.final) return `${name} · final (not yet recorded by the scorekeeper)`;
  if (!week.started) return `${name} · not started`;
  if (week.errors.length) return `${name} · provisional — some games could not be loaded`;
  return `${name} · provisional — games still to finish`;
}

// Warnings to show above the tables for the selected week. `fmtTime` formats a Date.
export function bannerLines(model, week, fmtTime) {
  const lines = [];
  if (week?.unavailable) {
    lines.push(week.dataFrom ? `Live stats unavailable — showing data from ${fmtTime(week.dataFrom)}` : "Live stats unavailable — no scores yet");
  }
  for (const other of model.weeks) {
    if (other !== week && other.unavailable) lines.push(`Live stats unavailable for Week ${other.week}`);
  }
  if (week?.errors.length) lines.push("Some games could not be loaded; their players show “?”.");
  return lines;
}
