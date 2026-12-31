// Browser glue: load the data files, build the model (js/view.js), render it, and keep it fresh.
import { newState, refresh, statusLine, bannerLines, checkIndex, keptRecorded } from "./view.js";
import { renderTeamTable, renderThanksgiving, renderLightning, renderSettlement, renderStandings, renderCard, nextSort, esc } from "./render.js";
import { scoreItems, seasonFacts, tickerItems, hasLiveGame, itemTime, mixComments, passComments } from "./ticker.js";
import { banterIfOn, tickerCommentary } from "./banter.js";
import { seasonBanter } from "./season-banter.js";
import { analyticsFacts } from "./analytics.js";
import { pickOrder, dayPool } from "./scoring.js";
import { rulesHtml } from "./rules.js";
import { cardShareText, weekShareText, shareText, siteLink } from "./share.js";
import { latestVersion, hasUnseen, tickerNote, whatsNewHtml } from "./whatsnew.js";
import { ownerProfile, renderOwner } from "./owner.js";
import { finishOdds, renderOdds, oddsInfoHtml } from "./odds.js";
import { aiBoard, renderAiBoard } from "./ai-board.js";
import { playScores, shownPoints, markPots, decorateStandings } from "./fx.js";
import { seasonSeries, renderSeasonChart, weekTooltip, seasonChartShell, scales, dims } from "./season-chart.js";

// The fun facts (including the luck and close-call analytics) only change when the data files
// do, so they are worked out once per load of the data (the ticker asks every few seconds).
// The season commentary (js/season-banter.js) likewise, and only while the commentary is on.
let insights = { files: null, banter: null, facts: [], season: [] };
// The odds of finishing first and last: worked out again only when the recorded weeks change (the
// week files are fetched afresh on every refresh, so the key is which weeks are recorded).
let oddsCache = { key: null, odds: null };
function seasonOdds() {
  const key = state.weekFiles.filter((f) => f.recorded).map((f) => `${f.season}-${f.week}`).sort().join() + `|${state.baseline?.through_week ?? 0}`;
  if (oddsCache.key !== key) {
    let odds = null;
    try {
      odds = finishOdds(state.weekFiles, state.league, state.baseline);
    } catch {
      // the odds never stop the page
    }
    oddsCache = { key, odds };
  }
  return oddsCache.odds;
}

function seasonInsights() {
  if (insights.files !== state.weekFiles || insights.banter !== state.banter) {
    let season = [];
    try {
      if (state.banter) season = seasonBanter({ weekFiles: state.weekFiles, league: state.league, baseline: state.baseline, banter: state.banter });
    } catch {
      // a commentary problem never stops the ticker
    }
    insights = {
      files: state.weekFiles,
      banter: state.banter,
      facts: seasonFacts(model.weeks, state.league, analyticsFacts(state.weekFiles, state.league)),
      season,
    };
  }
  return insights;
}

const TIMEOUT_MS = 15000;
const RETRY_MS = 60000;
const $ = (id) => document.getElementById(id);
const hhmm = (d) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
// "Sun 1:00 PM" in the viewer's own time zone
const kickoff = (iso) => new Date(iso).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
const weekPath = (w) => `data/weeks/${w.season}-${String(w.week).padStart(2, "0")}.json`;

