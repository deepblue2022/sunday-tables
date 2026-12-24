// The football players that act out the scores (js/fx.js), side on and facing right. Each limb is its own
// group that turns about its joint, at (0,0) in the group, so the stylesheet (index.html, .rb, .qb, .wr
// and .pk) can move them: hip, knee and ankle; shoulder and elbow. Colors come from the stylesheet too (.pl).
const at = (x, y, cls, inner) => `<g transform="translate(${x} ${y})"><g class="${cls}">${inner}</g></g>`;

const foot =
  `<path class="shoe" d="M-5-3L4-3C5 0 13 1 14.5 5.5C15 8 14 9 12 9L-4 9C-7 7-6.5 1-5-3Z"/><path class="sole" d="M-4.5 9L13 9"/>`;
const shin =
  `<path class="sock" d="M-5.5 0C-9 8-7 15-4 24L4 24C4.5 16 6.5 8 5.5 0C4-4-4-4-5.5 0Z"/>` +
  `<path class="band" d="M-7.2 6.5Q0 8.5 6 6.5M-6.8 10.5Q0 12.5 5.7 10.5"/>` + at(0, 24, "ankle", foot);
const thigh =
  `<path class="pants" d="M-10-3C-11 8-8 18-6.5 26C-5 30 5 30 6.5 26C9.5 17 11 8 10-3C7-10-7-10-10-3Z"/>` +
  `<path class="fold" d="M-6 23Q0 20 6 22"/><path class="piping" d="M1-7Q3 8 0.5 27"/>`;
// the shin goes under the thigh, so the pants cover the knee
const leg = (side) => at(50, 68, `hip ${side}`, at(0, 25, "knee", shin) + thigh);

const forearm =
  `<path class="skin" d="M-4.8 0C-6 7-4 12-3.3 17L3.3 17C4.5 11 5.5 6 4.8 0C3-4-3-4-4.8 0Z"/>` +
  `<path class="wrap" d="M-3.8 13.5L3.9 13.5"/><path class="glove" d="M-4 16C-6 20-5 25 0 25.5C5 26 6.5 21 4.5 16.5Z"/>`;
const upperArm =
  `<path class="skin" d="M-6.5 0C-7.5 8-6 14-5 19C-3 23 3 23 5 19C7 13 7.5 6 6.5 0Z"/>` +
  `<path class="shirt" d="M-8-3C-9 3-8.5 8-7.5 11.5Q0 14 7.5 11C8.5 6 8.5 1 8-3Z"/><path class="trim" d="M-7.4 9Q0 11.5 7.5 8.6"/>`;

const football =
  `<path class="ball" d="M-13 0C-8-9 8-9 13 0C8 9-8 9-13 0Z"/>` +
  `<path class="chalk" d="M-7.5-5Q-5.5 0-7.5 5M7.5-5Q5.5 0 7.5 5M-3.5-2.5L3.5-2.5M-2-4.2L-2-0.8M0.2-4.2L0.2-0.8M2.3-4.2L2.3-0.8"/>`;
const ball = `<g transform="translate(90 53) rotate(-38)">${football}</g>`;
const farArm =
  `<path class="shirt" d="M66 36L80 38L78 52L67 52Z"/><path class="skin" d="M67 50C66 58 68 63 74 64L92 63C95 61 95 57 92 56L78 55L78 49Z"/>`;
const farHand = `<path class="glove" d="M90 65C96 66 102 61 102 55C101 52 98 52 97 55L94 58C91 59 88 62 90 65Z"/>`;

// `back`: the receiver is drawn mirrored (facing left), so the number is turned back to read right
const torso = (no, back = "") =>
  `<path class="pants" d="M39 62C38 72 43 78 51 78C60 78 65 73 66 65Z"/>` +
  `<path class="shirt" d="M39 65C37 53 40 41 47 33C54 26 72 25 80 32C84 37 82 44 78 49C73 55 69 61 67 68C58 72 47 71 39 65Z"/>` +
  `<path class="shade" d="M39 65C37 53 40 41 47 33C45 46 47 58 67 67.5C58 72 47 71 39 65Z"/>` +
  `<path class="belt" d="M39.5 65.5C47 71.5 58 72.5 66.5 68"/><text class="no" x="56" y="61" transform="rotate(14 56 61)${back}">${no}</text>`;
const pad =
  `<path class="shirt pad" d="M45 40C44 31 52 25 62 26C71 27 74 34 71 41C64 47 51 47 45 40Z"/><path class="trim" d="M49 41.5C49 34 54 29.5 61 30"/>`;

const head =
  `<path class="skin" d="M66 32L70 22L84 26L80 36Z"/>` +
  `<path class="visor" d="M82 17L98 18C99.5 23 98 29 94 32L84 32Z"/><path class="glint" d="M89 20.5L94 20.5L91 26L87 26Z"/>` +
  `<path class="skin" d="M85 30L94 30C94 34 91 37 87 37Z"/>` +
  `<path class="helmet" d="M63 25C59 9 69 0 81 1C93 2 100 9 99 18L87 19C84 21 84 26 87 30L87 36C78 40 65 36 63 25Z"/>` +
  `<path class="shade" d="M63 25C62 21 62 17 63 14C65 25 73 32 87 33L87 36C78 40 65 36 63 25Z"/>` +
  `<path class="ridge" d="M65.5 11C70 4 84 1 95.5 9.5"/><path class="shine" d="M69 17C70 11 74 8 79 7.5"/><circle class="ear" cx="77" cy="24" r="2.6"/>` +
  `<path class="mask" d="M87 23L103 24C105 28 104 33 101 36L88 35M88 29.5L104 30M97 23.5C99 28 98 33 96 35.5"/>`;

// How upright they stand: everything above the hips turns back about them, and the head turns part of the
// way forward again, to look ahead.
const upper = (inner) => `<g transform="rotate(-17 50 68)">${inner}</g>`;

const svg = (cls, inner) => `<svg class="pl ${cls}" viewBox="-4 -9 108 129"><g class="bob">${inner}</g></svg>`;
const facing = `<g transform="rotate(12 70 32)">${head}</g>`;
const arm = (side, x, y, held = "") => at(x, y, `shoulder ${side}`, at(0, 19, "elbow", held + forearm) + upperArm);

export const RUNNER = svg(
  "rb",
  leg("far") + upper(`<g class="farside">${farArm}</g>${ball}${farHand}${torso(22)}`) + leg("near") + upper(facing + arm("near", 58, 38) + pad),
);

// The others share a body with two free arms; `held` is the ball in the near hand, shown and hidden by
// the stylesheet as the throw leaves it or the catch arrives.
const player = (cls, no, held = "") =>
  svg(cls, leg("far") + upper(arm("far", 68, 39) + torso(no, cls === "wr" ? " translate(112 0) scale(-1 1)" : "")) + leg("near") + upper(facing + arm("near", 58, 38, held) + pad));
const held = (turn) => `<g class="held" transform="translate(1 27) rotate(${turn})">${football}</g>`;
export const QUARTERBACK = player("qb", 12, held(-80));
export const RECEIVER = player("wr", 81, held(70));
export const KICKER = player("pk", 3);
export const FOOTBALL = `<svg class="pl fb" viewBox="-15 -9 30 18"><g>${football}</g></svg>`;
