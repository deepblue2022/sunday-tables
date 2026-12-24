// The page's small animations and flourishes, added after js/render.js has drawn the tables (the
// HTML builders stay plain). Browser only. Everything here is decoration: none of it changes a
// number, and it all stands down for viewers who ask for reduced motion.
import { pointsBreakdown } from "./scoring.js";
import { RUNNER, QUARTERBACK, RECEIVER, KICKER, FOOTBALL } from "./players.js";

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// What a player did between two looks at the same week, biggest first: [{kind, n}]. Kinds:
// rushTD, recTD, passTD, twoPt, fg, xp, and yards (n = the points the yards added). Read from the
// stat lines, so a rushing touchdown and a touchdown catch can look different. Nothing when the
// earlier score wasn't known (a game that hadn't loaded), the score is a settled one, or a stat
// correction took something away.
const KINDS = [["rushTD", "rushTD"], ["recTD", "recTD"], ["passTD", "passTD"], ["twoPt", "twoPt"], ["fg", "fgMade"], ["xp", "xpMade"]];
export function scoringPlays(was, now) {
  if (!was || !now?.stats || was.id !== now.id || now.override) return [];
  if (was.state !== "not_started" && was.state !== "live") return [];
  const a = was.stats ?? {};
  const b = now.stats;
  const plays = KINDS.map(([kind, field]) => ({ kind, n: (b[field] ?? 0) - (a[field] ?? 0) })).filter((p) => p.n > 0);
  const yards = (s) => {
    const p = pointsBreakdown(s);
    return p.pass.yards + p.rush.yards + p.rec.yards;
  };
  const more = yards(b) - yards(a);
  if (more > 0) plays.push({ kind: "yards", n: more });
  return plays;
}

// The scenes: the player, what else is on the field, and the word at the end. The moves are in
// index.html (.play.<kind>); `fly` is the ball in the air.
const fly = `<i class="fly">${FOOTBALL}</i>`;
const posts = `<i class="posts"></i>`;
const SCENES = {
  rushTD: { player: RUNNER, word: "TD!" },
  recTD: { player: RECEIVER, field: fly, word: "TD!" },
  passTD: { player: QUARTERBACK, field: fly, word: "TD!" },
  twoPt: { player: RUNNER, field: `<i class="pylon"></i>`, word: "2-PT!" },
  fg: { player: KICKER, field: posts + fly, word: "FG!" },
  xp: { player: KICKER, field: posts + fly, word: "XP!" },
};
// How many of them to say ("2× TD!"): a two-point try's n is its points, so it is never multiplied.
const times = (p) => (p.kind === "twoPt" ? 1 : p.n);
const sceneHtml = (s) => `<i class="scene"><i class="actor">${s.player}</i>${s.field ?? ""}</i>`;

// One player's box: its biggest play acts out over the name and score, which stay in view. The box
// starts at `from`, the score it showed before; as the play ends, the new score and the word pop. The
// whole thing plays three times (yards: once), and then the new score stays.
const TIMES = 3;
const RUN_MS = 1700;
const WORD_MS = 1300;
// The boxes acting something out right now: button -> { to, stop }. While one holds the old score, `to`
// is the true one, so nothing may read a score off the page without asking shownPoints.
const playing = new WeakMap();
export const shownPoints = (button) => playing.get(button)?.to ?? button.querySelector(".pts")?.textContent;
function playInBox(button, play, from) {
  playing.get(button)?.stop();
  const cell = button.closest("td") ?? button;
  const pts = button.querySelector(".pts");
  const to = pts.textContent;
  const s = SCENES[play.kind];
  const word = s ? `${times(play) > 1 ? `${play.n}× ` : ""}${s.word}` : `+${play.n}`;
  const el = document.createElement("span");
  el.className = `play ${play.kind}`;
  el.setAttribute("aria-hidden", "true");
  button.append(el);
  cell.classList.add("bump");
  let timer = null;
  const stop = () => {
    clearTimeout(timer);
    playing.delete(button);
    pts.textContent = to;
    el.remove();
    cell.classList.remove("bump");
    pts.classList.remove("pop");
  };
  playing.set(button, { to, stop });
  const run = (left) => {
    pts.classList.remove("pop");
    if (Number(from) < Number(to)) pts.textContent = from;
    el.innerHTML = s ? sceneHtml(s) : `<i class="scene"><i class="line"></i></i>`;
    timer = setTimeout(() => {
      pts.textContent = to;
      pts.classList.add("pop");
      el.innerHTML = `<em>${word}</em>`;
      timer = setTimeout(() => (left > 1 ? run(left - 1) : stop()), WORD_MS);
    }, s ? RUN_MS : RUN_MS / 2);
  };
  run(s ? TIMES : 1);
}

// `boxes`: [{button, was, now, from}] for every player box on the page, before and after a refresh
// (`from`: the points it showed before). Each box whose player scored acts out that player's biggest
// play, right there in the table. Not when the box's points didn't go up: a touchdown moved from one
// kind to another is a correction, not a score.
export function playScores(boxes) {
  if (reduced()) return 0;
  let n = 0;
  for (const { button, was, now, from } of boxes) {
    const plays = scoringPlays(was, now);
    const old = was?.state === "not_started" ? "0" : from;
    if (!plays.length || !(Number(shownPoints(button)) > Number(old))) continue;
    playInBox(button, plays[0], old);
    n++;
  }
  return n;
}

// A pot line that names a winner gets a trophy.
export function markPots(el) {
  for (const p of el.querySelectorAll("p.pot")) p.classList.toggle("won", /\b(wins|split)\b/.test(p.textContent) && !/provisional/.test(p.textContent));
}

// The standings: a crown for the season's leader.
export function decorateStandings(el, standings) {
  const totals = standings?.totals;
  if (!totals) return;
  const top = Math.max(...Object.values(totals));
  const leaders = Object.keys(totals).filter((k) => totals[k] === top);
  for (const row of el.querySelectorAll("table.standings tbody tr")) {
    const href = row.querySelector("a.owner-link")?.getAttribute("href") ?? "";
    const key = decodeURIComponent(href.replace(/^#owner\//, ""));
    if (!(key in totals)) continue;
    const th = row.querySelector("th");
    if (th && leaders.length === 1 && key === leaders[0] && top > 0 && !th.querySelector(".crown")) {
      th.insertAdjacentHTML("beforeend", `<span class="crown" role="img" title="Leading the season" aria-label="leading the season">👑</span>`);
    }
  }
}
