// The season chart (js/season-chart.js), on the real recorded weeks, frozen at Weeks 1-10.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { seasonSeries, renderSeasonChart, weekTooltip, seasonChartShell, valueAt, spreadLabels, dims, scales } from "../js/season-chart.js";
import { seasonStats } from "../js/season-banter.js";

const read = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"));
const league = read("league.json");
const baseline = read("baseline.json");
const recorded = read("weeks/index.json")
  .map((w) => read(`weeks/${w.season}-${String(w.week).padStart(2, "0")}.json`))
  .filter((f) => f.recorded && f.season === 2026 && f.week <= 10);

test("the series runs from the baseline through each recorded week and ends at the standings", () => {
  const s = seasonSeries(recorded, league, baseline);
  assert.deepEqual(s.weeks, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const totals = seasonStats(recorded, league, baseline).totals;
  for (const o of s.owners) {
    assert.equal(s.values[o][0], 0);
    assert.equal(s.values[o].at(-1), totals[o]);
  }
  // every week's moves add up to zero
  for (let i = 0; i < s.weeks.length; i++) assert.equal(s.owners.reduce((a, o) => a + s.values[o][i], 0), 0);
  assert.equal(seasonSeries(recorded.filter((f) => f.week === 1), league, baseline), null); // one week: no chart
  assert.equal(seasonSeries([], league, baseline), null);
  assert.match(seasonChartShell(null, league), /once two weeks are recorded/);
});

test("drawing part of the way: the lines stop at the playhead and the heading says which week", () => {
  const s = seasonSeries(recorded, league, baseline);
  const full = renderSeasonChart(s, league);
  assert.equal((full.match(/class="sc-line"/g) ?? []).length, 7);
  assert.match(full, /After Week 10/);
  for (const o of league.owners) assert.match(full, new RegExp(`>${o.display}</text>`));
  const part = renderSeasonChart(s, league, { t: 3.5 });
  assert.match(part, /After Week 4/); // 3.5 rounds to the 4th week
  const segs = (d) => d.split(/[ML]/).length - 1;
  const firstPath = (h) => /class="sc-line" d="([^"]+)"/.exec(h)[1];
  assert.equal(segs(firstPath(part)), 5); // Start, Wk 1-3, and halfway to Wk 4
  assert.equal(segs(firstPath(full)), 11);
  assert.equal(valueAt([0, 100, 300], 1.5), 200);
  assert.equal(valueAt([0, 100, 300], 9), 300);
  // a playhead a hair before the start (a frame timestamp earlier than the click) draws the start
  assert.equal(valueAt([0, 100, 300], -0.01), 0);
  assert.doesNotMatch(renderSeasonChart(s, league, { t: -0.01 }), /NaN/);
});

test("highlighting one owner dims the rest and draws that line on top", () => {
  const s = seasonSeries(recorded, league, baseline);
  const h = renderSeasonChart(s, league, { highlight: "Vince" });
  assert.equal((h.match(/sc-owner dim/g) ?? []).length, 6);
  const groups = [...h.matchAll(/<g class="sc-owner[^"]*"[^>]*>[\s\S]*?<\/g>/g)].map((m) => m[0]);
  assert.match(groups.at(-1), />Vince<\/text>/);
  assert.match(groups.at(-1), /class="sc-owner on"/);
  // each owner keeps one color: league order, whatever is highlighted
  assert.match(groups.at(-1), /style="--c:var\(--o3\)"/); // Vince is third in league order
});

test("end labels never overlap and stay inside the chart", () => {
  const ys = spreadLabels([100, 101, 102, 103, 300, 301, 299], 15, 34, 330);
  const sorted = [...ys].sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i] - sorted[i - 1] >= 15 - 1e-9);
  assert.ok(sorted[0] >= 34 && sorted.at(-1) <= 330);
  const squeezed = spreadLabels([320, 321, 322, 323, 324, 325, 326], 15, 34, 330);
  assert.ok(Math.max(...squeezed) <= 330);
});

test("the drawing fits the space it gets: small on a phone, never under 300 wide", () => {
  assert.equal(dims(340).W, 340);
  assert.equal(dims(340).H, 300);
  assert.equal(dims(200).W, 300);
  assert.equal(dims(2000).W, 760);
  const s = seasonSeries(recorded, league, baseline);
  assert.match(renderSeasonChart(s, league, { width: 340 }), /viewBox="0 0 340 300"/);
  // the money axis covers every value and $0
  const sc = scales(s, dims(640));
  const all = s.owners.flatMap((o) => s.values[o]);
  assert.ok(sc.ticks[0] <= Math.min(...all) && sc.ticks.at(-1) >= Math.max(...all) && sc.ticks.includes(0));
});

test("the week tooltip lists everyone, highest first", () => {
  const s = seasonSeries(recorded, league, baseline);
  const tip = weekTooltip(s, league, 10);
  assert.match(tip, /After Week 10/);
  const names = [...tip.matchAll(/<\/span>([^<]+)<span class="sc-val/g)].map((m) => m[1]);
  assert.equal(names.length, 7);
  const byKey = Object.fromEntries(league.owners.map((o) => [o.display, o.key]));
  const vals = names.map((n) => s.values[byKey[n]][10]);
  assert.deepEqual(vals, [...vals].sort((a, b) => b - a));
  assert.match(weekTooltip(s, league, 0), /Start/);
});
