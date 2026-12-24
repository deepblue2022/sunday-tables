// Commentary about the season so far, worked out from the recorded weeks every time the data
// loads, so its numbers are never out of date (the hand-written lines in data/banter.json are kept
// to jokes and past weeks that never change). Each rule is a fact plus a few wordings; a rule says
// nothing when its fact isn't true any more (e.g. a streak that has ended). Pure functions, no DOM.
// Wording stays neutral about the owners (no he/she).
//
// Counted over the recorded weeks only. If data/baseline.json starts after Week 0 (past weeks
// kept as starting totals), the per-week counts would miss those weeks, so only the lines built on
// the season totals (last place, the leader, the scorekeeper) are given then.
import { scoreWeek, standings } from "./scoring.js";
import { fmtMoney } from "./render.js";

// "the Thanksgiving pot", "the Christmas pot", "the Thanksgiving and Christmas pots"
const holidayPots = (wins) => {
  const days = [...new Set(wins.map((w) => w.holiday))];
  return days.length === 1 ? `the ${days[0]} pot` : `the ${days.slice(0, -1).join(", ")} and ${days.at(-1)} pots`;
};

const pick = (variants, seed) => variants[Math.abs(seed) % variants.length];
const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);
const money = (cents) => fmtMoney(Math.abs(cents)).replace("+", "");
const list = (names) => (names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const weeksList = (ws) => list(ws.map(String));
const times = (n) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
const top = (entries) => {
  const best = Math.max(...entries.map(([, v]) => v));
  return { best, keys: entries.filter(([, v]) => v === best).map(([k]) => k) };
};
export const LAST_WEEK = 18; // the regular season

// The season through the last recorded week: per owner and per week, from the week files.
export function seasonStats(weekFiles, league, baseline) {
  const owners = league.owners.map((o) => o.key);
  // the latest season only (a new season starts the counts again)
  const season = Math.max(...weekFiles.map((f) => f.season));
  const recorded = [...weekFiles].filter((f) => f.recorded && f.season === season).sort((a, b) => a.week - b.week);
  const per = Object.fromEntries(
    owners.map((o) => [o, { weekly: [], teamCents: 0, lightCents: 0, pots: [], shared: 0, tgWins: [], dayWins: [], solo: 0, zeros: 0, dnp: 0, best: [], worst: [], picks: {} }]),
  );
  const teamTotals = []; // {week, owner, total}
  const columnTies = {}; // "A|B" -> count
  const rows = [];
  for (const f of recorded) {
    const r = scoreWeek(f, f.recorded.players, league);
    rows.push({ week: f.week, recorded: true, final: true, settlement: r.settlement });
    const holders = {};
    for (const o of owners) for (const c of r.team.rows[o].players) (holders[c.id] ??= new Set()).add(o);
    for (const o of owners) {
      const p = per[o];
      const s = r.settlement[o];
      p.weekly.push({ week: f.week, cents: s.total });
      p.teamCents += s.teamPot;
      p.lightCents += s.lightning;
      if (r.team.winners.includes(o)) {
        p.pots.push(f.week);
        if (r.team.winners.length > 1) p.shared++;
      }
      // the holiday pots won: dayWins has every one ({week, holiday}); tgWins just Thanksgiving's weeks
      if (r.thanksgiving?.winners.includes(o)) {
        p.dayWins.push({ week: f.week, holiday: r.thanksgiving.holiday });
        if (r.thanksgiving.holiday === "Thanksgiving") p.tgWins.push(f.week);
      }
      teamTotals.push({ week: f.week, owner: o, total: r.team.rows[o].total });
      const seen = new Set();
      for (const c of r.team.rows[o].players) {
        if (holders[c.id].size === 1) p.solo++;
        if (c.points === 0 && ["final", "dnp"].includes(c.state)) {
          p.zeros++;
          if (c.state === "dnp") p.dnp++;
        }
        if (!seen.has(c.id)) {
          (p.picks[c.name] ??= []).push(f.week);
          seen.add(c.id);
        }
      }
    }
    for (const col of r.lightning.columns) {
      for (const o of owners) {
        const c = col.cells[o];
        if (c.points === 0 && ["final", "dnp"].includes(c.state)) {
          per[o].zeros++;
          if (c.state === "dnp") per[o].dnp++;
        }
      }
      if (col.winners.length === 2) {
        const k = [...col.winners].sort((a, b) => owners.indexOf(a) - owners.indexOf(b)).join("|");
        columnTies[k] = (columnTies[k] ?? 0) + 1;
      }
    }
    const nets = owners.map((o) => [o, r.settlement[o].total]);
    const hi = Math.max(...nets.map(([, v]) => v));
    const lo = Math.min(...nets.map(([, v]) => v));
    // the week's biggest winner / loser, only when there is exactly one
    if (nets.filter(([, v]) => v === hi).length === 1) per[nets.find(([, v]) => v === hi)[0]].best.push(f.week);
    if (nets.filter(([, v]) => v === lo).length === 1) per[nets.find(([, v]) => v === lo)[0]].worst.push(f.week);
  }
  const st = recorded.length ? standings(baseline, rows, league) : null;
  return {
    owners,
    per,
    teamTotals,
    columnTies,
    weeks: recorded.length,
    latest: recorded.at(-1)?.week ?? null,
    totals: st?.totals ?? null,
    fromWeek: (baseline?.through_week ?? 0) + 1, // the first week the counts cover
  };
}

// The lines, each {key, text}: the key says which rule wrote it ("s-last", "s-first", ...), so the
// ticker can leave a line out (the leader and last place while the live standings say it). `banter`
// is data/banter.json (its on_last / on_first lines and "scorekeeper" are used).
export function seasonBanter({ weekFiles, league, baseline, banter = null }) {
  const s = seasonStats(weekFiles, league, baseline);
  if (!s.weeks || !s.totals) return [];
  const { owners, per, weeks: N, latest, totals } = s;
  const name = (k) => league.owners.find((o) => o.key === k)?.display ?? k;
  const lines = [];
  // the wording changes from week to week, staying put within a week
  const add = (key, variants) => lines.push({ key: key.split("|")[0], text: pick(variants, hash(`${key}|${latest}`)) });
  const extraLine = (map, k) => {
    const l = Array.isArray(map?.[k]) ? map[k].filter((x) => typeof x === "string" && x.trim()) : [];
    return l.length ? ` ${pick(l, hash(`${k}|${latest}`))}` : "";
  };
  const ranked = [...owners].sort((a, b) => totals[a] - totals[b]);
  const last = ranked[0];
  const first = ranked.at(-1);
  const firstAlone = totals[ranked.at(-2)] !== totals[first];
  const over = latest >= LAST_WEEK;

  // last place and the lead, after the latest recorded week (not when shared)
  if (totals[ranked[1]] !== totals[last]) {
    add(`s-last|${last}`, [`${name(last)} finished Week ${latest} in last place, at ${fmtMoney(totals[last])}.${extraLine(banter?.on_last, last)}`]);
  }
  if (firstAlone) {
    const pots = per[first].pots.length;
    add(`s-first|${first}`, [
      `${name(first)} ${over ? "finished the season" : "leads the season"} at ${fmtMoney(totals[first])}${over ? "" : ` after Week ${latest}`}${pots && s.fromWeek === 1 ? `, with ${pots} Team pot${pots > 1 ? "s" : ""}` : ""}.${over ? "" : extraLine(banter?.on_first, first)}`,
    ]);
  }

  // the scorekeeper
  const sk = banter?.scorekeeper;
  if (sk && owners.includes(sk)) {
    const t = totals[sk];
    if (sk === first && firstAlone) {
      add(`s-scorekeeper|first`, [`${name(sk)} keeps the scores, runs the site and is first. The league would like an audit.`]);
    } else if (t > 0) {
      const tiedFirst = t === totals[first];
      add(`s-scorekeeper|money`, [
        `${name(sk)} keeps the scores and runs the site, and is in the money at ${fmtMoney(t)}. The league would still like an audit.`,
        ...(tiedFirst ? [] : [`${name(sk)}: scorekeeper, site builder, and still not first. Some jobs don't come with perks.`]),
      ]);
    } else {
      add(`s-scorekeeper|down`, [`${name(sk)} keeps the scores and is ${t === 0 ? "dead even" : fmtMoney(t)} for the season. The arithmetic is fine; the picks are another matter.`]);
    }
  }

  // the rest count weeks: only when the recorded weeks are the whole season so far
  if (s.fromWeek !== 1) return lines;

  // Team-table picks nobody else made: the most, and the fewest
  {
    const { best, keys } = top(owners.map((o) => [o, per[o].solo]));
    if (best >= 5) {
      add(`s-solo|${keys}`, [
        `${list(keys.map(name))} ${keys.length > 1 ? "have each" : "has"} made ${best} Team-table picks this season that nobody else made, the most in the league. Going your own way: sometimes genius, mostly just lonely.`,
      ]);
    }
    const low = Math.min(...owners.map((o) => per[o].solo));
    const lows = owners.filter((o) => per[o].solo === low);
    if (lows.length === 1 && low < best && N >= 4) {
      const o = lows[0];
      add(`s-sololow|${o}`, [
        low === 0
          ? `None of ${name(o)}'s Team-table picks this season has been one nobody else made. Strictly by the book.`
          : `Only ${low} of ${name(o)}'s Team-table picks this season ${low === 1 ? "was one" : "were ones"} nobody else made, the fewest in the league. Strictly by the book.`,
      ]);
    }
  }

  // the most repeated Team-table picks: one line per player, every owner who keeps picking them
  if (N >= 6) {
    const need = Math.ceil(N * 0.75);
    const byPlayer = {};
    for (const o of owners) for (const [player, ws] of Object.entries(per[o].picks)) if (ws.length >= need) (byPlayer[player] ??= []).push({ o, n: ws.length });
    const players = Object.entries(byPlayer)
      .map(([player, who]) => ({ player, who: who.sort((a, b) => b.n - a.n || owners.indexOf(a.o) - owners.indexOf(b.o)) }))
      .sort((a, b) => b.who[0].n - a.who[0].n || b.who.length - a.who.length);
    for (const { player, who } of players.slice(0, 4)) {
      // "Art's Team table in 11 of 12 weeks, Mxue's and Vince's in 10"
      const groups = [];
      for (const w of who) (groups.at(-1)?.n === w.n ? groups.at(-1).o.push(w.o) : groups.push({ n: w.n, o: [w.o] }));
      const where = groups.map((g, i) => `${list(g.o.map((o) => `${name(o)}'s`))}${i === 0 ? ` Team table${g.o.length > 1 ? "s" : ""}` : ""} in ${g.n}${i === 0 ? ` of ${N} weeks` : ""}`).join(", ");
      add(`s-loyal|${player}`, [
        `${player}: on ${where}. That's not a pick, that's a marriage.`,
        `${player}: on ${where}. Nobody's picking a team any more, they're renewing one.`,
      ]);
    }
  }

  // up, down, up, down: the longest current alternating run (5 weeks or more)
  for (const o of owners) {
    const signs = per[o].weekly.map((w) => Math.sign(w.cents));
    let run = signs.length && signs.at(-1) !== 0 ? 1 : 0;
    for (let i = signs.length - 1; i > 0 && run; i--) {
      if (signs[i - 1] !== 0 && signs[i - 1] === -signs[i]) run++;
      else break;
    }
    if (run >= 5) {
      const lastUp = signs.at(-1) > 0;
      const span = run === signs.length ? `all ${N} weeks` : `the last ${run} weeks`;
      const next = over ? "The season's over; the coin can rest." : `Week ${latest} was ${lastUp ? "up" : "down"}, so Week ${latest + 1} is ${lastUp ? "a down week" : "an up week"}, apparently.`;
      add(`s-alt|${o}|${run}`, [
        `${name(o)} has gone up, down, up, down for ${span}. ${next}`,
        `${name(o)}: ${lastUp ? "down, up" : "up, down"}, ${lastUp ? "down, up" : "up, down"}, for ${span}. Not a fantasy player, a coin flip.`,
      ]);
    }
  }

  // best Lightning record without a Team pot; most Team pots with the Lightning table losing
  let givethOwner = null;
  if (N >= 4) {
    const noPot = owners.filter((o) => !per[o].pots.length && per[o].lightCents > 0 && per[o].teamCents < 0);
    if (noPot.length) {
      const o = noPot.sort((a, b) => per[b].lightCents - per[a].lightCents)[0];
      add(`s-sidebets|${o}`, [
        `${name(o)} is ${fmtMoney(per[o].lightCents)} in Lightning and ${fmtMoney(per[o].teamCents)} in the Team table, with no Team pots. Brilliant at the side bets, allergic to the main event.`,
      ]);
    }
    const potsLosing = owners.filter((o) => per[o].pots.length >= 2 && per[o].lightCents < 0);
    if (potsLosing.length) {
      const o = (givethOwner = potsLosing.sort((a, b) => per[b].pots.length - per[a].pots.length || per[a].lightCents - per[b].lightCents)[0]);
      const p = per[o];
      const tg = p.dayWins.length ? `, plus ${holidayPots(p.dayWins)},` : "";
      add(`s-giveth|${o}`, [
        `${name(o)} has ${p.pots.length} Team pots${p.shared ? ` (${p.shared === 1 ? "one" : p.shared} shared)` : ""}${tg} and is ${fmtMoney(totals[o])} for the season: the Lightning table has cost ${name(o)} ${money(p.lightCents)}. The Team table giveth; the Lightning table taketh.`,
      ]);
    }
  }

  // the week's biggest winner / loser
  {
    const { best, keys } = top(owners.map((o) => [o, per[o].best.length]));
    if (best >= 3 && keys.length === 1) {
      const o = keys[0];
      const p = per[o];
      const thenLost = p.worst.includes(latest) ? `, then the biggest loser in Week ${latest}. Easy come, easy go.` : null;
      add(`s-bestweeks|${o}|${best}`, [
        `${name(o)} has been the week's biggest winner ${times(best)} (Weeks ${weeksList(p.best)})${thenLost ?? (o === first ? ". The rest of the league has started a support group." : `. The restaurant reservation is practically in ${name(o)}'s name.`)}`,
      ]);
    }
    for (const o of owners) {
      const p = per[o];
      if (p.best.length >= 3 && p.worst.length >= 3) {
        add(`s-swing|${o}`, [`${name(o)} has been the week's biggest winner ${times(p.best.length)} and the week's biggest loser ${times(p.worst.length)}. ${name(o)} doesn't do quiet Sundays.`]);
      } else if (p.pots.length >= 3 && p.worst.length >= 3) {
        // the "giveth" line already counts this owner's pots: just the swing here
        const tg = p.dayWins.length ? ` and ${holidayPots(p.dayWins)}` : "";
        add(`s-multitudes|${o}`, [
          o === givethOwner
            ? `${name(o)}: Team pots in one hand, the week's biggest loser ${times(p.worst.length)} in the other. ${name(o)} contains multitudes.`
            : `${name(o)} has won ${p.pots.length} Team pots${tg}, and been the week's biggest loser ${times(p.worst.length)}. ${name(o)} contains multitudes.`,
        ]);
      }
    }
  }

  // the season's two lowest Team tables, if one owner has both
  {
    const low = [...s.teamTotals].sort((a, b) => a.total - b.total || a.week - b.week);
    if (low.length >= 3 && low[0].owner === low[1].owner && low[1].total < low[2].total) {
      const [a, b] = [low[0], low[1]].sort((x, y) => x.week - y.week);
      const together = Math.abs(a.week - b.week) === 1 ? " Back to back. Commitment." : " Consistency is a skill.";
      add(`s-lowteam|${a.owner}`, [`${name(a.owner)} has the season's two lowest Team tables: ${a.total} in Week ${a.week} and ${b.total} in Week ${b.week}.${together}`]);
    }
  }

  // fewest weeks up
  if (N >= 6) {
    const ups = owners.map((o) => [o, per[o].weekly.filter((w) => w.cents > 0).length]);
    const low = Math.min(...ups.map(([, v]) => v));
    const who = ups.filter(([, v]) => v === low).map(([k]) => k);
    if (who.length === 1) {
      add(`s-ups|${who[0]}`, [
        low === 0
          ? `${name(who[0])} hasn't finished a week up in ${N} weeks. Lunch for seven doesn't pay for itself.`
          : `${name(who[0])} has finished a week up only ${times(low)} in ${N}. Lunch for seven doesn't pay for itself.`,
      ]);
    }
  }

  // most Team and Lightning picks that scored nothing (did-not-play included)
  {
    const { best, keys } = top(owners.map((o) => [o, per[o].zeros]));
    if (best >= 4) {
      const dnp = keys.filter((o) => per[o].dnp > 0).map((o) => `${name(o)} ${per[o].dnp}`);
      add(`s-zeros|${keys}`, [
        `${list(keys.map(name))} ${keys.length > 1 ? "have each" : "has"} had ${best} Team and Lightning picks score nothing this season, the most in the league${dnp.length ? ` (didn't play: ${dnp.join(", ")})` : ""}.`,
      ]);
    }
  }

  // two owners tied for the top of a Lightning column, most often
  {
    const entries = Object.entries(s.columnTies);
    if (entries.length) {
      const { best, keys } = top(entries);
      if (best >= 3 && keys.length === 1) {
        const [a, b] = keys[0].split("|");
        add(`s-ties|${keys[0]}`, [`${name(a)} and ${name(b)} have tied for the top of a Lightning column ${times(best)}. Great minds, identical points.`]);
      }
    }
  }
  return lines;
}
