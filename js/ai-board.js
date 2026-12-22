// Owners vs the AI: every week with an AI mock draft, each owner's Lightning points minus the AI's
// picks at the same turns (plus = the owner outscored the AI). Pure functions, no DOM: js/app.js
// shows it in a popup from the standings.
import { scoreWeek } from "./scoring.js";
import { compareMock } from "./mock.js";
import { esc, showsDash } from "./render.js";

const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");

// {weeks: [{week, live, done, started, diffs: {owner: real − AI}, best: [owners], worst: [owners]}] oldest
// first, owners: [{key, total, beat, lost, level, weeks}] best total first, ai: {beat, lost, level}
// over every recorded seat}, or null when no week has an AI draft. Recorded weeks of the latest
// season count; `current` ({weekFile, result, players}), when it is an unrecorded AI week with a
// result, adds a live column that stays out of the totals.
export function aiBoard(weekFiles, league, current = null) {
  const season = Math.max(...weekFiles.map((f) => f.season));
  const keys = league.owners.map((o) => o.key);
  const weeks = [];
  const add = (f, result, players, live) => {
    const m = compareMock(f, result, players, league);
    if (!m) return;
    const diffs = {};
    for (const k of keys) if (m[k]) diffs[k] = 0 - m[k].diff; // compareMock's diff is AI − real (0 - x: no −0)
    const ks = Object.keys(diffs);
    if (!ks.length) return;
    const top = Math.max(...ks.map((k) => diffs[k]));
    const bottom = Math.min(...ks.map((k) => diffs[k]));
    weeks.push({
      week: f.week,
      live,
      done: !live || ks.every((k) => m[k].done),
      started: ks.some((k) => m[k].rounds.some((r) => !showsDash(r.real.state) || !showsDash(r.ai.state))),
      diffs,
      best: ks.filter((k) => diffs[k] === top),
      worst: top === bottom ? [] : ks.filter((k) => diffs[k] === bottom),
    });
  };
  for (const f of weekFiles.filter((x) => x.season === season && x.recorded && x.ai_draft).sort((a, b) => a.week - b.week)) {
    add(f, scoreWeek(f, f.recorded.players, league), f.recorded.players, false);
  }
  const cf = current?.weekFile;
  if (cf?.ai_draft && !cf.recorded && cf.season === season && current.result && !weeks.some((w) => w.week === cf.week)) {
    add(cf, current.result, current.players ?? {}, true);
  }
  if (!weeks.length) return null;
  const counted = weeks.filter((w) => !w.live);
  const owners = keys
    .map((key) => {
      const ds = counted.map((w) => w.diffs[key]).filter((d) => d !== undefined);
      return {
        key,
        total: ds.reduce((a, b) => a + b, 0),
        beat: ds.filter((d) => d > 0).length,
        lost: ds.filter((d) => d < 0).length,
        level: ds.filter((d) => d === 0).length,
        weeks: ds.length,
      };
    })
    .sort((a, b) => b.total - a.total || keys.indexOf(a.key) - keys.indexOf(b.key));
  const ai = { beat: 0, lost: 0, level: 0 }; // from the AI's side
  for (const o of owners) {
    ai.beat += o.lost;
    ai.lost += o.beat;
    ai.level += o.level;
  }
  return { weeks, owners, ai, recorded: counted.length };
}

const names = (league, ks) => {
  const n = ks.map((k) => esc(league.owners.find((o) => o.key === k)?.display ?? k));
  return n.length <= 2 ? n.join(" and ") : `${n.slice(0, -1).join(", ")} and ${n.at(-1)}`;
};

// The popup's body.
export function renderAiBoard(board, league) {
  if (!board) return `<p class="rules-note">This shows once a week has an AI mock draft.</p>`;
  const name = (k) => esc(league.owners.find((o) => o.key === k)?.display ?? k);
  const cls = (d) => (d > 0 ? "ai-up" : d < 0 ? "ai-down" : "");
  // one line per week, newest first
  const lines = [...board.weeks]
    .reverse()
    .map((w) => {
      const best = w.best.length ? w.diffs[w.best[0]] : 0;
      const worst = w.worst.length ? w.diffs[w.worst[0]] : 0;
      const beat = Object.values(w.diffs).filter((d) => d > 0).length;
      const seats = Object.keys(w.diffs).length;
      const label = `Week ${esc(w.week)}${w.live && !w.done ? " so far" : w.live ? " (final, not recorded yet)" : ""}`;
      if (!w.started) return `<li><strong>${label}:</strong> no games yet.</li>`;
      if (Object.values(w.diffs).every((d) => d === 0)) return `<li><strong>${label}:</strong> everyone level with the AI.</li>`;
      const parts = [
        best > 0 ? `best against the AI: ${names(league, w.best)} (${signed(best)})` : `nobody beat the AI`,
        worst < 0 ? `the AI did best against ${names(league, w.worst)} (${signed(worst)})` : null,
        beat > 0 ? `${beat} of ${seats} beat it` : null,
      ].filter(Boolean);
      return `<li><strong>${label}:</strong> ${parts.join("; ")}.</li>`;
    })
    .join("");
  const weekHeads = board.weeks.map((w) => `<th>Wk ${esc(w.week)}${!w.live ? "" : `<span class="ai-sofar">${w.done ? "not recorded" : "so far"}</span>`}</th>`).join("");
  const rows = board.owners
    .map((o) => {
      const tds = board.weeks
        .map((w) => {
          const d = w.diffs[o.key];
          if (d === undefined || !w.started) return `<td${w.live ? ' class="ai-live"' : ""}>–</td>`;
          const star = w.best.includes(o.key) && w.diffs[o.key] > 0 ? `<span class="ai-star" aria-label="best that week">★</span>` : "";
          return `<td class="${cls(d)}${w.live ? " ai-live" : ""}">${star}${signed(d)}</td>`;
        })
        .join("");
      const rec = o.weeks ? `${o.beat}–${o.lost}${o.level ? `–${o.level}` : ""}` : "–";
      return `<tr><th scope="row"><a class="owner-link" href="#owner/${encodeURIComponent(o.key)}" data-close>${name(o.key)}</a></th>${tds}<td class="ai-total ${cls(o.total)}">${o.weeks ? signed(o.total) : "–"}</td><td>${rec}</td></tr>`;
    })
    .join("");
  const a = board.ai;
  const record = board.recorded
    ? `<p class="rules-note">The AI's record over ${board.recorded} recorded week${board.recorded === 1 ? "" : "s"}: ${a.beat} win${a.beat === 1 ? "" : "s"}, ${a.lost} loss${a.lost === 1 ? "" : "es"}${a.level ? `, ${a.level} level` : ""}, one game per owner per week.</p>`
    : "";
  return (
    `<p class="rules-note">Each owner's Lightning points minus what the AI's picks would have scored in the same seat, at the same turns. Plus means the owner beat the AI. Points only, no money. ★ marks the week's best against the AI.</p>` +
    `<ul class="ai-weeks">${lines}</ul>` +
    `<div class="table-wrap"><table class="ai-board"><thead><tr><th>Owner</th>${weekHeads}<th>Season</th><th>W–L</th></tr></thead><tbody>${rows}</tbody></table></div>` +
    record +
    (board.weeks.some((w) => w.live) ? `<p class="rules-note">A week that isn't recorded yet shows live and joins the Season total once it is.</p>` : "") +
    `<p class="rules-note">Each owner's page has the full table with the AI in their seat.</p>`
  );
}
