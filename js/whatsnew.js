// Versions and "What's new" (data/whats-new.json, newest first). Version numbers are
// major.minor.fix: a new feature people would notice moves the middle number, a fix the last.
// Pure functions, no DOM: js/app.js shows them.
import { esc } from "./render.js";

const parse = (v) => (/^\d+\.\d+\.\d+$/.test(v ?? "") ? v.split(".").map(Number) : null);
// <0, 0, >0 like a sort comparator; an unreadable version sorts lowest
export function compareVersions(a, b) {
  const x = parse(a) ?? [-1, -1, -1];
  const y = parse(b) ?? [-1, -1, -1];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

// The usable entries, newest first (anything malformed is left out).
export function versionsOf(data) {
  const list = Array.isArray(data?.versions) ? data.versions : [];
  return list
    .filter((v) => parse(v?.version) && /^\d{4}-\d\d-\d\d$/.test(v?.date ?? "") && !Number.isNaN(new Date(`${v.date}T12:00:00Z`).getTime()) && Array.isArray(v?.notes))
    .sort((a, b) => compareVersions(b.version, a.version));
}

export const latestVersion = (data) => versionsOf(data)[0]?.version ?? null;

// Something new for this viewer: a version newer than the one they last opened the list at.
export const hasUnseen = (data, seen) => {
  const latest = latestVersion(data);
  return Boolean(latest) && (!seen || compareVersions(latest, seen) > 0);
};

const DAY = 24 * 60 * 60 * 1000;
// The latest version's ticker line, for a week after it came out (null otherwise).
export function tickerNote(data, now = new Date()) {
  const v = versionsOf(data)[0];
  if (typeof v?.ticker !== "string" || !v.ticker.trim()) return null;
  const age = now - new Date(`${v.date}T12:00:00Z`);
  return age >= -DAY && age <= 7 * DAY ? v.ticker : null;
}

const fmtDate = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

// The popup's HTML: every version, newest first.
export function whatsNewHtml(data) {
  const list = versionsOf(data);
  if (!list.length) return `<p class="card-msg">Nothing here yet.</p>`;
  return list
    .map(
      (v) =>
        `<h3>v${esc(v.version)} <span class="wn-date">${esc(fmtDate(v.date))}</span></h3>` +
        `<ul>${v.notes.filter((n) => typeof n === "string").map((n) => `<li>${esc(n)}</li>`).join("")}</ul>`,
    )
    .join("\n");
}
