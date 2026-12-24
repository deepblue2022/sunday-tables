// An owner's page: their season from the recorded weeks (money week by week, pots, picks, close
// calls, the rounds they chose) and their record against the AI's mock draft, in points. Pure
// functions, no DOM: js/app.js shows it.
import { scoreWeek, pickOrder } from "./scoring.js";
import { esc, fmtMoney, renderMock } from "./render.js";
import { seasonStats } from "./season-banter.js";
import { closeCalls } from "./analytics.js";
import { compareMock } from "./mock.js";
import { oddsLine } from "./odds.js";

const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

// Everything on the page, as data.
// `current` ({weekFile, result, players}), when given, is the week on now: if it has an AI mock
// draft and isn't recorded yet, its table shows first, live, but stays out of the record.
export function ownerProfile({ owner, weekFiles, league, baseline, current = null, odds = null }) {
  const s = seasonStats(weekFiles, league, baseline);
  if (!s.weeks || !s.totals) return null;
  const owners = league.owners.map((o) => o.key);
  const p = s.per[owner];
  const ranked = [...owners].sort((a, b) => s.totals[b] - s.totals[a]);
  const place = ranked.indexOf(owner) + 1;
  const last = ranked.at(-1);
  const recorded = weekFiles.filter((f) => f.recorded && f.season === Math.max(...weekFiles.map((x) => x.season))).sort((a, b) => a.week - b.week);

  let columnsWon = 0;
  let columnsPlayed = 0;
  const chose = { rounds: 0, won: 0 };
  const ai = []; // per week with an AI mock draft: {week, real, ai, diff, aiBetter, realBetter, tied, rounds}
  const aiTables = []; // each AI week's table in this owner's seat, newest first: {week, live, html}
  let firstOrderWeek = null; // the first week with a pick order (◆)
  // the Picks section's facts
  const pf = { best: null, big: 0, teamTotals: [], leagueTeamTotals: [], lightPts: [], leagueLightPts: [], lightPicks: {}, nflTeams: {}, twins: [], payday: null };
  for (const f of recorded) {
    const r = scoreWeek(f, f.recorded.players, league);
    const mine = [
      ...r.team.rows[owner].players.map((c, i) => ({ c, where: `Team ${f.team_table.columns[i]}`, team: f.team_table.rosters[owner][i].team })),
      ...r.lightning.columns.map((col, i) => ({ c: col.cells[owner], where: col.name, team: f.lightning_table.rosters[owner][i].team })),
    ];
    for (const { c, where, team } of mine) {
      if (!pf.best || c.points > pf.best.points) pf.best = { name: c.name, points: c.points, week: f.week, where };
      if (c.points >= 30) pf.big++;
      pf.nflTeams[team] = (pf.nflTeams[team] ?? 0) + 1;
    }
    pf.teamTotals.push({ week: f.week, total: r.team.rows[owner].total });
    for (const o of owners) pf.leagueTeamTotals.push(r.team.rows[o].total);
    r.lightning.columns.forEach((col, i) => {
      pf.lightPts.push(col.cells[owner].points);
      for (const o of owners) pf.leagueLightPts.push(col.cells[o].points);
      const name = col.cells[owner].name;
      pf.lightPicks[name] = (pf.lightPicks[name] ?? 0) + 1;
      const m = col.money[owner];
      if (m > 0 && (!pf.payday || m > pf.payday.cents)) pf.payday = { cents: m, week: f.week, column: col.name, name, points: col.cells[owner].points };
    });
    // the same five Team-table players as another owner
    const sig = (o) => r.team.rows[o].players.map((c) => c.id).sort().join();
    for (const o of owners) if (o !== owner && sig(o) === sig(owner)) pf.twins.push({ week: f.week, with: o });
    r.lightning.columns.forEach((c, i) => {
      columnsPlayed++;
      if (c.winners.length === 1 && c.winners[0] === owner) columnsWon++;
      const order = pickOrder(f, league);
      if (order && firstOrderWeek === null) firstOrderWeek = f.week;
      if (order && order[i % order.length] === owner) {
        chose.rounds++;
        if (c.winners.length === 1 && c.winners[0] === owner) chose.won++;
      }
    });
    const all = f.ai_draft ? compareMock(f, r, f.recorded.players, league) : null;
    const mock = all?.[owner];
    if (mock?.rounds.length) {
      ai.push({ week: f.week, ...mock });
      aiTables.unshift({ week: f.week, live: false, html: renderMock(all, f, league, r, owner) });
    }
  }
  const weekly = p.weekly;
  const bestWeek = weekly.reduce((a, w) => (!a || w.cents > a.cents ? w : a), null);
  const worstWeek = weekly.reduce((a, w) => (!a || w.cents < a.cents ? w : a), null);
  const favorites = Object.entries(p.picks)
    .map(([player, ws]) => ({ player, n: ws.length }))
    .sort((a, b) => b.n - a.n || a.player.localeCompare(b.player))
    .slice(0, 3);
  const close = closeCalls(recorded, league)[owner];
  const cf = current?.weekFile;
  if (cf?.ai_draft && !cf.recorded && current.result && !aiTables.some((t) => t.week === cf.week)) {
    const all = compareMock(cf, current.result, current.players ?? {}, league);
    if (all?.[owner]) aiTables.unshift({ week: cf.week, live: true, html: renderMock(all, cf, league, current.result, owner) });
  }
  const aiRounds = ai.flatMap((w) => w.rounds.map((r) => ({ week: w.week, ...r })));
  return {
    owner,
    name: league.owners.find((o) => o.key === owner)?.display ?? owner,
    weeks: s.weeks,
    latest: s.latest,
    total: s.totals[owner],
    place,
    owners: owners.length,
    toLast: owner === last ? null : s.totals[owner] - s.totals[last],
    isLast: owner === last && s.totals[ranked.at(-2)] !== s.totals[owner],
    weekly,
    running: weekly.reduce((acc, w) => [...acc, (acc.at(-1) ?? 0) + w.cents], []),
    up: weekly.filter((w) => w.cents > 0).length,
    bestWeek,
    worstWeek,
    teamPots: p.pots,
    sharedPots: p.shared,
    thanksgiving: p.tgWins,
    dayWins: p.dayWins,
    columnsWon,
    columnsPlayed,
    chose,
    firstOrderWeek,
    pickFacts: (() => {
      const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
      const bestTeam = [...pf.teamTotals].sort((a, b) => b.total - a.total)[0] ?? null;
      const favLight = Object.entries(pf.lightPicks).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3);
      const nfl = Object.entries(pf.nflTeams).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? null;
      return {
        best: pf.best,
        big: pf.big,
        bestTeam,
        teamAvg: avg(pf.teamTotals.map((t) => t.total)),
        leagueTeamAvg: avg(pf.leagueTeamTotals),
        lightAvg: avg(pf.lightPts),
        leagueLightAvg: avg(pf.leagueLightPts),
        favLight,
        nfl: nfl ? { team: nfl[0], n: nfl[1] } : null,
        twins: pf.twins,
        payday: pf.payday,
      };
    })(),
    aiTables,
    odds,
    close,
    solo: p.solo,
    zeros: p.zeros,
    dnp: p.dnp,
    favorites,
    ai: {
      weeks: ai,
      rounds: aiRounds.length,
      aiBetter: aiRounds.filter((r) => r.diff > 0).length,
      realBetter: aiRounds.filter((r) => r.diff < 0).length,
      tied: aiRounds.filter((r) => r.diff === 0).length,
      diff: aiRounds.reduce((a, r) => a + r.diff, 0),
      biggest: [...aiRounds].sort((a, b) => b.diff - a.diff)[0] ?? null, // the AI's best call against this owner
      best: [...aiRounds].sort((a, b) => a.diff - b.diff)[0] ?? null, // the owner's best call against the AI
    },
  };
}

