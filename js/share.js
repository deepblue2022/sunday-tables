// Sharing to the group chat: the device's share sheet (navigator.share: phones, and some
// computers), or the clipboard with a "Copied" note where there is none. The text builders are
// pure; `shareText` is the only part that touches the browser.
import { fmtMoney, statRows, isKicker } from "./render.js";
import { kickPoints } from "./scoring.js";

const STATE_WORD = { live: "LIVE", final: "Final", dnp: "Did not play", bye: "Bye", not_started: "Not started", unknown: "Not settled" };
const list = (names) => (names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

// A player's stats card: "Derrick Henry (JohnO · RB3): 23 car, 142 yds, 2 TD = 26 points · LIVE".
export function cardShareText(cell, context = "") {
  const rows = statRows(cell.stats).map((r) => `${r.label} ${r.line}`);
  const who = context ? `${cell.name} (${context})` : cell.name;
  const state = STATE_WORD[cell.state] ?? "";
  const counts = !["not_started", "unknown"].includes(cell.state);
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  let pts = "";
  if (counts && isKicker(cell.stats)) pts = `${plural(kickPoints(cell.stats), "tiebreak point")}${cell.state === "live" ? " so far" : ""}`;
  else if (counts) pts = `${plural(cell.points, "point")}${cell.override ? " (settled score)" : ""}`;
  const line = [rows.join("; "), pts].filter(Boolean).join(" = ");
  return `${who}: ${line || state}${line && state ? ` · ${state}` : ""}`;
}

// The week so far (or final): every owner's money, best first, and who leads the pots.
export function weekShareText(week, league) {
  const r = week?.result;
  if (!r) return null;
  const started = r.team.started || r.lightning.columns.some((c) => c.started) || Boolean(r.thanksgiving?.started);
  if (!started) return null; // nothing to tell before kickoff
  const name = (k) => league.owners.find((o) => o.key === k)?.display ?? k;
  const owners = league.owners.map((o) => o.key);
  const final = Boolean(r.final);
  const money = [...owners].sort((a, b) => r.settlement[b].total - r.settlement[a].total).map((o) => `${name(o)} ${fmtMoney(r.settlement[o].total)}`);
  const lines = [`Week ${week.week}${final ? "" : " so far"}: ${money.join(", ")}.`];
  // each pot speaks for itself: a holiday pool is settled days before the week is
  const pot = (label, p) => {
    if (!p?.started) return;
    const done = !p.provisional;
    const top = Math.max(...owners.map((o) => p.rows[o].total));
    const leaders = done ? p.winners : owners.filter((o) => p.rows[o].total === top);
    if (!leaders.length) return;
    const who = list(leaders.map(name));
    lines.push(done ? `${label}: ${who} ${leaders.length > 1 ? "split it" : "won it"} with ${p.rows[leaders[0]].total}.` : `${label}: ${who} ${leaders.length > 1 ? "lead" : "leads"} with ${top}.`);
  };
  pot(r.thanksgiving?.name ?? "Thanksgiving Day pool", r.thanksgiving);
  pot("Team table", r.team);
  // Lightning: who leads (or won) the most columns
  const leads = {};
  for (const c of r.lightning.columns) if (c.started && c.winners.length === 1) leads[c.winners[0]] = (leads[c.winners[0]] ?? 0) + 1;
  const most = Math.max(0, ...Object.values(leads));
  if (most >= 2) {
    const who = Object.keys(leads).filter((o) => leads[o] === most);
    const done = r.lightning.columns.every((c) => !c.provisional);
    lines.push(`Lightning: ${list(who.map(name))} ${done ? "won" : who.length > 1 ? "lead" : "leads"} ${most} columns${who.length > 1 ? " each" : ""}.`);
  }
  return lines.join("\n");
}

// The page link to send along (no #fragment or query).
export const siteLink = (loc) => `${loc.origin}${loc.pathname}`;

// Hand the text to the phone's share sheet, or copy it. Resolves to "shared", "copied",
// "cancelled" or "failed" so the page can say so.
export async function shareText(text, { nav = globalThis.navigator, url = null } = {}) {
  const full = url ? `${text}\n${url}` : text;
  if (nav?.share) {
    try {
      await nav.share({ text: full }); // the link inside the text: some apps keep only a separate url
      return "shared";
    } catch (err) {
      if (err?.name === "AbortError") return "cancelled";
      // fall through to copying (e.g. share not allowed here)
    }
  }
  try {
    await nav.clipboard.writeText(full);
    return "copied";
  } catch {
    return "failed";
  }
}
