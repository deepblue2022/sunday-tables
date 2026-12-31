// A recorded week can't be overwritten by `resolve`, and a player drafted twice is reported.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertReplaceable } from "../cli/lib.mjs";
import { duplicatePicks } from "../js/draft.js";

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const json = (p) => JSON.parse(readFileSync(at(p), "utf8"));
const league = json("data/league.json");
const week = () => json("data/weeks/2026-16.json");

test("assertReplaceable: a new file or the same open week is fine; a recorded, broken or different week is not", () => {
  const draft = { season: 2026, week: 16 };
  assert.equal(assertReplaceable(null, "f", draft), null);
  const open = { season: 2026, week: 16, ai_draft: { x: 1 } };
  assert.deepEqual(assertReplaceable(JSON.stringify(open), "f", draft), open);
  assert.throws(() => assertReplaceable(JSON.stringify({ ...open, recorded: { players: {} } }), "f", draft), /week 16, which is already recorded \(locked\)/);
  assert.throws(() => assertReplaceable("{oops", "f", draft), /not valid JSON/);
  assert.throws(() => assertReplaceable(JSON.stringify({ ...open, week: 15 }), "f", draft), /already holds 2026 week 15, but the draft is 2026 week 16/);
  assert.throws(() => assertReplaceable("null", "f", draft), /Not saved/);
});

test("resolve --out leaves a recorded week's file untouched, byte for byte", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "locked-"));
  try {
    const out = path.join(dir, "2026-16.json");
    copyFileSync(at("data/weeks/2026-16.json"), out);
    const draft = path.join(dir, "draft.json");
    writeFileSync(draft, JSON.stringify({ season: 2026, week: 16 }));
    const r = spawnSync(process.execPath, [at("cli/score.mjs"), "resolve", draft, "--out", out], { encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /already recorded \(locked\)/);
    assert.equal(readFileSync(out, "utf8"), readFileSync(at("data/weeks/2026-16.json"), "utf8"));
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("duplicatePicks: the same Lightning player for two owners, across rounds, or twice for one owner", () => {
  const w = week();
  assert.deepEqual(duplicatePicks(w, league), []);
  const r = w.lightning_table.rosters;
  r.Art[1] = r.Kevin[0]; // another owner, another round
  r.JD[2] = r.JD[1]; // the same owner twice
  const got = duplicatePicks(w, league);
  assert.equal(got.length, 2);
  assert.match(got[0], /^Caleb Williams is in the Lightning table 2 times: Kevin \(QB2\), Art \(QB3\)/);
  assert.match(got[1], /^C\.J\. Stroud is in the Lightning table 2 times: JD \(QB3\), JD \(QB4\)/);
});

test("duplicatePicks: one owner's Team table; two owners sharing a Team-table player is fine", () => {
  const w = week();
  w.team_table.rosters.Mxue[2] = w.team_table.rosters.Mxue[1];
  assert.deepEqual(duplicatePicks(w, league), ["Kenneth Walker III is on Mxue's Team table twice"]);
});

test("no recorded week has a duplicate pick", () => {
  for (const f of readdirSync(at("data/weeks")).filter((f) => f !== "index.json")) {
    assert.deepEqual(duplicatePicks(json(`data/weeks/${f}`), league), [], f);
  }
});