// Our own data files: always revalidate, so a new publish shows up without a hard refresh.
async function getData(path) {
  let r;
  try {
    r = await fetch(path, { cache: "no-cache", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new Error(`Could not load ${path}`);
  }
  if (!r.ok) throw new Error(`Could not load ${path} (HTTP ${r.status})`);
  let data;
  try {
    data = await r.json();
  } catch {
    throw new Error(`${path} is not valid JSON`);
  }
  if (data === null || typeof data !== "object") throw new Error(`${path} does not hold the expected data`);
  return data;
}

async function loadData() {
  const [league, baseline, index] = await Promise.all([
    getData("data/league.json"),
    getData("data/baseline.json"),
    getData("data/weeks/index.json"),
  ]);
  checkIndex(index);
  if (!Array.isArray(league.owners)) throw new Error("data/league.json does not list the owners");
  // The league commentary is optional and has its own switch: "on": true in data/banter.json.
  // Switched off or broken, the ticker just shows the scores and the fun facts. It loads alongside
  // the week files; if it can't be loaded this time, the copy already loaded stays.
  const banter = getData("data/banter.json").then(banterIfOn, () => state?.banter ?? null);
  // the version list for "What's new" (optional too: the copy already loaded stays)
  const versions = getData("data/whats-new.json").then((d) => (whatsNew = d), () => whatsNew);
  const weekFiles = await Promise.all(index.map((w) => keptRecorded(w, state) ?? getData(weekPath(w))));
  await versions;
  return { league, baseline, weekFiles, banter: await banter };
}

async function espnFetch(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

let state = null;
let model = null;
let picked = null; // week chosen by the viewer; null = follow the default
let timer = null;
let loading = false;
let lastLoadAt = 0;
let failed = false; // the last load could not finish; try again soon
const shownHtml = {};
const sorts = { settlement: null, standings: null }; // column each table is sorted by; null = league order
let shownProblem = null;
let thruWeek = null; // week the standings' "Thru Wk" column runs through; null = the latest recorded
let shown = null; // {result, weekFile} for the week on screen, so a tapped player box can be found
let cardKey = null; // the player box whose stats card is open
let quipTurn = 0; // which ticker item is showing; moves on every few seconds and on a tap

// Replace an element's HTML only when it changed, keeping each table's sideways scroll position.
function setHtml(id, html) {
  if (shownHtml[id] === html) return;
  const el = $(id);
  const scrolls = [...el.querySelectorAll(".table-wrap")].map((w) => w.scrollLeft);
  el.innerHTML = html;
  shownHtml[id] = html;
  el.querySelectorAll(".table-wrap").forEach((w, i) => {
    if (scrolls[i]) w.scrollLeft = scrolls[i];
  });
}

function banner(messages, isError = false) {
  const el = $("banner");
  el.hidden = messages.length === 0;
  el.className = isError ? "error" : "";
  setHtml("banner", messages.map((m) => `<p>${esc(m)}</p>`).join(""));
}

// The week the player boxes were last drawn for: a score in that same week is acted out
// (js/fx.js); switching weeks doesn't.
let fxWeek = null;
let fxLoadAt = 0; // when the scores drawn last were loaded
const FX_STALE_MS = 10 * 60000; // a page left asleep longer than this just catches up, without acting it all out
function render(dataProblem) {
  shownProblem = dataProblem;
  const { league } = state;
  if (picked !== null && !model.weeks.some((w) => w.week === picked)) picked = null;
  const selected = picked ?? model.defaultWeek;
  const week = model.weeks.find((w) => w.week === selected) ?? null;
  shownWeek = week;
  showVersion();
  $("share-week").hidden = !weekShareText(week, league); // nothing to share before kickoff

  $("league").textContent = league.name ?? "Sunday Tables";
  setHtml("week", model.weeks.map((w) => `<option value="${esc(w.week)}">Week ${esc(w.week)}</option>`).join(""));
  if (week) $("week").value = String(week.week);
  $("week").hidden = model.weeks.length === 0;
  $("updated").textContent = `checked ${hhmm(new Date(lastLoadAt))}`;

  const messages = bannerLines(model, week, hhmm);
  if (dataProblem) messages.unshift(`${dataProblem} — showing what was loaded earlier`);
  banner(messages);

  // "Week 15 · final": the week as the page's headline, how it stands (or what is wrong) in small type under it
  const [headline, ...rest] = !week
    ? ["No weeks published yet."]
    : week.problem ? [`Week ${week.week}`, `cannot be shown: ${week.problem}`] : statusLine(week).split(" · ");
  const how = rest.join(" · ").replace(/^./, (c) => c.toUpperCase());
  setHtml("status", `<h2>${esc(headline)}</h2>${how ? `<p>${esc(how)}</p>` : ""}`);
  const result = week?.result ?? week?.placeholder ?? null;
  const weekFile = week && state.weekFiles.find((f) => f.season === week.season && f.week === week.week);
  const sameWeek = week && fxWeek === `${week.season}-${week.week}`;
  const before = new Map(sameWeek ? playerBoxes().map((b) => [b.dataset.card, { was: cardCell(b.dataset.card)?.cell, from: shownPoints(b) }]) : []);
  shown = result ? { result, weekFile, loaded: Boolean(week.result) } : null;
  setHtml("team", result ? renderTeamTable(result, league, weekFile.team_table.columns, kickoff) : "");
  // the holiday pool (Thanksgiving Day or Christmas Day), only in the week that has one
  const pool = dayPool(weekFile);
  $("thanksgiving-section").hidden = !(result && pool);
  $("nav-pool").hidden = !(result && pool);
  $("nav-pool").textContent = pool?.short ?? "Pool";
  if (pool) $("thanksgiving-title").textContent = pool.name;
  // Christmas week: the festive look (index.html, body.xmas)
  document.body.classList.toggle("xmas", pool?.holiday === "Christmas");
  // Week 17 is always the New Year's week: a midnight band with fireworks (body.newyear)
  document.body.classList.toggle("newyear", weekFile?.week === 17);
  setHtml("thanksgiving", result && pool ? renderThanksgiving(result, league, pool.table.columns, kickoff) : "");
  setHtml("lightning", result ? renderLightning(result, league, kickoff, pickOrder(weekFile, league)) : "");
  // No settlement to show until some real scores have loaded.
  setHtml("settlement", week?.result ? renderSettlement(week.result, league, sorts.settlement) : "");
  setHtml(
    "standings",
    model.standings ? renderStandings(model.standings, league, sorts.standings, thruWeek) : `<p class="pot">Standings cannot be shown: ${esc(model.standingsProblem)}</p>`,
  );
  // no odds before enough weeks are recorded, or once the season is over: no link to them either
  const odds = renderOdds(seasonOdds(), league);
  setHtml("odds", odds);
  $("odds").hidden = $("nav-odds").hidden = !odds;
  // the flourishes (js/fx.js): never allowed to stop the page
  try {
    if (before.size && lastLoadAt - fxLoadAt < FX_STALE_MS) {
      playScores(
        playerBoxes().map((button) => ({ button, ...before.get(button.dataset.card), now: cardCell(button.dataset.card)?.cell })),
      );
    }
    for (const id of ["team", "thanksgiving", "lightning"]) markPots($(id));
    decorateStandings($("standings"), model.standings);
  } catch {
    // decoration only
  }
  fxLoadAt = lastLoadAt;
  fxWeek = week ? `${week.season}-${week.week}` : null;
  document.body.classList.remove("empty");
  document.body.classList.toggle("noweek", !result);
  document.body.classList.toggle("nosettlement", !week?.result);
  if (cardKey) showCard(cardKey); // keep an open card up to date with live scores
  showOwner();
  showQuip(); // the ticker keeps its place; new scores just update the items
}

// ---------- Live score ticker ----------
// Between the scores: the fun facts taking turns with the league commentary (js/banter.js: lines
// written from the live scores of the week being played, and the hand-written data/banter.json).

// The ticker shows the NFL week being played, whichever week the viewer is looking at below:
// ESPN's current week (even before its tables are on the site), or the site's week when that one
// has a game on and ESPN's doesn't (js/view.js picks). Every game's score, with a fun fact or a
// line of commentary after every few games. It is only up while a game is being played.
let tickerList = [];

// The comments between the scores (fun facts taking turns with the commentary) are fixed for a
// whole pass through the games, so the line on screen never turns into another one halfway
// through: only the scores update in place. A new pass, a change to the commentary file (switched
// off) or the bar or tab coming back picks up new facts and live lines.
let keptComments = null;
function comments(scoreboard) {
  keptComments = passComments(keptComments, { pass: tickerPass, banter: state.banter }, () => {
    let banter = [];
    try {
      banter = tickerCommentary({ weeks: model.weeks, weekFiles: state.weekFiles, scoreboard, standings: model.standings, league: state.league, banter: state.banter, season: seasonInsights().season });
    } catch {
      // a commentary problem never stops the scores
    }
    // the latest version's note leads, for a week after it comes out (site news, not banter: it
    // shows with the commentary switched off too)
    const note = tickerNote(whatsNew);
    return [...(note ? [note] : []), ...mixComments(seasonInsights().facts, banter)];
  });
  return keptComments.list;
}

function buildTicker() {
  // the week being played (js/view.js picks it); the ticker is only up while a game is being played
  const scoreboard = model.tickerScoreboard;
  if (!hasLiveGame(scoreboard)) return [];
  const games = scoreItems(scoreboard, kickoff);
  const every = 3;
  // each pass through the games shows the next comments along
  return tickerItems({ games, comments: comments(scoreboard), every, turn: tickerPass * Math.floor(games.length / every) });
}

// The rule that keeps the ticker moving: whenever the bar is up, a tick is pending. The pending
// tick is cleared when the bar hides, and set again whenever it shows (also after a gap between
// games, e.g. from the late afternoon games into the night game).
function showQuip() {
  const el = $("quip");
  tickerList = buildTicker();
  if (!tickerList.length) {
    el.hidden = true;
    stopTick();
    quipTurn = 0; // when it comes back (the next game), start with the live games
    shownTurn = null;
    keptComments = null; // and with fresh comments
    return;
  }
  el.hidden = false;
  const item = tickerList[quipTurn % tickerList.length];
  const moved = shownTurn !== null && shownTurn !== quipTurn;
  shownTurn = quipTurn;
  const put = () => {
    $("quip-dot").hidden = !item.live;
    $("quip-text").classList.toggle("fact", Boolean(item.comment));
    const run = $("quip-run");
    if (run.textContent !== item.text) {
      run.getAnimations().forEach((a) => a.cancel());
      run.textContent = item.text;
      scrollRun(item);
      // A new item gets its own full time on screen. The same item with a new score or clock
      // (a refresh) keeps the time it already had; a comment whose words changed (rare: the
      // number of games changed mid-pass) gets the time its new words need.
      if (moved || tickTimer === null || item.comment) scheduleTick();
    } else if (tickTimer === null) {
      scheduleTick(); // same words, but nothing pending (the bar just came back): start again
    }
  };
  if (flipping && !moved) return; // a refresh in the middle of a flip: the flip shows the item
  // Moving to the next item flips it in: the old one slides up and out, the new one up into
  // place. A refresh that only updates the score of the item on show just changes the text.
  if (!moved || reduceMotion.matches || !$("quip-text").animate) return put();
  const box = $("quip-body");
  const flip = ++flipCount;
  flipping = true;
  box.getAnimations().forEach((a) => a.cancel());
  const done = () => {
    if (flip !== flipCount) return; // a newer flip (a quick second tap) took over
    flipping = false;
    put();
    box.animate([{ transform: "translateY(70%)", opacity: 0 }, { transform: "translateY(0)", opacity: 1 }], { duration: 220, easing: "ease-out" });
  };
  box
    .animate([{ transform: "translateY(0)", opacity: 1 }, { transform: "translateY(-70%)", opacity: 0 }], { duration: 160, easing: "ease-in" })
    .finished.then(done, done);
}
let shownTurn = null; // the ticker item on screen, so a flip only plays when it changes
let flipping = false;
let flipCount = 0;
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// The bar is one line. An item too long for it (a fun fact) waits a moment so its start
// can be read, scrolls left at reading speed until its end is in view, and holds there; the
// next item comes after that. With reduced motion it wraps onto two lines instead.
const SCROLL_PX_PER_S = 55;
const SCROLL_WAIT_MS = 1000;
const SCROLL_HOLD_MS = 1300;
let dwell = 4500; // how long the item on show stays up (set per item by scrollRun)
function scrollRun(item) {
  const run = $("quip-run");
  const over = run.offsetWidth - $("quip-text").clientWidth;
  const base = itemTime(item); // live games stay longest, games still to play shortest
  dwell = base;
  if (over <= 2 || reduceMotion.matches || !run.animate) return;
  const ms = (over / SCROLL_PX_PER_S) * 1000;
  run.animate([{ transform: "translateX(0)" }, { transform: `translateX(${-over}px)` }], {
    duration: ms,
    delay: SCROLL_WAIT_MS,
    easing: "linear",
    fill: "forwards",
  });
  dwell = Math.max(base, SCROLL_WAIT_MS + ms + SCROLL_HOLD_MS);
}

let tickerPass = 0; // full passes through the games so far; moves the comments along each pass
function nextQuip() {
  if (!model || $("quip").hidden) return;
  quipTurn++;
  if (quipTurn >= tickerList.length) {
    // the end of a pass (also when the list got shorter): start over, with the next facts
    quipTurn = 0;
    tickerPass++;
  }
  showQuip();
}
// Each new item sets its own time on screen; a hidden tab just waits. `tickTimer` is null
// exactly when no tick is pending.
let tickTimer = null;
function scheduleTick() {
  clearTimeout(tickTimer);
  tickTimer = setTimeout(() => {
    tickTimer = null;
    if (document.hidden) scheduleTick();
    else nextQuip();
  }, dwell);
}
function stopTick() {
  clearTimeout(tickTimer);
  tickTimer = null;
}
$("quip-text").addEventListener("click", () => {
  stopTick(); // a tap moves on now; the next item gets its full time
  nextQuip();
});

// ---------- Stats card ----------


const playerBoxes = () => [...document.querySelectorAll("button[data-card]")];

// The player cell and its label ("Kevin · QB3") for a box key from js/render.js, or null.
function cardCell(key) {
  if (!shown) return null;
  const [table, a, b] = key.split("|");
  const owner = (k) => state.league.owners.find((o) => o.key === k)?.display ?? k;
  if (table === "t") {
    const cell = shown.result.team.rows[a]?.players[Number(b)];
    return cell ? { cell, context: `${owner(a)} · ${shown.weekFile.team_table.columns[Number(b)]}` } : null;
  }
  if (table === "g") {
    const cell = shown.result.thanksgiving?.rows[a]?.players[Number(b)];
    const pool = dayPool(shown.weekFile);
    return cell && pool ? { cell, context: `${owner(a)} · ${pool.holiday} ${pool.table.columns[Number(b)]}` } : null;
  }
  const col = shown.result.lightning.columns[Number(a)];
  const cell = col?.cells[b];
  return cell ? { cell, context: `${owner(b)} · ${col.name}` } : null;
}

function showCard(key) {
  const dialog = $("card");
  const found = cardCell(key);
  if (!found) {
    if (dialog.open) dialog.close();
    return;
  }
  cardKey = key;
  setHtml("card-body", renderCard(found.cell, found.context, kickoff, shown.loaded));
  if (!dialog.open) dialog.showModal();
}

for (const id of ["team", "thanksgiving", "lightning"]) {
  $(id).addEventListener("click", (e) => {
    const key = e.target.closest?.("button[data-card]")?.dataset.card;
    if (key) showCard(key);
  });
}
// Close on the × button or a tap outside the card (the backdrop is the dialog element itself).
$("card").addEventListener("click", (e) => {
  if (e.target === $("card") || e.target.closest?.("[data-close]")) $("card").close();
});
$("card").addEventListener("close", () => {
  // put keyboard focus back on the box the card came from
  const key = cardKey;
  cardKey = null;
  [...document.querySelectorAll("button[data-card]")].find((b) => b.dataset.card === key)?.focus();
});

// ---------- Rules popup ----------
// RULES.md is read fresh each time the popup opens, so a rules change shows up after a publish.
async function showRules() {
  const dialog = $("rules");
  if (!dialog.open) dialog.showModal();
  let html;
  try {
    const r = await fetch("RULES.md", { cache: "no-cache", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!r.ok) throw new Error();
    const rules = rulesHtml(await r.text());
    html = rules.html;
  } catch {
    html = '<p class="card-msg">Could not load the rules. Try again in a moment.</p>';
  }
  setHtml("rules-body", html);
  $("rules-body").scrollTop = 0;
}
$("rules-open").addEventListener("click", showRules);
$("sections").addEventListener("click", (e) => {
  const to = e.target.closest("[data-to]")?.dataset.to;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!to) return;
  $(to).scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
  // the keyboard and a screen reader carry on from there
  const heading = $(to).querySelector("h2");
  heading?.setAttribute("tabindex", "-1");
  heading?.focus({ preventScroll: true });
});
$("rules").addEventListener("click", (e) => {
  if (e.target === $("rules") || e.target.closest?.("[data-close]")) $("rules").close();
});

// ---------- Owner pages ----------
// "#owner/<key>" shows that owner's season in place of the week's tables; "#" (or anything else)
// goes back.
const ownerFromHash = () => {
  const m = /^#owner\/(.+)$/.exec(location.hash);
  let key = null;
  try { key = m ? decodeURIComponent(m[1]) : null; } catch { return null; }
  return key && state?.league.owners.some((o) => o.key === key) ? key : null;
};
// the week on now, for its live AI table: the latest week with an AI draft that isn't recorded
function liveAiWeek() {
  const live = [...(model?.weeks ?? [])].reverse().find((w) => state.weekFiles.find((f) => f.season === w.season && f.week === w.week && f.ai_draft && !f.recorded));
  const liveFile = live && state.weekFiles.find((f) => f.season === live.season && f.week === live.week);
  return live ? { weekFile: liveFile, result: live.result ?? live.placeholder ?? null, players: live.players ?? {} } : null;
}
function showOwner() {
  const owner = ownerFromHash();
  document.body.classList.toggle("owner-mode", Boolean(owner));
  const el = $("owner-page");
  el.hidden = !owner;
  if (!owner || !state) return;
  let html;
  try {
    html = renderOwner(ownerProfile({ owner, weekFiles: state.weekFiles, league: state.league, baseline: state.baseline, current: liveAiWeek(), odds: seasonOdds() }));
  } catch (err) {
    html = `<p class="card-msg">This page couldn't be shown: ${esc(err.message)}</p>`;
  }
  setHtml("owner-page", html);
}
window.addEventListener("hashchange", () => {
  if (model) showOwner();
  window.scrollTo(0, 0);
});

// ---------- Version and "What's new" ----------
// data/whats-new.json; the dot shows until this viewer has opened the list at the latest version
// (remembered on this device only).
let whatsNew = null;
const SEEN_KEY = "sundayTablesSeenVersion";
const seenVersion = () => {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
};
function showVersion() {
  const v = latestVersion(whatsNew);
  $("version").textContent = v ? `Sunday Tables v${v}` : "Sunday Tables";
  $("whatsnew-open").hidden = !v;
  $("whatsnew-dot").hidden = !hasUnseen(whatsNew, seenVersion());
}
$("whatsnew-open").addEventListener("click", () => {
  setHtml("whatsnew-body", whatsNewHtml(whatsNew));
  $("whatsnew").showModal();
  $("whatsnew-body").scrollTop = 0;
  try {
    localStorage.setItem(SEEN_KEY, latestVersion(whatsNew) ?? "");
  } catch {
    // private mode or storage blocked: the dot just shows again next time
  }
  $("whatsnew-dot").hidden = true;
});
// ---------- The season chart: seven lines that draw themselves, week by week ----------
const MS_PER_WEEK = 650;
let sc = { series: null, t: 0, highlight: null, raf: 0, last: 0 };
const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
function drawSeason() {
  const el = $("sc-chart");
  if (!el || !sc.series) return;
  el.innerHTML = renderSeasonChart(sc.series, state.league, { t: sc.t, highlight: sc.highlight, hover: sc.hover ?? null, width: el.clientWidth || 640 });
  const i = Math.round(sc.t);
  $("sc-week").value = String(i);
  const w = sc.series.weeks[i];
  $("sc-week").setAttribute("aria-valuetext", w === 0 ? "Start of the season" : `After Week ${w}`);
}
// everyone's totals for one week, under the chart
function showWeekTip(i) {
  sc.hover = i;
  drawSeason();
  $("sc-tipbox").innerHTML = weekTooltip(sc.series, state.league, i);
  $("sc-tipbox").hidden = false;
}
function stopSeason() {
  cancelAnimationFrame(sc.raf);
  sc.raf = 0;
  const b = $("sc-play");
  if (b) b.textContent = sc.series && sc.t >= sc.series.weeks.length - 1 ? "Replay" : "Play";
}
function stepSeason(now) {
  const n = sc.series.weeks.length - 1;
  sc.t = Math.max(0, Math.min(n, sc.t + Math.max(0, now - sc.last) / MS_PER_WEEK));
  sc.last = now;
  drawSeason();
  if (sc.t >= n) return stopSeason();
  sc.raf = requestAnimationFrame(stepSeason);
}
function playSeason() {
  if (!sc.series) return;
  if (sc.t >= sc.series.weeks.length - 1) sc.t = 0;
  sc.hover = null;
  $("sc-tipbox").hidden = true;
  sc.last = performance.now();
  $("sc-play").textContent = "Pause";
  sc.raf = requestAnimationFrame(stepSeason);
}
// ---------- Owners vs the AI (a popup from the standings) ----------
$("ai-open").addEventListener("click", () => {
  let html;
  try {
    html = renderAiBoard(aiBoard(state.weekFiles, state.league, liveAiWeek()), state.league);
  } catch (err) {
    html = `<p class="card-msg">This couldn't be shown: ${esc(err.message)}</p>`;
  }
  setHtml("ai-body", html);
  $("ai").showModal();
  $("ai-body").scrollTop = 0;
});
$("ai").addEventListener("click", (e) => {
  if (e.target === $("ai") || e.target.closest?.("[data-close]")) $("ai").close();
});

$("season-open").addEventListener("click", () => {
  let series = null;
  try {
    series = seasonSeries(state.weekFiles, state.league, state.baseline);
  } catch {
    // the chart never stops the page
  }
  // opened from an owner's page: that owner's line starts picked out
  const mine = ownerFromHash();
  sc = { series, t: series ? (reducedMotion() ? series.weeks.length - 1 : 0) : 0, highlight: mine, hover: null, raf: 0, last: 0 };
  $("season-body").innerHTML = seasonChartShell(series, state.league);
  $("season").showModal();
  if (!series) return;
  if (mine) $("season-body").querySelector(`[data-sc-owner="${CSS.escape(mine)}"]`)?.setAttribute("aria-pressed", "true");
  drawSeason();
  if (reducedMotion()) stopSeason();
  else playSeason();
});
$("season").addEventListener("close", stopSeason);
window.addEventListener("resize", () => {
  if ($("season").open) drawSeason();
});
$("season").addEventListener("click", (e) => {
  if (e.target === $("season") || e.target.closest?.("[data-close]")) return $("season").close();
  if (e.target.closest?.("#sc-play")) return sc.raf ? stopSeason() : playSeason();
  const leg = e.target.closest?.("[data-sc-owner]");
  if (leg) {
    sc.highlight = sc.highlight === leg.dataset.scOwner ? null : leg.dataset.scOwner;
    $("season-body").querySelectorAll("[data-sc-owner]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.scOwner === sc.highlight)));
    drawSeason();
  }
});
$("season").addEventListener("input", (e) => {
  if (e.target.id !== "sc-week") return;
  sc.t = Number(e.target.value);
  stopSeason();
  showWeekTip(sc.t);
});
// hover or tap on the chart: a crosshair and everyone's totals that week
function showWeekAt(e) {
  const svg = e.target.closest?.(".season-chart");
  if (!svg || !sc.series) return;
  const box = svg.getBoundingClientRect();
  const s = scales(sc.series, dims($("sc-chart").clientWidth || 640));
  const vx = ((e.clientX - box.left) / box.width) * s.W;
  const i = Math.max(0, Math.min(Math.floor(sc.t), Math.round(((vx - s.PAD.left) / (s.W - s.PAD.left - s.PAD.right)) * s.n)));
  if (sc.hover === i) return;
  showWeekTip(i);
}
$("season").addEventListener("pointermove", (e) => {
  if (!sc.raf) showWeekAt(e);
});
$("season").addEventListener("pointerdown", (e) => {
  if (e.target.closest?.(".season-chart")) {
    stopSeason();
    showWeekAt(e);
  }
});

// ---------- "How these odds work" ----------
$("odds").addEventListener("click", (e) => {
  if (!e.target.closest?.("[data-odds-info]")) return;
  setHtml("odds-info-body", oddsInfoHtml(seasonOdds()));
  $("odds-info").showModal();
  $("odds-info-body").scrollTop = 0;
});
$("odds-info").addEventListener("click", (e) => {
  if (e.target === $("odds-info") || e.target.closest?.("[data-close]")) $("odds-info").close();
});
$("whatsnew").addEventListener("click", (e) => {
  if (e.target === $("whatsnew") || e.target.closest?.("[data-close]")) $("whatsnew").close();
});

// ---------- Sharing to the group chat ----------
let shownWeek = null; // the week on screen, for "Share this week"
let toastTimer = null;
// A short note ("Copied") above everything, the stats card included (a popover is in the top layer).
function toast(message) {
  const el = $("toast");
  // inside an open stats card, so it isn't inert behind it (and gets announced)
  (document.querySelector("dialog[open]") ?? document.body).append(el);
  el.textContent = "";
  try {
    if (!el.matches(":popover-open")) el.showPopover();
  } catch {
    // no popover support: it shows as a plain element while it has text
  }
  // the text after it is showing, so screen readers announce it
  requestAnimationFrame(() => (el.textContent = message));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    try {
      el.hidePopover();
    } catch {
      // no popover support
    }
    el.textContent = "";
  }, 3500);
}
async function share(text) {
  if (!text) return;
  const how = await shareText(text, { url: siteLink(location) });
  if (how === "copied") toast("Copied: paste it in the group chat");
  else if (how === "failed") toast("Couldn't share or copy from this browser");
}
// the ticker: the line on show (a score or a comment)
$("quip-share").addEventListener("click", () => {
  const item = tickerList.length ? tickerList[quipTurn % tickerList.length] : null;
  share(item?.text);
});
// the stats card: that player's line
$("card-share").addEventListener("click", () => {
  const found = cardKey ? cardCell(cardKey) : null;
  if (found) share(cardShareText(found.cell, found.context));
});
// the week on screen: everyone's money so far and who leads the pots
$("share-week").addEventListener("click", () => share(weekShareText(shownWeek, state.league)));

// Nothing can be shown at all (first load failed): say why and keep trying.
function fatal(message) {
  banner([message], true);
  setHtml("status", "");
  document.body.classList.add("empty");
}

function schedule() {
  clearTimeout(timer);
  timer = null;
  const delay = failed ? RETRY_MS : model?.pollMs;
  if (delay && !document.hidden) timer = setTimeout(load, delay);
}

async function load() {
  if (loading) return;
  loading = true;
  $("refresh").disabled = true;
  failed = false;
  try {
    // Re-read the data files every time (recorded weeks excepted: see keptRecorded), so a newly
    // published week appears in an open tab. If that fails but an earlier load worked, keep
    // showing the earlier data.
    let dataProblem = null;
    try {
      const data = await loadData();
      state = newState(data, state);
    } catch (err) {
      if (!state) throw err;
      dataProblem = err.message;
      failed = true;
    }
    model = await refresh(state, espnFetch);
    lastLoadAt = Date.now();
    render(dataProblem);
  } catch (err) {
    failed = true;
    if (model) banner([`Could not refresh: ${err.message}`], true);
    else fatal(err.message);
  } finally {
    loading = false;
    $("refresh").disabled = false;
    schedule();
  }
}

$("week").addEventListener("change", (e) => {
  picked = Number(e.target.value);
  if (model) render(null);
});
$("refresh").addEventListener("click", load);
// The week picker in the standings header.
$("standings").addEventListener("change", (e) => {
  if (!e.target.matches?.("select[data-thru]") || !model) return;
  const week = Number(e.target.value);
  // picking the latest week means "follow the latest", so a newly recorded week takes over
  thruWeek = week === model.standings?.recordedThrough ? null : week;
  render(shownProblem);
  $("standings").querySelector("select[data-thru]")?.focus();
});
// Clicking a column header in the settlement or standings table sorts by that column.
for (const id of Object.keys(sorts)) {
  $(id).addEventListener("click", (e) => {
    const key = e.target.closest?.("button[data-sort]")?.dataset.sort;
    if (!key || !model) return;
    sorts[id] = nextSort(sorts[id], key);
    render(shownProblem);
    // the header was rebuilt; keep keyboard focus on the column just used
    [...$(id).querySelectorAll("button[data-sort]")].find((b) => b.dataset.sort === key)?.focus();
  });
}
// A hidden tab stops polling; when it comes back, catch up straight away if it has been a while.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) keptComments = null; // back from a while away: no live lines with old scores
  if (document.hidden) clearTimeout(timer);
  else if (Date.now() - lastLoadAt > RETRY_MS) load();
  else schedule();
});
load();
