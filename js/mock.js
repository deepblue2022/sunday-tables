// The AI mock draft (RULES.md scorekeeping: "AI mock draft"). Before kickoff the AI makes one pick
// at each owner's Lightning turn from the players still available there; after the games each
// pick is compared with the owner's real one, in points. Each round stands on its own: only that
// owner's pick changes. Pure functions, no DOM, no fetching.
import { columnPosition, tablePosition } from "./pool.js";
import { roundOrder, takenBefore } from "./draft.js";

// Season form from the recorded weeks' pools: {id: {games, avg, last3}} (points under league rules).
export function form(pools) {
  const by = {};
  for (const pool of [...pools].sort((a, b) => a.week - b.week)) {
    for (const [id, p] of Object.entries(pool.players ?? {})) (by[id] ??= []).push(p.points);
  }
  const out = {};
  for (const [id, pts] of Object.entries(by)) {
    const avg = pts.reduce((a, b) => a + b, 0) / pts.length;
    const last = pts.slice(-3);
    out[id] = { games: pts.length, avg: Math.round(avg * 10) / 10, last3: last };
  }
  return out;
}

// Every owner's Lightning turns, in draft order, with the players available at each:
// [{owner, round (1-based), column, pos, available: [{id, name, team, injury?, opp?, games, avg, last3}]}].
// `players` are ESPN roster players ({id, name, team, pos, injury?}); `opponents` maps a team to its
// opponent this week (teams not playing are left out).
export function mockTurns(weekFile, league, players, opponents, seasonForm = {}) {
  const lt = weekFile.lightning_table;
  const turns = [];
  lt.columns.forEach((column, i) => {
    const pos = columnPosition(column);
    const order = roundOrder(weekFile, league, i) ?? league.owners.map((o) => o.key);
    for (const owner of order) {
      const { taken } = takenBefore(weekFile, league, i, owner);
      const available = players
        .filter((p) => tablePosition(p.pos) === pos && !taken.has(p.id) && opponents[p.team])
        .map((p) => ({ ...p, opp: opponents[p.team], ...(seasonForm[p.id] ?? { games: 0, avg: 0, last3: [] }) }))
        .sort((a, b) => b.avg - a.avg || b.games - a.games || a.name.localeCompare(b.name));
      turns.push({ owner, round: i + 1, column, pos, available });
    }
  });
  return turns;
}

// The AI's picks by name ({owner: [name or null per round]}) -> ai_draft rosters of resolved
// players, checking each was available at that owner's turn. Throws with every problem at once.
export function resolveMockPicks(picks, turns, league) {
  const problems = [];
  const rosters = {};
  const rounds = Math.max(...turns.map((t) => t.round));
  for (const o of league.owners) {
    const names = picks?.[o.key];
    if (!Array.isArray(names) || names.length !== rounds) {
      problems.push(`${o.key}: needs ${rounds} picks (null to skip a round)`);
      continue;
    }
    rosters[o.key] = names.map((name, i) => {
      if (name === null) return null;
      const turn = turns.find((t) => t.owner === o.key && t.round === i + 1);
      const hits = turn.available.filter((p) => p.name === name);
      if (hits.length === 1) return { name: hits[0].name, id: hits[0].id, team: hits[0].team };
      problems.push(`${o.key} round ${i + 1} (${turn.column}): "${name}" ${hits.length ? "matches several available players" : "was not available at that turn"}`);
      return null;
    });
  }
  if (problems.length) throw new Error(`AI picks not saved:\n  ${problems.join("\n  ")}`);
  return rosters;
}

// Real vs AI, round by round, in points: {owner: {rounds: [{round, column, real, ai, diff, done,
// same}], real, ai, diff, aiBetter, realBetter, tied, done}} for owners with at least one AI pick.
// Rounds without an AI pick are left out. The sums include rounds still being played (their
// current points); `done` says whether every round's two players are finished.
export function compareMock(weekFile, result, playersById, league) {
  const ai = weekFile.ai_draft?.rosters;
  if (!ai) return null;
  const settled = (s) => s === "final" || s === "dnp" || s === "bye";
  const out = {};
  for (const o of league.owners) {
    const rounds = [];
    weekFile.lightning_table.columns.forEach((column, i) => {
      const realCell = result.lightning.columns[i].cells[o.key];
      const pick = ai[o.key][i];
      if (!pick) return;
      const aiPlayer = playersById[pick.id] ?? { points: 0, state: "unknown" };
      const both = settled(realCell.state) && settled(aiPlayer.state);
      rounds.push({
        round: i + 1,
        column,
        real: { name: realCell.name, points: realCell.points, state: realCell.state },
        ai: { name: pick.name, team: pick.team, points: aiPlayer.points, state: aiPlayer.state },
        diff: aiPlayer.points - realCell.points,
        done: both,
        same: pick.id === weekFile.lightning_table.rosters[o.key][i].id,
      });
    });
    if (!rounds.length) continue;
    const sum = (f) => rounds.reduce((a, r) => a + f(r), 0);
    out[o.key] = {
      rounds,
      real: sum((r) => r.real.points),
      ai: sum((r) => r.ai.points),
      diff: sum((r) => r.diff),
      aiBetter: rounds.filter((r) => r.diff > 0).length,
      realBetter: rounds.filter((r) => r.diff < 0).length,
      tied: rounds.filter((r) => r.diff === 0).length,
      done: rounds.every((r) => r.done),
    };
  }
  return out;
}

// AI picks that are no longer valid for their turn (the real picks or Team tables were changed
// after the AI drafted): sentences for the CLI to warn about.
export function mockProblems(weekFile, league) {
  const ai = weekFile.ai_draft?.rosters;
  if (!ai) return [];
  const out = [];
  for (const o of league.owners) {
    (ai[o.key] ?? []).forEach((p, i) => {
      if (!p) return;
      const { taken } = takenBefore(weekFile, league, i, o.key);
      if (taken.has(p.id)) out.push(`the AI's ${weekFile.lightning_table.columns[i]} pick for ${o.display}, ${p.name}, wasn't available at that turn (the tables changed after the AI drafted)`);
    });
  }
  return out;
}

// Whether the AI drafted before the week's first kickoff, from the times saved with the picks.
export function draftedBeforeKickoff(aiDraft) {
  const made = Date.parse(aiDraft?.made_at ?? "");
  const kick = Date.parse(aiDraft?.first_kickoff ?? "");
  return Number.isFinite(made) && Number.isFinite(kick) && made < kick;
}
