// A week's player pool: every QB, RB, WR and TE who recorded a stat that week, with the points they
// scored under the league rules. Kept per week in data/pools/<season>-<NN>.json (written by the
// CLI when a week is recorded) so the site can answer "who else was there?" for the owner pages
// and the AI mock draft. Pure functions; js/espn.js does the fetching.
import { parseGame } from "./espn.js";
import { playerPoints } from "./scoring.js";

// The table position a column draws from: QB2 -> QB, RB3 -> RB, WR4 -> WR (tight ends count as WR).
export function columnPosition(columnName) {
  const m = /^(QB|RB|WR|TE|K)/.exec(String(columnName));
  return m ? (m[1] === "TE" ? "WR" : m[1]) : null;
}

// A pool player's table position: QB, RB (fullbacks too), WR (tight ends too), from the roster
// position when known, else from the stat line.
export function tablePosition(rosterPos, stats = {}) {
  if (rosterPos === "QB") return "QB";
  if (rosterPos === "RB" || rosterPos === "FB") return "RB";
  if (rosterPos === "WR" || rosterPos === "TE") return "WR";
  if (rosterPos) return null; // a defender or kicker with a trick-play stat
  if ((stats.passAtt ?? 0) >= 5) return "QB";
  if ((stats.rushAtt ?? 0) > (stats.rec ?? 0)) return "RB";
  if (stats.rec || stats.recYds) return "WR";
  return null;
}

// One game's summary (ESPN JSON) -> {id: {name, team, pos, points}} for the offensive players in it.
// `posById` maps athlete id to roster position.
export function poolFromSummary(json, posById = {}) {
  const game = parseGame(json);
  const out = {};
  for (const team of json.boxscore?.players ?? []) {
    const abbr = team.team?.abbreviation;
    for (const group of team.statistics ?? []) {
      for (const a of group.athletes ?? []) {
        const id = String(a.athlete.id);
        if (out[id]) continue;
        const name = a.athlete.displayName;
        const stats = game.stats[id] ?? {};
        const pos = tablePosition(posById[id], stats);
        if (!pos) continue;
        const twoPt = game.twoPt.filter((t) => t.name === name && t.team === abbr).reduce((s, t) => s + t.points, 0);
        out[id] = { name, team: abbr, pos, points: playerPoints(stats, twoPt) };
      }
    }
  }
  return out;
}

// The players at a table position, best first.
export function poolAt(pool, pos) {
  return Object.entries(pool?.players ?? {})
    .filter(([, p]) => p.pos === pos)
    .map(([id, p]) => ({ id, ...p }))
    .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
}
