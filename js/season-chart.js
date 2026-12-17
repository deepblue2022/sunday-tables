// The season chart: every owner's running total after each recorded week, as seven lines that
// draw themselves week by week (js/app.js runs the animation). Pure functions, no DOM.
import { seasonStats } from "./season-banter.js";
import { esc, fmtMoney } from "./render.js";

// One color per owner, in the league's owner order (a color follows its owner, never a place).
// Light and dark steps of the same hues; validated for color blindness on the site's cards.
export const OWNER_COLORS = ["--o1", "--o2", "--o3", "--o4", "--o5", "--o6", "--o7"];

// {owners, weeks: [w0, w1, ...], values: {owner: [cents after each week]}} from the baseline week
// through the latest recorded week, or null with fewer than 2 recorded weeks.
export function seasonSeries(weekFiles, league, baseline) {
  if (!weekFiles.length) return null;
  const s = seasonStats(weekFiles, league, baseline);
  if (!s.totals || s.weeks < 2) return null;
  const owners = s.owners;
  const start = baseline?.through_week ?? 0;
  const weeks = [start, ...s.per[owners[0]].weekly.map((w) => w.week)];
  const values = {};
  for (const o of owners) {
    let run = Math.round((baseline?.totals?.[o] ?? 0) * 100);
    values[o] = [run, ...s.per[o].weekly.map((w) => (run += w.cents))];
  }
  return { owners, weeks, values };
}

// The drawing is sized to the space it gets (`width` in CSS pixels), so its text stays readable.
export function dims(width = 640) {
  const W = Math.max(300, Math.min(760, Math.round(width)));
  const small = W < 500;
  return { W, H: small ? 300 : 360, PAD: { left: small ? 52 : 58, right: small ? 66 : 96, top: 34, bottom: 30 } };
}

// A round step for the money axis: 250, 500, 1000, ... dollars.
function niceStep(rangeCents) {
  const target = rangeCents / 5;
  for (const d of [10000, 25000, 50000, 100000, 250000, 500000]) if (d >= target) return d;
  return 1000000;
}

// The scales for a series: x by index into weeks, y by cents.
export function scales(series, d = dims()) {
  const { W, H, PAD } = d;
  const all = series.owners.flatMap((o) => series.values[o]);
  const step = niceStep(Math.max(...all, 0) - Math.min(...all, 0) || 10000);
  const lo = Math.floor(Math.min(...all, 0) / step) * step;
  const hi = Math.ceil(Math.max(...all, 0) / step) * step;
  const n = series.weeks.length - 1;
  const x = (i) => PAD.left + (i / n) * (W - PAD.left - PAD.right);
  const y = (c) => PAD.top + ((hi - c) / (hi - lo || 1)) * (H - PAD.top - PAD.bottom);
  const ticks = [];
  for (let v = lo; v <= hi; v += step) ticks.push(v);
  return { x, y, ticks, n, W, H, PAD };
}

// The value at a fractional index (t = 2.5 is halfway between the 3rd and 4th points).
export function valueAt(vals, t) {
  if (!(t > 0)) return vals[0];
  const i = Math.floor(t);
  if (i >= vals.length - 1) return vals.at(-1);
  return vals[i] + (vals[i + 1] - vals[i]) * (t - i);
}

// End labels may not overlap: spread them at least `gap` apart, keeping their order.
export function spreadLabels(ys, gap, top, bottom) {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < order.length; k++) order[k].y = Math.max(order[k].y, order[k - 1].y + gap);
  const over = order.at(-1).y - bottom;
  if (over > 0) for (const o of order) o.y -= over;
  for (let k = order.length - 2; k >= 0; k--) order[k].y = Math.min(order[k].y, order[k + 1].y - gap);
  if (order[0].y < top) {
    const shift = top - order[0].y;
    for (const o of order) o.y += shift;
  }
  const out = [];
  for (const o of order) out[o.i] = o.y;
  return out;
}

