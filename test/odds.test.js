// The odds of finishing first and last (js/odds.js), on the real recorded weeks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { finishOdds, fmtChance, renderOdds, oddsLine, oddsInfoHtml } from "../js/odds.js";
import { ownerProfile, renderOwner } from "../js/owner.js";

const read = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"));
const league = read("league.json");
const baseline = read("baseline.json");
const files = read("weeks/index.json").map((w) => read(`weeks/${w.season}-${String(w.week).padStart(2, "0")}.json`));
// Frozen at Weeks 1-10 (all recorded), so the tests don't move as later weeks are recorded.
const recorded = files.filter((f) => f.recorded && f.season === 2026 && f.week <= 10);
const opts = { seasonWeeks: 18 };
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);

test("the odds: each column adds up to 100%, and the same weeks always give the same numbers", () => {
  const a = finishOdds(recorded, league, baseline, { ...opts, runs: 3000 });
  const b = finishOdds(recorded, league, baseline, { ...opts, runs: 3000 });
  assert.deepEqual(a, b); // seeded: no jitter between page loads
  assert.ok(Math.abs(sum(a.first) - 1) < 1e-9);
  assert.ok(Math.abs(sum(a.last) - 1) < 1e-9);
  assert.equal(a.latest, 10);
  assert.equal(a.left, 8);
  // the owner furthest behind is the most likely to finish last, the leader the least
  const order = [...a.owners].sort((x, y) => a.totals[y] - a.totals[x]);
  const bottom = order.at(-1);
  assert.ok(a.owners.every((o) => a.last[bottom] >= a.last[o]));
  assert.ok(a.last[order[0]] <= a.last[order.at(-2)]);
});

test("the odds: nothing to show once the regular season is over or before any week is recorded", () => {
  assert.equal(finishOdds(recorded, league, baseline, { seasonWeeks: 10 }), null);
  assert.equal(finishOdds([], league, baseline), null);
  assert.equal(finishOdds(files.filter((f) => !f.recorded), league, baseline), null);
  assert.equal(renderOdds(null, league), "");
  assert.equal(oddsLine(null, "Art"), "");
});

test("the odds: with no swings left the current leader and last place are certain", () => {
  const o = finishOdds(recorded, league, baseline, { seasonWeeks: 11, volatility: 0, runs: 50 });
  const order = [...o.owners].sort((x, y) => o.totals[y] - o.totals[x]);
  assert.equal(o.first[order[0]], 1);
  assert.equal(o.last[order.at(-1)], 1);
});

test("the odds wait for 3 recorded weeks and never skip a gap in the recorded weeks", () => {
  const upTo = (n) => recorded.filter((f) => f.week <= n);
  assert.equal(finishOdds(upTo(2), league, baseline, opts), null);
  assert.ok(finishOdds(upTo(3), league, baseline, { ...opts, runs: 100 }));
  // Week 6 listed but not recorded: its money would be missed, so no odds
  const gap = recorded.map((f) => (f.week === 6 ? { ...f, recorded: undefined } : f));
  assert.equal(finishOdds(gap, league, baseline, opts), null);
  // dropping Week 6 altogether is a gap too
  assert.equal(finishOdds(recorded.filter((f) => f.week !== 6), league, baseline, opts), null);
});

test("chances never read 0% or 100%", () => {
  assert.equal(fmtChance(0), "under 0.1%");
  assert.equal(fmtChance(0.0004), "under 0.1%");
  assert.equal(fmtChance(0.004), "0.4%");
  assert.equal(fmtChance(0.31), "31%");
  assert.equal(fmtChance(0.995), "99.5%");
  assert.equal(fmtChance(1), "over 99.9%");
});

test("the main page table and the owner page line", () => {
  const o = finishOdds(recorded, league, baseline, { ...opts, runs: 2000 });
  const html = renderOdds(o, league);
  assert.match(html, /Odds of finishing/);
  assert.match(html, /<th>Owner<\/th><th>First<\/th><th>Last<\/th>/);
  for (const k of o.owners) assert.match(html, new RegExp(`href="#owner/${k}"`));
  // owners in standings order
  const shown = [...html.matchAll(/href="#owner\/([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(shown, [...o.owners].sort((x, y) => o.totals[y] - o.totals[x]));
  // the explanation is a link to a popup, not a footnote
  assert.match(html, /<button type="button" class="linklike" data-odds-info>How these odds work<\/button>/);
  assert.doesNotMatch(html, /simulated|dealt out/);
  const info = oddsInfoHtml(o);
  assert.match(info, /plays out the last \d+ weeks? of the regular season 2,000 times, starting from the standings after Week \d+/);
  assert.match(info, /50% wilder:<\/strong> every simulated week's wins and losses are made 50% bigger, to allow for upsets/);
  assert.doesNotMatch(info, /late-season/);
  assert.equal(oddsInfoHtml(null), "");
  assert.doesNotMatch(html, />0%<|>100%</);
  const page = renderOwner(ownerProfile({ owner: "Galli", weekFiles: recorded, league, baseline, odds: o }));
  assert.match(page, /<p class="owner-odds">Chance of finishing first: <strong>[^<]+<\/strong> · last: <strong>[^<]+<\/strong><\/p>/);
  assert.doesNotMatch(renderOwner(ownerProfile({ owner: "Galli", weekFiles: recorded, league, baseline })), /owner-odds/);
});
