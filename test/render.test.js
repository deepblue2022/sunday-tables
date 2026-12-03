import { test } from "node:test";
import assert from "node:assert/strict";
import { fmtMoney, esc } from "../js/render.js";

test("fmtMoney shows signed whole dollars, and cents only when needed", () => {
  assert.equal(fmtMoney(44800), "+$448");
  assert.equal(fmtMoney(-6000), "−$60");
  assert.equal(fmtMoney(0), "$0");
  assert.equal(fmtMoney(2667), "+$26.67");
  assert.equal(fmtMoney(-2666), "−$26.66");
  assert.equal(fmtMoney(-72600), "−$726");
  assert.equal(fmtMoney(5), "+$0.05");
});

test("esc escapes HTML special characters", () => {
  assert.equal(esc(`<b>"D'Andre"</b> & co`), "&lt;b&gt;&quot;D&#39;Andre&quot;&lt;/b&gt; &amp; co");
  assert.equal(esc(undefined), "");
  assert.equal(esc(15), "15");
});

test("fmtMoney separates thousands", () => {
  assert.equal(fmtMoney(-100300), "−$1,003");
  assert.equal(fmtMoney(100050), "+$1,000.50");
  assert.equal(fmtMoney(123456789), "+$1,234,567.89");
  assert.equal(fmtMoney(99900), "+$999");
  assert.equal(fmtMoney(-5), "−$0.05");
});

test("fmtMoney: zero, and whole cents even if given a fraction", () => {
  assert.equal(fmtMoney(0), "$0");
  assert.equal(fmtMoney(1234.5), "+$12.35");
  assert.equal(fmtMoney(Number.NaN), "$0");
  assert.equal(fmtMoney(0.4), "$0");
  assert.equal(fmtMoney(-0.4), "$0");
});
