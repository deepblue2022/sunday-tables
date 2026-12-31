// The Lightning draft, turn by turn: who picks when, and who is still available at each turn (for
// the AI mock draft, js/mock.js). Each round stands on its own: at an owner's turn, everyone's real
// picks made before that turn are taken; nothing else changes. Pure functions, no DOM.
import { pickOrder } from "./scoring.js";

// Round i's picking order: the owner who chose the round first, then the rest in pick order,
// wrapping round. null when the week has no (valid) pick order.
export function roundOrder(weekFile, league, i) {
  const order = pickOrder(weekFile, league);
  if (!order) return null;
  const s = i % order.length;
  return [...order.slice(s), ...order.slice(0, s)];
}

// Players no Lightning pick may be: anyone on a Team table that week, and Team-table picks
// replaced under rule 3 (RULES.md rule 4). A set of ids.
export function offLimits(weekFile) {
  const team = Object.values(weekFile.team_table.rosters).flat();
  return new Set([...team, ...(weekFile.team_table.replaced ?? [])].map((p) => p.id));
}

// Lightning picks that break that rule, as sentences for the CLI to warn about.
export function lightningOffLimits(weekFile, league) {
  const off = offLimits(weekFile);
  const out = [];
  const lt = weekFile.lightning_table;
  for (const o of league.owners) {
    lt.rosters[o.key].forEach((p, i) => {
      if (off.has(p.id)) out.push(`${o.display}'s ${lt.columns[i]} pick ${p.name} is on a Team table this week (RULES.md rule 4: off limits)`);
    });
  }
  return out;
}

// A player can be drafted only once: Lightning picks made more than once (by two owners, or twice by
// one), and a player listed twice on one owner's Team table, as sentences for the CLI to warn about.
export function duplicatePicks(weekFile, league) {
  const out = [];
  const lt = weekFile.lightning_table;
  const picks = new Map();
  lt.columns.forEach((col, i) => {
    for (const o of league.owners) {
      const p = lt.rosters[o.key][i];
      if (!picks.has(p.id)) picks.set(p.id, { name: p.name, by: [] });
      picks.get(p.id).by.push(`${o.display} (${col})`);
    }
  });
  for (const { name, by } of picks.values()) {
    if (by.length > 1) out.push(`${name} is in the Lightning table ${by.length} times: ${by.join(", ")} (RULES.md rule 4: a player can be drafted only once)`);
  }
  for (const o of league.owners) {
    const seen = new Set();
    for (const p of weekFile.team_table.rosters[o.key]) {
      if (seen.has(p.id)) out.push(`${p.name} is on ${o.display}'s Team table twice`);
      seen.add(p.id);
    }
  }
  return out;
}

// The players not available at `owner`'s turn in round i (ids): everyone on any Team table that
// week (no Lightning pick has ever been a Team-table player), and the Lightning picks really made
// before that turn. Without a pick order the order inside a round is unknown, so every other
// owner's pick in that round counts as taken.
export function takenBefore(weekFile, league, i, owner) {
  const lt = weekFile.lightning_table;
  const owners = league.owners.map((o) => o.key);
  const taken = offLimits(weekFile);
  for (let c = 0; c < i; c++) for (const o of owners) taken.add(lt.rosters[o][c].id);
  const order = roundOrder(weekFile, league, i);
  const before = order ? order.slice(0, order.indexOf(owner)) : owners.filter((o) => o !== owner);
  for (const o of before) taken.add(lt.rosters[o][i].id);
  return { taken, orderKnown: Boolean(order) };
}
