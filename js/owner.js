// An owner's page: their season from the recorded weeks (money week by week, pots, picks, close
// calls, the rounds they chose) and their record against the AI's mock draft, in points. Pure
// functions, no DOM: js/app.js shows it.
import { scoreWeek, pickOrder } from "./scoring.js";
import { esc, fmtMoney, renderMock } from "./render.js";
import { seasonStats } from "./season-banter.js";
import { closeCalls } from "./analytics.js";
import { compareMock } from "./mock.js";

const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

// Everything on the page, as data.
export function ownerProfile({ owner, weekFiles, league, baseline }) {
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
  let aiTable = null; // the latest such week's table, this owner's seat
  let firstOrderWeek = null; // the first week with a pick order (◆)
  for (const f of recorded) {
    const r = scoreWeek(f, f.recorded.players, league);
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
      aiTable = { week: f.week, html: renderMock(all, f, league, r, owner, { tabs: false, summary: false }) };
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
    columnsWon,
    columnsPlayed,
    chose,
    firstOrderWeek,
    aiTable,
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
    `<p class="owner-sub">${ordinal(p.place)} of ${p.owners} · ${money(p.total)} after Week ${esc(p.latest)}${where ? ` · ${where}` : ""}</p></div>`;
  const tiles =
    `<div class="tiles">` +
    tile("Weeks up", `${p.up} of ${p.weeks}`) +
    tile("Best week", p.bestWeek ? money(p.bestWeek.cents) : "—", p.bestWeek ? `Week ${esc(p.bestWeek.week)}` : "") +
    tile("Worst week", p.worstWeek ? money(p.worstWeek.cents) : "—", p.worstWeek ? `Week ${esc(p.worstWeek.week)}` : "") +
    tile("Team pots", String(p.teamPots.length), [weeksText(p.teamPots), p.sharedPots ? `${p.sharedPots} shared` : ""].filter(Boolean).join(" · ")) +
    tile("Lightning columns", `${p.columnsWon} of ${p.columnsPlayed}`, "won outright") +
    (p.thanksgiving.length ? tile("Thanksgiving pot", "Won", weeksText(p.thanksgiving)) : "") +
    tile("Rounds you chose", p.chose.rounds ? `${p.chose.won} of ${p.chose.rounds}` : "—", p.chose.rounds ? `won (◆${p.firstOrderWeek ? `, since Week ${esc(p.firstOrderWeek)}` : ""})` : "") +
    tile("Close calls", `${p.close.sideWon} won · ${p.close.sideLost} lost`, "Lightning, by 2 or less") +
    `</div>`;
  const picks =
    `<h3>Picks</h3><ul class="owner-list">` +
    (p.favorites.length ? `<li>Favorite Team-table picks: ${p.favorites.map((f) => `${esc(f.player)} (${f.n})`).join(", ")}</li>` : "") +
    `<li>Team-table picks nobody else made: ${p.solo}</li>` +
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
  if (p.aiTable) {
    aiHtml +=
      `<h3>Week ${esc(p.aiTable.week)}: the AI in your seat</h3>` +
      `<p class="owner-note">This is that week's Lightning table with only your picks swapped for what the AI would have picked at the same turns, in the same position in the draft (highlighted). Everyone else's picks are exactly what they really were.</p>` +
      `<div id="owner-mock">${p.aiTable.html}</div>`;
  }
  return head + `<h3>Money week by week</h3>${chart(p.weekly)}` + tiles + picks + aiHtml;
}
