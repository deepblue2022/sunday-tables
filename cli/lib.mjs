// Pure helpers for the CLI: name resolution, recording, and plain-text output.
import { fmtMoney, STATE_TAG, showsDash } from "../js/render.js";
import { validateWeekFile, isPickOrder, dayPool, rostered, tablePlayers } from "../js/scoring.js";

const TABLES = ["team_table", "lightning_table"];
const tablesOf = (weekFile) => (dayPool(weekFile) ? [...TABLES, dayPool(weekFile).key] : TABLES);
const OFFENCE = ["QB", "RB", "WR", "TE", "FB"];
const KICKERS = ["K", "PK"]; // only for a "K" column (a holiday pool's tiebreak kicker)
const SUFFIXES = ["Jr.", "Sr.", "II", "III", "IV"];
// (rostered: every player the week needs stats for, the AI mock picks included, from js/scoring.js)
const unique = (players) => [...new Map(players.map((p) => [p.id, p])).values()];

const describe = (p) => `${p.name} (${p.team} ${p.pos})`;
// Lowercase, no punctuation, no generational suffix: "C.J. Stroud" and "CJ Stroud" compare equal.
const norm = (name) =>
  String(name)
    .toLowerCase()
    .replace(/[.'’]/g, "")
    .split(/\s+/)
    .filter((w) => w && !["jr", "sr", "ii", "iii", "iv"].includes(w))
    .join(" ");
const surname = (name) => norm(name).split(" ").pop();

// Why a name matched nobody, with the closest real players so the draft can be corrected.
function noMatch(want, pool, everyone) {
  const parts = ["matches no QB/RB/WR/TE/FB on any roster"];
  const exact = everyone.filter((p) => p.name === want.name);
  const offence = exact.filter((p) => OFFENCE.includes(p.pos));
  if (offence.length) parts.push(`found ${offence.map(describe).join(", ")} on another team`);
  const others = exact.filter((p) => !OFFENCE.includes(p.pos));
  if (others.length) parts.push(`${others.map(describe).join(", ")} is not an offensive player`);
  const near = pool.filter((p) => p.name !== want.name && (norm(p.name) === norm(want.name) || surname(p.name) === surname(want.name)));
  if (near.length) parts.push(`did you mean ${near.slice(0, 10).map(describe).join(", ")}?`);
  return parts.join("; ");
}

// Turn a draft (full names, or {name, team}) into a week file with ESPN name, id and team.
// Never guesses: every entry that matches no player, or more than one, is reported in one error.
// With a league, the resolved file is also validated (owners, roster sizes, season and week).
export function resolveDraft(draft, rosterPlayers, league) {
  const offence = rosterPlayers.filter((p) => OFFENCE.includes(p.pos));
  const kickers = rosterPlayers.filter((p) => KICKERS.includes(p.pos));
  const problems = [];
  const out = { season: draft.season, week: draft.week };
  for (const t of tablesOf(draft)) {
    if (!Array.isArray(draft[t]?.columns) || !draft[t].rosters) {
      problems.push(`${t} is missing`);
      continue;
    }
    const rosters = {};
    for (const [owner, entries] of Object.entries(draft[t].rosters)) {
      rosters[owner] = (Array.isArray(entries) ? entries : []).map((entry, i) => {
        const where = `${t} ${owner} ${draft[t].columns[i] ?? `slot ${i + 1}`}`;
        const want = typeof entry === "string" ? { name: entry } : entry;
        if (typeof want?.name !== "string" || !want.name) {
          problems.push(`${where}: entry is not a name`);
          return null;
        }
        const pool = draft[t].columns[i] === "K" ? kickers : offence;
        const hits = pool.filter((p) => p.name === want.name && (!want.team || p.team === want.team));
        if (hits.length === 1) return { name: hits[0].name, id: hits[0].id, team: hits[0].team };
        const found = hits.length
          ? `matches ${hits.length} players: ${hits.map(describe).join(", ")} - add "team" to the entry`
          : noMatch(want, pool, rosterPlayers);
        problems.push(`${where}: "${want.name}"${want.team ? ` (${want.team})` : ""} ${found}`);
        return null;
      });
    }
    out[t] = { columns: draft[t].columns, ...(draft[t].pick_order ? { pick_order: draft[t].pick_order } : {}), rosters };
    // Team-table picks replaced under rule 3: kept, as they are off limits in the Lightning draft
    if (t === "team_table" && draft[t].replaced !== undefined) {
      out[t].replaced = (Array.isArray(draft[t].replaced) ? draft[t].replaced : []).map((entry, i) => {
        const want = typeof entry === "string" ? { name: entry } : entry;
        const hits = offence.filter((p) => p.name === want?.name && (!want.team || p.team === want.team));
        if (hits.length === 1) return { name: hits[0].name, id: hits[0].id, team: hits[0].team };
        problems.push(`team_table replaced ${i + 1}: "${want?.name}" ${hits.length ? "matches several players - add \"team\"" : noMatch(want ?? {}, offence, rosterPlayers)}`);
        return null;
      });
    }
  }
  if (problems.length) throw new Error(`Could not resolve ${problems.length} player(s):\n  ${problems.join("\n  ")}`);
  if (league) validateWeekFile(out, league);
  return out;
}

// Rostered players whose current ESPN team (currentTeams[id]) differs from the week file's.
// `played` maps athlete id -> the team he played for in this week's games. A player whose listed
// team (from today's rosters) differs is moved to the team he actually played for, so a week
// resolved after a trade still finds his stats. Returns a new week file and the changes made.
export function applyPlayedTeams(weekFile, played) {
  const changes = [];
  const seen = new Set();
  const fix = (p) => {
    const team = played[p.id];
    if (!team || team === p.team) return p;
    if (!seen.has(p.id)) changes.push({ name: p.name, from: p.team, to: team });
    seen.add(p.id);
    return { ...p, team };
  };
  const table = (t) => ({ ...t, rosters: Object.fromEntries(Object.entries(t.rosters).map(([o, r]) => [o, r.map(fix)])) });
  return {
    weekFile: {
      ...weekFile,
      team_table: table(weekFile.team_table),
      lightning_table: table(weekFile.lightning_table),
      ...(dayPool(weekFile) ? { [dayPool(weekFile).key]: table(dayPool(weekFile).table) } : {}),
    },
    changes,
  };
}

// (the tables' players only: these checks block recording, which the AI mock draft never does)
export function teamMismatches(weekFile, currentTeams) {
  return unique(tablePlayers(weekFile))
    .filter((p) => currentTeams[p.id] !== undefined && currentTeams[p.id] !== p.team)
    .map((p) => ({ name: p.name, id: p.id, team: p.team, current: currentTeams[p.id] }));
}

// Rostered players scored as a zero for not playing (did not play, or bye).
export function zeros(weekFile, playersById) {
  return unique(tablePlayers(weekFile))
    .filter((p) => ["dnp", "bye"].includes(playersById[p.id]?.state))
    .map((p) => ({ name: p.name, team: p.team, state: playersById[p.id].state }));
}

// A recorded week is locked: `resolve` may not write over it, nor over a file it can't read or that
// holds another week. `existing` is the file's text, or null when there is no such file. Returns the
// week file it holds (null when there is none).
export function assertReplaceable(existing, file, draft) {
  if (existing === null) return null;
  let old;
  try {
    old = JSON.parse(existing);
  } catch {
    throw new Error(`Not saved: ${file} already exists and is not valid JSON. Check it before replacing it.`);
  }
  if (old?.recorded) throw new Error(`Not saved: ${file} holds week ${old.week}, which is already recorded (locked). To replace it, delete "recorded" from it first.`);
  if (old?.season !== draft.season || old?.week !== draft.week) {
    throw new Error(`Not saved: ${file} already holds ${old?.season} week ${old?.week}, but the draft is ${draft.season} week ${draft.week}`);
  }
  return old;
}

// Freeze a final week: returns a copy of the week file with recorded.players filled in.
export function recordWeek(weekFile, playersById, result, currentTeams) {
  if (weekFile.recorded) throw new Error(`Week ${weekFile.week} is already recorded`);
  if (!result.final) throw new Error(`Week ${weekFile.week} is not final yet`);
  // A player with a stat line demonstrably played for the team on file. Only a zero is suspect:
  // if that player is now on another team, the zero may come from looking at the wrong game.
  const suspect = teamMismatches(weekFile, currentTeams).filter((m) => playersById[m.id]?.state !== "final");
  if (suspect.length) {
    const list = suspect.map((m) => `${m.name}: week file says ${m.team}, ESPN now says ${m.current}`).join("\n  ");
    throw new Error(`Week ${weekFile.week}: check these players' teams before recording:\n  ${list}`);
  }
  // The AI mock draft's picks are recorded too: only once their games are over, or the comparison
  // with the real picks would be frozen at a half-played (or unplayed) score.
  const aiOpen = Object.entries(weekFile.ai_draft?.rosters ?? {}).flatMap(([owner, picks]) =>
    picks
      .map((p, i) => p && ["not_started", "live"].includes(playersById[p.id]?.state) && `${p.name} (the AI's ${weekFile.lightning_table.columns[i]} pick for ${owner})`)
      .filter(Boolean),
  );
  if (aiOpen.length) throw new Error(`Week ${weekFile.week}: these AI mock picks' games aren't over yet, wait for them:\n  ${[...new Set(aiOpen)].join("\n  ")}`);
  const players = {};
  for (const p of rostered(weekFile)) {
    const r = playersById[p.id];
    players[p.id] = { points: r.points, state: r.state };
    if (r.stats) players[p.id].stats = r.stats;
    if (r.game) {
      // the final score is kept; the kickoff time and live status text are not
      players[p.id].game = { opp: r.game.opp, home: r.game.home };
      if (r.game.score) players[p.id].game.score = r.game.score;
    }
  }
  return { ...weekFile, recorded: { players } };
}

const pad = (s, n) => String(s).padEnd(n);
const short = (name) => name.split(" ").filter((w) => !SUFFIXES.includes(w)).pop();
const cellText = (c) => {
  const tag = STATE_TAG[c.state] ? ` ${STATE_TAG[c.state]}` : "";
  return `${short(c.name)}=${showsDash(c.state) ? "-" : c.points}${c.override ? "*" : ""}${tag}`;
};
const flag = (provisional) => (provisional ? " (provisional)" : "");

// Plain-text report of a scored week plus the standings.
// `pickOrder` (optional): the Lightning section lists owners in draft order, as the site does.
export function formatWeek(result, standings, league, pickOrder = null) {
  const owners = league.owners;
  const lines = [];
  const moneyRow = (label, byOwner) => `${pad(label, 20)}${owners.map((o) => pad(fmtMoney(byOwner[o.key]), 11)).join("")}`;
  const header = `${pad("", 20)}${owners.map((o) => pad(o.display, 11)).join("")}`;

  lines.push(`== Team table${flag(result.team.provisional)} ==`);
  for (const o of owners) {
    const row = result.team.rows[o.key];
    lines.push(`${pad(o.display, 8)}${row.players.map((c) => pad(cellText(c), 20)).join("")}TOTAL ${row.total}`);
  }
  lines.push(result.team.winners.length ? `Pot: ${result.team.winners.join(" & ")}` : "Pot: not started");

  const drafted = isPickOrder(pickOrder, league) ? pickOrder.map((k) => owners.find((o) => o.key === k)) : owners;
  const lightningHeader = `${pad("", 20)}${drafted.map((o) => pad(o.display, 11)).join("")}`;
  const lightningRow = (label, byOwner) => `${pad(label, 20)}${drafted.map((o) => pad(fmtMoney(byOwner[o.key]), 11)).join("")}`;
  lines.push("", "== Lightning table ==");
  for (const col of result.lightning.columns) {
    const winner = !col.winners.length
      ? "not started"
      : col.winners.length === owners.length
        ? "all tied"
        : `winner ${col.winners.join(" & ")}`;
    const cells = drafted.map((o) => `${o.key}:${cellText(col.cells[o.key])}`).join("  ");
    lines.push(`${pad(col.name + flag(col.provisional), 20)}${pad(winner, 22)}${cells}`);
  }
  lines.push("", drafted === owners ? "$ by column" : "$ by column (pick order)", lightningHeader);
  for (const col of result.lightning.columns) lines.push(lightningRow(col.name, col.money));

  const tg = result.thanksgiving;
  if (tg) {
    lines.push("", `== ${tg.name}${flag(tg.provisional)} ==`);
    for (const o of owners) {
      const row = tg.rows[o.key];
      lines.push(`${pad(o.display, 8)}${row.players.map((c) => pad(cellText(c), 20)).join("")}TOTAL ${row.total} (K ${row.tiebreak})`);
    }
    const names = tg.winners.map((k) => owners.find((o) => o.key === k).display).join(" & ");
    const kicker = tg.tiedOnTotal && tg.winners.length === 1 ? " (kicker tiebreak)" : tg.tiedOnTotal ? " (kickers tied too: split)" : "";
    lines.push(!tg.started ? "Pot: not started" : tg.winners.length === owners.length ? "Pot: all level, returned" : `Pot: ${names}${kicker}`);
  }

  lines.push("", `== Settlement${flag(!result.final)} ==`, header);
  const part = (k) => Object.fromEntries(owners.map((o) => [o.key, result.settlement[o.key][k]]));
  lines.push(moneyRow("Lightning", part("lightning")), moneyRow("Team pot", part("teamPot")));
  if (tg) lines.push(moneyRow(`${tg.holiday} pot`, part("thanksgiving")));
  lines.push(moneyRow("Week", part("total")));

  lines.push("", "== Standings ==", header, moneyRow(`Thru Wk ${standings.recordedThrough}`, standings.base));
  for (const w of standings.open) {
    lines.push(w.amounts ? moneyRow(`Wk ${w.week}${flag(w.provisional)}`, w.amounts) : `Wk ${w.week}: could not be loaded`);
  }
  lines.push(moneyRow(standings.open.some((w) => w.amounts && w.provisional) ? "Total (live)" : "Total", standings.totals));
  lines.push(`${pad("Order", 20)}${owners.map((o) => pad(standings.order[o.key], 11)).join("")}`);
  return lines.join("\n");
}

// A week file must be the week its index entry and file name say it is.
export function assertWeekIdentity(weekFile, season, week, fileName) {
  if (weekFile.season !== season || weekFile.week !== week) {
    throw new Error(`${fileName} says season ${weekFile.season} week ${weekFile.week}, but it is listed as season ${season} week ${week}`);
  }
}

// Load and score every listed week for the standings. `load(entry)` resolves to
// {weekFile, players, result, errors}. A failure in the selected week is an error; a failure
// in any other week leaves that week open with no amounts, and adds a warning.
export async function gatherWeeks(entries, selectedWeek, load) {
  const weeks = [];
  const warnings = [];
  let selected = null;
  for (const entry of entries) {
    try {
      const scored = await load(entry);
      weeks.push({
        week: entry.week,
        recorded: Boolean(scored.weekFile.recorded),
        final: scored.result.final,
        settlement: scored.result.settlement,
      });
      if (entry.week === selectedWeek) selected = scored;
    } catch (err) {
      if (entry.week === selectedWeek) throw err;
      weeks.push({ week: entry.week, recorded: false, final: false, settlement: null });
      warnings.push(`week ${entry.week} could not be loaded and is left out of the standings: ${err.message}`);
    }
  }
  return { weeks, selected, warnings };
}

// Command line -> {cmd: "week", season, week, record} | {cmd: "resolve", draft, out} | null (usage).
export function parseArgs(args) {
  if (args[0] === "mock") {
    const [, season, week, flag, file, ...rest] = args;
    if (!/^\d{4}$/.test(season ?? "") || !/^\d{1,2}$/.test(week ?? "") || rest.length) return null;
    if (flag === undefined) return { cmd: "mock", season: Number(season), week: Number(week), picks: null };
    return flag === "--picks" && file ? { cmd: "mock", season: Number(season), week: Number(week), picks: file } : null;
  }
  if (args[0] === "pool") {
    const [, season, week, ...rest] = args;
    if (!/^\d{4}$/.test(season ?? "") || !/^\d{1,2}$/.test(week ?? "") || rest.length) return null;
    return { cmd: "pool", season: Number(season), week: Number(week) };
  }
  if (args[0] === "resolve") {
    const [, draft, flag, out, ...rest] = args;
    if (!draft || draft.startsWith("--") || rest.length) return null;
    if (flag === undefined) return { cmd: "resolve", draft, out: null };
    return flag === "--out" && out ? { cmd: "resolve", draft, out } : null;
  }
  const [season, week, flag, ...rest] = args;
  if (!/^\d{4}$/.test(season ?? "") || !/^\d{1,2}$/.test(week ?? "") || rest.length) return null;
  if (flag !== undefined && flag !== "--record") return null;
  return { cmd: "week", season: Number(season), week: Number(week), record: flag === "--record" };
}