// The weekly money as a bar chart (inline SVG): green up, red down, a zero line.
function chart(weekly) {
  if (!weekly.length) return "";
  const w = 320;
  const h = 120;
  const pad = 14;
  const max = Math.max(1, ...weekly.map((x) => Math.abs(x.cents)));
  const bw = (w - pad * 2) / weekly.length;
  const mid = h / 2;
  const bars = weekly
    .map((x, i) => {
      const len = (Math.abs(x.cents) / max) * (mid - pad);
      const y = x.cents >= 0 ? mid - len : mid;
      const cls = x.cents > 0 ? "up" : x.cents < 0 ? "down" : "even";
      return (
        `<rect class="${cls}" x="${(pad + i * bw + bw * 0.15).toFixed(1)}" y="${y.toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${Math.max(1, len).toFixed(1)}">` +
        `<title>Week ${esc(x.week)}: ${esc(fmtMoney(x.cents))}</title></rect>` +
        `<text x="${(pad + i * bw + bw / 2).toFixed(1)}" y="${h - 2}" class="wk">${esc(x.week)}</text>`
      );
    })
    .join("");
  return (
    `<svg class="owner-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Money week by week">` +
    `<line x1="${pad}" x2="${w - pad}" y1="${mid}" y2="${mid}" class="zero"/>${bars}</svg>`
  );
}

