// Each owner's chance of finishing the regular season first and last, from the recorded weeks.
// The rest of the season is simulated from the current standings: each simulated week is one of
// this season's real weeks, its results dealt out to the owners at random (so every owner is
// treated as equally likely to have a good week), with every result made 50% bigger for the
// injuries and playoff rest of the last weeks. The money stays zero-sum. A fixed seed per
// recorded week keeps the numbers the same on every load. Pure functions, no DOM.
import { seasonStats } from "./season-banter.js";
import { esc } from "./render.js";

export const SEASON_WEEKS = 18;
export const VOLATILITY = 1.5;
export const RUNS = 20000;
export const MIN_WEEKS = 3; // fewer recorded weeks than this is too little to draw on

// A small seeded random number generator (mulberry32): the same seed gives the same numbers.
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// {owners, latest, left, runs, first: {owner: 0..1}, last: {owner: 0..1}}, or null when there is
// nothing sound to simulate: fewer than MIN_WEEKS recorded weeks, a gap in the recorded weeks
// (its money would be missed), or the regular season is over.
export function finishOdds(weekFiles, league, baseline, { runs = RUNS, volatility = VOLATILITY, seasonWeeks = SEASON_WEEKS } = {}) {
  if (!weekFiles.length) return null;
  const s = seasonStats(weekFiles, league, baseline);
  if (!s.totals || s.weeks < MIN_WEEKS || s.latest >= seasonWeeks) return null;
  const owners = s.owners;
  // every week from the first the standings count to the latest must be recorded
  const counted = new Set(s.per[owners[0]].weekly.map((w) => w.week));
  for (let w = s.fromWeek; w <= s.latest; w++) if (!counted.has(w)) return null;
  const left = seasonWeeks - s.latest;
  // the real weeks, each as one result per owner
  const weeks = s.per[owners[0]].weekly.map((_, i) => owners.map((o) => s.per[o].weekly[i].cents));
  const rand = seeded(s.latest * 7919 + s.weeks);
  const first = Object.fromEntries(owners.map((o) => [o, 0]));
  const last = { ...first };
  const tot = new Array(owners.length);
  const deal = owners.map((_, i) => i);
  for (let t = 0; t < runs; t++) {
    owners.forEach((o, i) => (tot[i] = s.totals[o]));
    for (let w = 0; w < left; w++) {
      const week = weeks[Math.floor(rand() * weeks.length)];
      // shuffle who gets which result (Fisher-Yates)
      for (let i = deal.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [deal[i], deal[j]] = [deal[j], deal[i]];
      }
      for (let i = 0; i < owners.length; i++) tot[i] += volatility * week[deal[i]];
    }
    const hi = Math.max(...tot);
    const lo = Math.min(...tot);
    const tops = owners.filter((_, i) => tot[i] === hi);
    const bottoms = owners.filter((_, i) => tot[i] === lo);
    for (const o of tops) first[o] += 1 / tops.length;
    for (const o of bottoms) last[o] += 1 / bottoms.length;
  }
  for (const o of owners) {
    first[o] /= runs;
    last[o] /= runs;
  }
  return { owners, latest: s.latest, left, runs, totals: s.totals, first, last };
}

// "31%", "0.4%", "under 0.1%", "over 99.9%" — never 0% or 100%: nothing is settled until Week 18.
export function fmtChance(p) {
  const pct = p * 100;
  if (pct < 0.1) return "under 0.1%";
  if (pct > 99.9) return "over 99.9%";
  if (pct < 1 || pct > 99) return `${pct.toFixed(1)}%`;
  return `${Math.round(pct)}%`;
}

// The main page's table, owners in standings order.
export function renderOdds(odds, league) {
  if (!odds) return "";
  const name = (k) => league.owners.find((o) => o.key === k)?.display ?? k;
  const order = [...odds.owners].sort((a, b) => odds.totals[b] - odds.totals[a]);
  const rows = order
    .map((o) => `<tr><th scope="row"><a class="owner-link" href="#owner/${encodeURIComponent(o)}">${esc(name(o))}</a></th><td class="total">${fmtChance(odds.first[o])}</td><td class="total">${fmtChance(odds.last[o])}</td></tr>`)
    .join("");
  return (
    `<div class="odds-head"><h3 class="odds-title">Odds of finishing</h3><button type="button" class="linklike" data-odds-info>How these odds work</button></div>` +
    `<div class="table-wrap"><table class="odds"><thead><tr><th>Owner</th><th>First</th><th>Last</th></tr></thead><tbody>${rows}</tbody></table></div>`
  );
}

// The "How these odds work" popup.
export function oddsInfoHtml(odds) {
  if (!odds) return "";
  return (
    `<p>The site plays out the last ${odds.left} week${odds.left === 1 ? "" : "s"} of the regular season ${odds.runs.toLocaleString("en-US")} times, starting from the standings after Week ${esc(odds.latest)}, and counts how often each owner ends up first and last.</p>` +
    `<ul>` +
    `<li><strong>Each simulated week</strong> is one of this season's real weeks, with its results dealt out to the owners at random. Every owner is treated as equally likely to have a good week; the head start comes only from the current standings.</li>` +
    `<li><strong>50% wilder:</strong> every simulated week's wins and losses are made 50% bigger, to allow for upsets, injuries and rested starters.</li>` +
    `<li><strong>The money still balances:</strong> what one owner wins in a simulated week, the others lose.</li>` +
    `<li><strong>Never 0% or 100%:</strong> a very long shot shows as "under 0.1%". Nothing is settled until Week 18.</li>` +
    `<li>The odds change only when a week is recorded, not during the games. They show once ${MIN_WEEKS} weeks are recorded and stop after Week ${SEASON_WEEKS}.</li>` +
    `</ul>` +
    `<p>Last place buys lunch.</p>`
  );
}

// One line for an owner's page.
export function oddsLine(odds, owner) {
  if (!odds || !(owner in odds.first)) return "";
  return `<p class="owner-odds">Chance of finishing first: <strong>${fmtChance(odds.first[owner])}</strong> · last: <strong>${fmtChance(odds.last[owner])}</strong></p>`;
}
