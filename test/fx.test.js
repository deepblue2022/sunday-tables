// What the page acts out between two refreshes (js/fx.js scoringPlays).
import test from "node:test";
import assert from "node:assert/strict";
import { scoringPlays, playScores, shownPoints } from "../js/fx.js";

const cell = (stats, state = "live", more = {}) => ({ id: "1", name: "A Player", state, ...(stats ? { stats } : {}), ...more });
const kinds = (was, now) => scoringPlays(was, now).map((p) => `${p.kind} ${p.n}`);

test("each kind of score is told apart, touchdowns first", () => {
  const was = cell({ passYds: 100, passTD: 1, rushYds: 12 });
  assert.deepEqual(kinds(was, cell({ passYds: 100, passTD: 2, rushYds: 12 })), ["passTD 1"]);
  assert.deepEqual(kinds(was, cell({ passYds: 100, passTD: 1, rushYds: 20, rushTD: 1 })), ["rushTD 1", "yards 1"]);
  assert.deepEqual(kinds(cell({ recYds: 5 }), cell({ recYds: 48, recTD: 2 })), ["recTD 2", "yards 4"]);
  assert.deepEqual(kinds(was, cell({ passYds: 100, passTD: 1, rushYds: 12, twoPt: 2 })), ["twoPt 2"]);
  assert.deepEqual(kinds(cell({ fgMade: 1, xpMade: 0 }), cell({ fgMade: 2, xpMade: 1 })), ["fg 1", "xp 1"]);
});

test("a first score counts from kickoff, and the play that ends the game counts", () => {
  assert.deepEqual(kinds(cell(null, "not_started"), cell({ rushTD: 1, rushYds: 3 })), ["rushTD 1"]);
  assert.deepEqual(kinds(cell({ recTD: 0 }), cell({ recTD: 1 }, "final")), ["recTD 1"]);
});

test("nothing to act out: no change, a correction down, an unknown earlier score, a settled score, another player", () => {
  const one = cell({ rushTD: 1, rushYds: 30 });
  assert.deepEqual(kinds(one, one), []);
  assert.deepEqual(kinds(one, cell({ rushTD: 0, rushYds: 28 })), []);
  assert.deepEqual(kinds(cell({ rushYds: 31 }), cell({ rushYds: 38 })), [], "yards that add no point");
  assert.deepEqual(kinds(cell(null, "unknown"), one), []);
  assert.deepEqual(kinds(cell({}), cell({ rushTD: 1 }, "live", { override: {} })), []);
  assert.deepEqual(kinds({ ...cell({}), id: "2" }, one), []);
  assert.deepEqual(kinds(undefined, one), []);
  assert.deepEqual(kinds(one, undefined), []);
});

// A player box with just enough of the page behind it to run a play.
function fakeBox(points) {
  const classes = { add() {}, remove() {} };
  const pts = { textContent: String(points), classList: classes };
  const button = { pts, append() {}, querySelector: (q) => (q === ".pts" ? pts : null), closest: () => ({ classList: classes }) };
  return button;
}

test("a second refresh in the middle of a play never leaves the old score up", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  globalThis.document = { createElement: () => ({ setAttribute() {}, remove() {}, classList: { add() {}, remove() {} } }) };
  try {
    const button = fakeBox(42);
    const was = cell({ rushTD: 2 });
    const now = cell({ rushTD: 3 });
    assert.equal(playScores([{ button, was, now, from: "36" }]), 1);
    assert.equal(button.pts.textContent, "36", "the old score holds during the play");
    assert.equal(shownPoints(button), "42", "but the true one is known");
    t.mock.timers.tick(300);

    // the touchdown is moved from a run to a catch: same points, same box, nothing to act out
    const moved = cell({ rushTD: 2, recTD: 1 });
    assert.equal(playScores([{ button, was: now, now: moved, from: shownPoints(button) }]), 0);
    // a play that starts over on the same box takes the first one's place
    assert.equal(playScores([{ button, was, now, from: "36" }]), 1);
    t.mock.timers.tick(20000);
    assert.equal(button.pts.textContent, "42");
    assert.equal(shownPoints(button), "42");
  } finally {
    delete globalThis.document;
  }
});