const tile = (label, value, sub = "") =>
  `<div class="tile"><div class="tile-label">${esc(label)}</div><div class="tile-value">${value}</div>${sub ? `<div class="tile-sub">${sub}</div>` : ""}</div>`;
const money = (c) => `<span class="${c > 0 ? "pos" : c < 0 ? "neg" : ""}">${esc(fmtMoney(c))}</span>`;
const weeksText = (ws) => (ws.length ? `Week${ws.length > 1 ? "s" : ""} ${ws.map(esc).join(", ")}` : "");

export function renderOwner(profile) {
  if (!profile) return `<p class="card-msg">No recorded weeks yet.</p>`;
  const p = profile;
  const where = p.isLast
    ? `Last place: buying lunch if it ends now`
    : p.toLast !== null
      ? `${esc(fmtMoney(p.toLast).replace("+", ""))} clear of last place`
      : "";
  const head =
    `<div class="owner-head"><a class="owner-back" href="#">← All tables</a>` +
    `<h2>${esc(p.name)}</h2>` +
    `<p class="owner-sub">${ordinal(p.place)} of ${p.owners} · ${money(p.total)} after Week ${esc(p.latest)}${where ? ` · ${where}` : ""}</p>${oddsLine(p.odds, p.owner)}</div>`;
  const tiles =
    `<div class="tiles">` +
    tile("Weeks up", `${p.up} of ${p.weeks}`) +
    tile("Best week", p.bestWeek ? money(p.bestWeek.cents) : "—", p.bestWeek ? `Week ${esc(p.bestWeek.week)}` : "") +
    tile("Worst week", p.worstWeek ? money(p.worstWeek.cents) : "—", p.worstWeek ? `Week ${esc(p.worstWeek.week)}` : "") +
    tile("Team pots", String(p.teamPots.length), [weeksText(p.teamPots), p.sharedPots ? `${p.sharedPots} shared` : ""].filter(Boolean).join(" · ")) +
    tile("Lightning columns", `${p.columnsWon} of ${p.columnsPlayed}`, "won outright") +
    [...new Set(p.dayWins.map((w) => w.holiday))].map((h) => tile(`${h} pot`, "Won", weeksText(p.dayWins.filter((w) => w.holiday === h).map((w) => w.week)))).join("") +
    tile("Rounds you chose", p.chose.rounds ? `${p.chose.won} of ${p.chose.rounds}` : "—", p.chose.rounds ? `won (◆${p.firstOrderWeek ? `, since Week ${esc(p.firstOrderWeek)}` : ""})` : "") +
    tile("Close calls", `${p.close.sideWon} won · ${p.close.sideLost} lost`, "Lightning, by 2 or less") +
    `</div>`;
  const f = p.pickFacts;
  const one = (n) => n.toFixed(1);
  const vs = (mine, league) => `${one(mine)} (league ${one(league)})`;
  const picks =
    `<h3>Picks</h3><ul class="owner-list">` +
    (f.best ? `<li>Best pick of the season: ${esc(f.best.name)}, ${esc(f.best.points)} points (Week ${esc(f.best.week)}, ${esc(f.best.where)})</li>` : "") +
    `<li>Picks that scored 30 or more: ${f.big}</li>` +
    (f.bestTeam ? `<li>Best Team table: ${esc(f.bestTeam.total)} in Week ${esc(f.bestTeam.week)}; average ${vs(f.teamAvg, f.leagueTeamAvg)}</li>` : "") +
    `<li>Lightning points per pick: ${vs(f.lightAvg, f.leagueLightAvg)}</li>` +
    (f.payday ? `<li>Biggest Lightning payday: ${money(f.payday.cents)} from ${esc(f.payday.column)} in Week ${esc(f.payday.week)} (${esc(f.payday.name)}, ${esc(f.payday.points)})</li>` : "") +
    (p.favorites.length ? `<li>Favorite Team-table picks: ${p.favorites.map((x) => `${esc(x.player)} (${x.n})`).join(", ")}</li>` : "") +
    (f.favLight.length ? `<li>Favorite Lightning picks: ${f.favLight.map(([n, c]) => `${esc(n)} (${c})`).join(", ")}</li>` : "") +
    (f.nfl ? `<li>Favorite NFL team: ${esc(f.nfl.team)}, ${f.nfl.n} picks</li>` : "") +
    `<li>Team-table picks nobody else made: ${p.solo}</li>` +
    (f.twins.length ? `<li>Same Team table as someone else: ${f.twins.map((t) => `Week ${esc(t.week)} (${esc(t.with)})`).join(", ")}</li>` : "") +
    `<li>Team and Lightning picks that scored nothing: ${p.zeros}${p.dnp ? ` (${p.dnp} didn't play)` : ""}</li></ul>`;
  const a = p.ai;
  const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");
  let aiHtml = `<h3>Against the AI</h3>`;
  if (!a.rounds) {
    aiHtml += `<p class="owner-note">Once the AI starts drafting, it makes a pick at each of your Lightning turns before kickoff, from the players still there. Your record against it shows here, in points.</p>`;
  } else {
    const verdict = a.diff > 0 ? `the AI's picks would have scored ${a.diff} more` : a.diff < 0 ? `your picks scored ${-a.diff} more than the AI's` : "you and the AI are level";
    const weekRows = a.weeks
      .map((w) => `<tr><th scope="row">Wk ${esc(w.week)}</th><td class="total">${esc(w.real)}</td><td class="total">${esc(w.ai)}</td><td class="total diff ${w.diff > 0 ? "neg" : w.diff < 0 ? "pos" : ""}">${esc(signed(-w.diff))}</td><td>${w.realBetter}–${w.aiBetter}${w.tied ? `–${w.tied}` : ""}</td></tr>`)
      .join("");
    aiHtml +=
      `<p class="owner-note">Over ${a.rounds} round${a.rounds === 1 ? "" : "s"}, ${verdict}. Rounds won: you ${a.realBetter}, the AI ${a.aiBetter}${a.tied ? `, level ${a.tied}` : ""}.` +
      (a.best && a.best.diff < 0 ? ` Your best call: Week ${esc(a.best.week)} ${esc(a.best.column)}, ${esc(a.best.real.name)} (${esc(a.best.real.points)}) over the AI's ${esc(a.best.ai.name)} (${esc(a.best.ai.points)}).` : "") +
      (a.biggest && a.biggest.diff > 0 ? ` The AI's best call: Week ${esc(a.biggest.week)} ${esc(a.biggest.column)}, ${esc(a.biggest.ai.name)} (${esc(a.biggest.ai.points)}) instead of ${esc(a.biggest.real.name)} (${esc(a.biggest.real.points)}).` : "") +
      `</p><div class="table-wrap"><table class="owner-ai"><thead><tr><th>Week</th><th>You</th><th>AI</th><th>You vs AI</th><th>Rounds (you–AI)</th></tr></thead><tbody>${weekRows}</tbody></table></div>`;
  }
  if (p.aiTables.length) {
    aiHtml +=
      `<h3>The AI in your seat</h3>` +
      `<p class="owner-note">Each table is that week's Lightning table with only your picks swapped for what the AI would have picked at the same turns, in the same position in the draft (highlighted). Everyone else's picks are exactly what they really were.` +
      (p.aiTables[0].live ? ` This week's table updates as the games go; it joins your record above once the week is recorded.` : "") +
      `</p>` +
      p.aiTables
        .map((t, i) => {
          const title = `Week ${esc(t.week)}${t.live ? " (this week)" : ""}`;
          const body = `<div class="owner-mock">${t.html}</div>`;
          return i === 0 ? `<h4>${title}</h4>${body}` : `<details class="owner-mock-old"><summary>${title}</summary>${body}</details>`;
        })
        .join("");
  }
  return head + `<h3>Money week by week</h3>${chart(p.weekly)}` + tiles + picks + aiHtml;
}