// The chart as SVG, drawn up to fractional index `t`; `highlight` dims every other owner;
// `hover` (an index) adds a crosshair.
export function renderSeasonChart(series, league, { t = Infinity, highlight = null, hover = null, width = 640 } = {}) {
  if (!series) return "";
  const sc = scales(series, dims(width));
  const { W, H } = sc;
  const upTo = Math.max(0, Math.min(t, sc.n));
  const name = (k) => league.owners.find((o) => o.key === k)?.display ?? k;
  const color = (o) => `var(${OWNER_COLORS[league.owners.findIndex((x) => x.key === o) % OWNER_COLORS.length]})`;
  const grid = sc.ticks
    .map((v) => `<line class="sc-grid${v === 0 ? " zero" : ""}" x1="${sc.PAD.left}" x2="${W - sc.PAD.right}" y1="${sc.y(v).toFixed(1)}" y2="${sc.y(v).toFixed(1)}"/>` +
      `<text class="sc-tick" x="${sc.PAD.left - 8}" y="${(sc.y(v) + 4).toFixed(1)}" text-anchor="end">${esc(fmtMoney(v).replace(".00", ""))}</text>`)
    .join("");
  // week labels along the bottom: a few, never crowded
  const fit = Math.max(2, Math.floor((W - sc.PAD.left - sc.PAD.right) / 46)); // labels about 46px apart
  const every = Math.max(1, Math.ceil(sc.n / fit));
  const xlabels = series.weeks
    .map((w, i) => ((i % every === 0 && sc.n - i >= every) || i === sc.n ? `<text class="sc-tick" x="${sc.x(i).toFixed(1)}" y="${H - 8}" text-anchor="middle">${i === 0 && w === 0 ? "Start" : `Wk ${esc(w)}`}</text>` : ""))
    .join("");
  const ends = series.owners.map((o) => valueAt(series.values[o], upTo));
  const labelY = spreadLabels(ends.map((v) => sc.y(v)), 15, sc.PAD.top, H - sc.PAD.bottom);
  // the highlighted owner draws last, on top
  const order = [...series.owners].sort((a, b) => (a === highlight) - (b === highlight));
  const lines = order
    .map((o) => {
      const vals = series.values[o];
      const pts = [];
      for (let i = 0; i <= Math.floor(upTo); i++) pts.push([sc.x(i), sc.y(vals[i])]);
      if (upTo % 1) pts.push([sc.x(upTo), sc.y(valueAt(vals, upTo))]);
      const d = pts.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)} ${py.toFixed(1)}`).join("");
      const dim = highlight && o !== highlight ? " dim" : "";
      const k = series.owners.indexOf(o);
      const [ex, ey] = pts.at(-1);
      return `<g class="sc-owner${dim}${o === highlight ? " on" : ""}" style="--c:${color(o)}">` +
        `<path class="sc-line" d="${d}"/>` +
        `<circle class="sc-dot" cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="4"/>` +
        `<text class="sc-label" x="${(ex + 8).toFixed(1)}" y="${(labelY[k] + 4).toFixed(1)}">${esc(name(o))}</text></g>`;
    })
    .join("");
  const wk = series.weeks[Math.min(Math.round(upTo), sc.n)];
  const weekTag = `<text class="sc-week" x="${sc.PAD.left}" y="20">${wk === 0 ? "Start of the season" : `After Week ${esc(wk)}`}</text>`;
  const cross = hover === null ? "" : `<line class="sc-cross" x1="${sc.x(hover).toFixed(1)}" x2="${sc.x(hover).toFixed(1)}" y1="${sc.PAD.top}" y2="${H - sc.PAD.bottom}"/>`;
  return `<svg class="season-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Running totals of all seven owners, week by week">${grid}${xlabels}${cross}${lines}${weekTag}</svg>`;
}

// The tooltip for one week: every owner's total then, highest first.
export function weekTooltip(series, league, i) {
  const name = (k) => league.owners.find((o) => o.key === k)?.display ?? k;
  const w = series.weeks[i];
  const rows = [...series.owners]
    .sort((a, b) => series.values[b][i] - series.values[a][i])
    .map((o) => `<li><span class="sc-swatch" style="--c:var(${OWNER_COLORS[league.owners.findIndex((x) => x.key === o) % OWNER_COLORS.length]})"></span>${esc(name(o))}<span class="sc-val ${series.values[o][i] >= 0 ? "pos" : "neg"}">${esc(fmtMoney(series.values[o][i]).replace(".00", ""))}</span></li>`)
    .join("");
  return `<p class="sc-tip-head">${w === 0 ? "Start" : `After Week ${esc(w)}`}</p><ol class="sc-tip">${rows}</ol>`;
}

// The popup's controls and legend; the chart and tooltip fill in around them.
export function seasonChartShell(series, league) {
  if (!series) return `<p>The chart shows once two weeks are recorded.</p>`;
  const legend = series.owners
    .map((o, k) => `<button type="button" class="sc-legend" data-sc-owner="${esc(o)}" aria-pressed="false" style="--c:var(${OWNER_COLORS[k % OWNER_COLORS.length]})"><span class="sc-swatch"></span>${esc(league.owners.find((x) => x.key === o)?.display ?? o)}</button>`)
    .join("");
  return (
    `<div class="sc-controls"><button type="button" id="sc-play" class="sc-play">Play</button>` +
    `<input type="range" id="sc-week" min="0" max="${series.weeks.length - 1}" step="1" value="${series.weeks.length - 1}" aria-label="Week"></div>` +
    `<div id="sc-chart" class="sc-chart"></div>` +
    `<div id="sc-tipbox" class="sc-tipbox" hidden></div>` +
    `<div class="sc-legends" role="group" aria-label="Highlight an owner">${legend}</div>` +
    `<p class="owner-note">Running totals after each recorded week. Tap a name to pick out that owner's line; tap the chart or move the slider for everyone's totals that week.</p>`
  );
}
