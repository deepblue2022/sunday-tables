// Commentary for the banner: lines written from the live scores of the week on screen, plus the
// weekly hand-written batch (data/banter.json). Pure functions, no DOM: js/app.js shows them.
// Every line is plain text; the page escapes it. Wording stays neutral about the owners
// (no he/she): the jokes are about picks and money only.

import { fmtMoney } from "./render.js";
import { pickOrder, dayPool } from "./scoring.js";

const short = (name) => String(name).split(" ").filter((w) => !["Jr.", "Sr.", "II", "III", "IV"].includes(w)).pop();
const money = (cents) => fmtMoney(Math.abs(cents)).replace("+", "");
const pick = (variants, seed) => variants[Math.abs(seed) % variants.length];
// A stable number from a string, so a situation keeps its wording from one refresh to the next.
const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);

const PLAYED = ["live", "final"];
// a list of lines from data/banter.json, ignoring anything that isn't one
const listOf = (v) => (Array.isArray(v) ? v.filter((l) => typeof l === "string" && l.trim()) : []);
// Lines about what could still happen need a player still to play: being played, or not started yet
// (or not settled). A race between two finished players is over, whatever else is still on.
const TO_PLAY = ["live", "not_started", "unknown"];
const toPlay = (c) => TO_PLAY.includes(c?.state);
const isZero = (c) => (c.state === "final" && c.points === 0) || c.state === "dnp";

// Lines about the week on screen. `result` is scoreWeek's output, `standings` the standings
// model (or null), `extra.onLast` / `extra.onFirst` map an owner to lines used when that owner is last /
// first in the standings (the lunch jokes: last place buys, the winner picks the restaurant).
export function liveBanter({ result, standings = null, league, weekFile, extra = {} }) {
  if (!result) return [];
  const owners = league.owners;
  const name = (key) => owners.find((o) => o.key === key)?.display ?? key;
  const perPoint = league.lightningCentsPerPoint * (owners.length - 1); // a point's worth to a column winner
  const pot = `$${(league.teamBuyInCents * owners.length) / 100}`;
  const NUM = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
  const word = (n) => NUM[n] ?? String(n);
  const others = word(owners.length - 1); // "the other six"
  const everyone = word(owners.length).replace(/^./, (c) => c.toUpperCase()); // "Seven"
  const lines = [];
  const add = (key, variants) => lines.push(pick(variants, hash(key)));
  // Situations that can pile up (zeros late on a Sunday) are capped so the rest still get airtime.
  const capped = {};
  const addCapped = (kind, max, key, variants) => {
    capped[kind] = capped[kind] ?? { max, items: [] };
    capped[kind].items.push({ key, text: pick(variants, hash(key)) });
  };
  const started = result.team.started || result.lightning.columns.some((c) => c.started) || Boolean(result.thanksgiving?.started);
  const order = standings ? [...owners].sort((a, b) => standings.totals[a.key] - standings.totals[b.key]) : null;

  if (!started) {
    if (order) {
      const last = order[0].display;
      const first = order[order.length - 1].display;
      add("pre", [
        `Nothing has kicked off yet, so everyone is undefeated this week. Enjoy it while it lasts, ${last}.`,
        `No scores yet. This is the closest ${last} will be to the lead all week.`,
        `Kickoff is coming. ${first} is on top of the season and pretending not to check the standings.`,
        `All square until kickoff. ${last}, this is your moment. Statistically, it's also your only one.`,
      ]);
    }
    return lines;
  }

  // ---- Lightning columns ----
  const leads = {}; // owner -> columns led
  for (const col of result.lightning.columns) {
    const ranked = owners
      .map((o) => ({ owner: o.key, cell: col.cells[o.key] }))
      .sort((a, b) => b.cell.points - a.cell.points);
    const [first, second] = ranked;
    const margin = first.cell.points - second.cell.points;
    const leader = name(first.owner);
    const player = short(first.cell.name);
    if (col.started && margin > 0) leads[first.owner] = [...(leads[first.owner] ?? []), col.name];

    // a close race still being played: one of the two players is still on the field
    if (col.started && margin <= 2 && first.cell.points > 0 && PLAYED.includes(second.cell.state) && (toPlay(first.cell) || toPlay(second.cell))) {
      add(`close|${col.name}`, [
        `${col.name}: ${short(first.cell.name)} ${first.cell.points}, ${short(second.cell.name)} ${second.cell.points}. Every point is worth ${money(perPoint)} to whoever ends up on top.`,
        `${col.name} is a knife fight: ${name(first.owner)} ${first.cell.points}, ${name(second.owner)} ${second.cell.points}. Somebody do something.`,
        `${name(first.owner)} and ${name(second.owner)} are ${margin === 0 ? "dead level" : `${margin} apart`} in ${col.name}. One catch could swing it.`,
      ]);
    }
    // still alive: trailing, but the owner's player has yet to play
    if (col.provisional && col.started) {
      for (const r of ranked.slice(1)) {
        const gap = first.cell.points - r.cell.points;
        if (r.cell.state === "not_started" && gap > 0 && gap <= 15) {
          add(`alive|${col.name}|${r.owner}`, [
            `${name(r.owner)} trails ${col.name} by ${gap}, but ${short(r.cell.name)} hasn't played yet. Don't count them out.`,
            `${leader}, don't get comfortable in ${col.name}: ${name(r.owner)}'s ${short(r.cell.name)} is still to play, ${gap} back.`,
            `${name(r.owner)} is ${gap} behind in ${col.name} with ${short(r.cell.name)} still in the locker room. Hope is a dangerous thing.`,
          ]);
          break;
        }
      }
    }
    // The column leader gets at most one line: a big game, else a runaway, else a big pot.
    const take = col.money[first.owner];
    if (col.started && margin > 0 && first.cell.points >= 25 && PLAYED.includes(first.cell.state)) {
      add(`big|${col.name}|${first.owner}`, [
        `${player} has dropped ${first.cell.points} for ${leader}. Somebody check on the rest of the ${col.name} column.`,
        `${first.cell.points} from ${player}. ${leader} is pretending this was the plan all along.`,
        `${player}: ${first.cell.points} points${first.cell.state === "live" ? " and counting" : ""}. ${leader} would like to thank the academy.`,
      ]);
    } else if (col.started && margin >= 10 && PLAYED.includes(first.cell.state)) {
      add(`run|${col.name}|${first.owner}`, [
        `${leader}'s ${player} has ${first.cell.points} in ${col.name}. The rest of the ${col.name} column is just paying the bill.`,
        `${col.name} is ${leader}'s${ranked.some((r) => toPlay(r.cell)) ? " to lose" : ""}: ${player} is up ${margin} on the field. That's ${money(margin * league.lightningCentsPerPoint)} from each of you.`,
        `${player} has ${first.cell.points} for ${leader}. Everyone else in ${col.name}, please form an orderly queue.`,
        `${leader} leads ${col.name} by ${margin}. The other ${others} are competing for second place, which pays nothing.`,
      ]);
    } else if (col.started && margin > 0 && take >= 25000) {
      add(`col$|${col.name}|${first.owner}`, [
        `${col.name} is worth ${money(take)} to ${leader} right now. The other ${others} are splitting the bill.`,
        `${leader} is collecting ${money(take)} from ${col.name} alone. Some people have jobs; ${leader} has ${player}.`,
      ]);
    }
    // a tie at the top with real points, once both games are under way or over
    if (col.started && margin === 0 && first.cell.points >= 10 && PLAYED.includes(first.cell.state) && PLAYED.includes(second.cell.state)) {
      add(`tie|${col.name}|${first.owner}|${second.owner}`, [
        `${col.name} is a dead heat: ${name(first.owner)}'s ${short(first.cell.name)} and ${name(second.owner)}'s ${short(second.cell.name)} on ${first.cell.points} each. Everyone else pays twice.`,
        `${name(first.owner)} and ${name(second.owner)} are tied in ${col.name} on ${first.cell.points}. Splitting the winnings, doubling the misery.`,
      ]);
    }
    // everyone level on 0 after games have started
    if (col.started && first.cell.points === 0 && ranked.some((r) => PLAYED.includes(r.cell.state)) && ranked.some((r) => toPlay(r.cell))) {
      addCapped("nil", 1, `nil|${col.name}`, [
        `${col.name}: games are under way and nobody has a point. Riveting stuff.`,
        `${col.name} is still 0 across the board. ${everyone} owners, no ideas.`,
      ]);
    }
  }

  // the owner who chose each round's position (the pick order: round i's chooser is the i-th
  // owner), once that column is over: won it, or finished last in it
  const chosenBy = pickOrder(weekFile, league);
  if (chosenBy) {
    result.lightning.columns.forEach((col, i) => {
      const chooser = chosenBy[i % chosenBy.length];
      if (!col.started || col.provisional) return;
      const cell = col.cells[chooser];
      const lowest = Math.min(...owners.map((o) => col.cells[o.key].points));
      if (col.winners.length === 1 && col.winners[0] === chooser) {
        addCapped("chose", 2, `chosewon|${col.name}|${chooser}`, [
          `${name(chooser)} chose ${col.name} as a round and won it with ${short(cell.name)}'s ${cell.points}. Called it.`,
          `${name(chooser)} picked the position for ${col.name}, picked first, and took the column. The draft is rigged, apparently.`,
        ]);
      } else if (cell.points === lowest && owners.filter((o) => col.cells[o.key].points === lowest).length === 1) {
        addCapped("chose", 2, `choselast|${col.name}|${chooser}`, [
          `${name(chooser)} chose ${col.name} as a round, picked first, and finished last in it. Bold call.`,
          `${name(chooser)} named ${col.name}, had first pick, and still came last in it with ${cell.points}. The draft giveth nothing.`,
        ]);
      }
    });
  }

  // negative points (they count: RULES.md rule 2)
  for (const col of result.lightning.columns) {
    for (const o of owners) {
      const c = col.cells[o.key];
      if (c.points < 0 && PLAYED.includes(c.state)) {
        addCapped("neg", 1, `neg|${col.name}|${o.key}|${c.id}`, [
          `${short(c.name)} is on ${c.points} for ${o.display} in ${col.name}. Negative points count here. ${o.display} found out the hard way.`,
          `${o.display}'s ${short(c.name)}: ${c.points}. Not zero. Less than zero. That takes effort.`,
        ]);
      }
    }
  }

  // one owner leading several columns
  for (const [owner, cols] of Object.entries(leads)) {
    if (cols.length >= 3) {
      add(`sweep|${owner}|${cols.length}`, [
        `${name(owner)} leads ${cols.length} Lightning columns (${cols.join(", ")}). Leave some for the rest of the league.`,
        `${name(owner)} is top of ${cols.join(", ")}. This is starting to look like a hostile takeover.`,
      ]);
    }
  }

  // ---- zeros, in both tables ----
  const zeroCount = {};
  const zeroLine = (o, c, where) => {
    zeroCount[o.key] = (zeroCount[o.key] ?? 0) + 1;
    addCapped("zero", 6, `zero|${where}|${o.key}|${c.id}`, [
      `${o.display}'s ${short(c.name)}: ${c.state === "dnp" ? "DNP" : "0 points"}${where ? ` in ${where}` : ""}. A bold strategy.`,
      `${short(c.name)} gave ${o.display} a clean 0${where ? ` in ${where}` : ""}. Very efficient. Very bad.`,
      `${o.display} started ${short(c.name)}${where ? ` in ${where}` : ""} and got exactly what they paid for: nothing.`,
      `${short(c.name)} put up a 0 for ${o.display}. Somewhere, a fantasy analyst is deleting a tweet.`,
    ]);
  };
  for (const col of result.lightning.columns) for (const o of owners) if (isZero(col.cells[o.key])) zeroLine(o, col.cells[o.key], col.name);
  for (const o of owners) for (const c of result.team.rows[o.key].players) if (isZero(c)) zeroLine(o, c, "the Team table");
  for (const [owner, n] of Object.entries(zeroCount)) {
    if (n >= 2) {
      add(`zeros|${owner}|${n}`, [
        `${name(owner)} has ${n} players on a finished zero this week. That's not bad luck, that's a lifestyle.`,
        `${n} zeros for ${name(owner)} so far. The roster is less a lineup, more a cry for help.`,
      ]);
    }
  }

  // ---- the Team table ----
  // a pick nobody else made, paying off (20 or more)
  // (owners, not slots: the same player twice on one table still counts as that owner's alone)
  const pickedBy = {};
  for (const o of owners) for (const c of result.team.rows[o.key].players) (pickedBy[c.id] ??= new Set()).add(o.key);
  const soloDone = new Set();
  for (const o of owners) {
    for (const c of result.team.rows[o.key].players) {
      if (pickedBy[c.id].size === 1 && c.points >= 20 && PLAYED.includes(c.state) && !soloDone.has(c.id)) {
        soloDone.add(c.id);
        addCapped("solo", 2, `solo|${o.key}|${c.id}`, [
          `Nobody else took ${short(c.name)} for the Team table. ${o.display} did, and ${short(c.name)} has ${c.points}${c.state === "live" ? " and counting" : ""}.`,
          `${o.display} went off the board with ${short(c.name)}: ${c.points} points, on no other Team table.`,
          `${short(c.name)}, ${c.points} points, on exactly one Team table: ${o.display}'s. Nobody else saw it coming.`,
        ]);
      }
    }
  }
  // a player on every Team table but one: the owner without that player feels it (or looks smart)
  const teamHas = {};
  for (const o of owners) for (const c of result.team.rows[o.key].players) (teamHas[c.id] ??= { cell: c, who: new Set() }).who.add(o.key);
  for (const { cell, who } of Object.values(teamHas)) {
    if (who.size !== owners.length - 1) continue;
    const missing = owners.find((o) => !who.has(o.key));
    if (cell.points >= 20 && PLAYED.includes(cell.state)) {
      addCapped("teammiss", 1, `teammiss|${cell.id}|${missing.key}`, [
        `${short(cell.name)} has ${cell.points}${cell.state === "live" ? " and counting" : ""} and is on ${others} Team tables. ${missing.display}'s is the ${word(owners.length) === "seven" ? "seventh" : "other one"}.`,
        `Everyone but ${missing.display} has ${short(cell.name)} on the Team table. ${short(cell.name)}: ${cell.points}. ${missing.display} is doing the math.`,
      ]);
    } else if (cell.state === "final" && cell.points <= 3) {
      addCapped("teammiss", 1, `teamflop|${cell.id}|${missing.key}`, [
        `Everyone but ${missing.display} had ${short(cell.name)} on the Team table, and ${short(cell.name)} gave them ${cell.points}. ${missing.display} would like a word.`,
        `${others.replace(/^./, (c) => c.toUpperCase())} Team tables rode ${short(cell.name)} to ${cell.points}. ${missing.display} passed and is now insufferable.`,
      ]);
    }
  }

  const sig = (key) => result.team.rows[key].players.map((c) => c.id).sort().join(",");
  const twins = owners.filter((o, i) => owners.some((p, j) => j !== i && sig(p.key) === sig(o.key)));
  if (twins.length >= 2) {
    const pair = twins.slice(0, 2).map((o) => o.display);
    add(`twins|${pair.join("|")}`, [
      `${pair[0]} and ${pair[1]} sent in the same Team table. Whatever happens to one happens to both. Touching.`,
      `${pair[0]} and ${pair[1]}: same Team table, same fate. At least they'll split the blame.`,
      `${pair[0]} and ${pair[1]} picked the identical Team table. Copying homework is allowed here, apparently.`,
    ]);
  }
  const totals = owners.map((o) => ({ key: o.key, total: result.team.rows[o.key].total })).sort((a, b) => b.total - a.total);
  if (result.team.started) {
    const [t1, t2] = totals;
    const tl = totals[totals.length - 1];
    if (t1.total > t2.total) {
      add(
        `team|${t1.key}`,
        result.team.provisional
          ? [
              `${name(t1.key)} leads the Team table with ${t1.total}. The ${pot} pot is starting to look nervous.`,
              `${name(t1.key)} is on top of the Team table, ${t1.total - t2.total} ahead of ${name(t2.key)}. Plenty of football left. Probably.`,
              `${name(t1.key)}'s Team table has ${t1.total}. ${name(t2.key)} is ${t1.total - t2.total} back and refreshing furiously.`,
            ]
          : [
              `${name(t1.key)} takes the ${pot} Team pot with ${t1.total}. Drinks are not on ${name(t1.key)}.`,
              `${name(t1.key)} wins the Team table with ${t1.total}, ${t1.total - t2.total} clear of ${name(t2.key)}. Expect to hear about it.`,
            ],
      );
    }
    const teamToPlay = (key) => result.team.rows[key].players.some(toPlay);
    if (result.team.provisional && t1.total - t2.total <= 5 && t1.total > 0 && (teamToPlay(t1.key) || teamToPlay(t2.key))) {
      add(`teamclose|${t1.key}|${t2.key}`, [
        `The Team table is a race: ${name(t1.key)} ${t1.total}, ${name(t2.key)} ${t2.total}. ${pot} says somebody's going to be very annoying tonight.`,
        `${t1.total - t2.total === 0 ? "Dead level" : `Just ${t1.total - t2.total} points`} between ${name(t1.key)} and ${name(t2.key)} for the ${pot} pot. Nails, meet teeth.`,
      ]);
    }
    // the bottom, once that owner's five players are all done
    const done = result.team.rows[tl.key].players.every((c) => ["final", "dnp", "bye"].includes(c.state));
    if (done && tl.total < t1.total) {
      add(`teamlast|${tl.key}`, [
        `${name(tl.key)}'s Team table finished on ${tl.total}. The pot sends its regards.`,
        `${name(tl.key)} is bottom of the Team table with ${tl.total}. ${tl.total < 40 ? "Bold to pick five players and have none of them show up." : "Respectable, and completely useless."}`,
      ]);
    }
  }

  // ---- the holiday pool (Thanksgiving or Christmas week only) ----
  const tg = result.thanksgiving;
  if (tg?.started) {
    const rows = owners.map((o) => ({ key: o.key, ...tg.rows[o.key] })).sort((a, b) => b.total - a.total);
    const [g1, g2] = rows;
    const xmas = tg.holiday === "Christmas";
    const H = tg.holiday ?? "Thanksgiving"; // "Thanksgiving" or "Christmas"
    const P = tg.name ?? "Thanksgiving Day pool";
    const kick = dayPool(weekFile)?.table.columns.indexOf("K") ?? -1;
    const kicker = (key) => (kick >= 0 ? short(tg.rows[key].players[kick].name) : "the kicker");
    // "A and B", "A, B and C"
    const list = (names) => (names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
    if (tg.provisional) {
      if (g1.total > g2.total) {
        const d = g1.total - g2.total;
        add(`tg|${g1.key}`, xmas
          ? [
              `${name(g1.key)} leads the ${P} with ${g1.total}, ${d} ahead of ${name(g2.key)}. The ${pot} is under the tree, still wrapped.`,
              `${P}: ${name(g1.key)} on top with ${g1.total}. ${name(g2.key)} is ${d} back and checking the list twice.`,
              `${name(g1.key)} leads the ${P} with ${g1.total}. Everyone else is just here for the eggnog.`,
            ]
          : [
              `${name(g1.key)} leads the ${P} with ${g1.total}, ${d} ahead of ${name(g2.key)}. The ${pot} turkey is in the oven.`,
              `${P}: ${name(g1.key)} on top with ${g1.total}. ${name(g2.key)} is ${d} back and eyeing the drumstick.`,
              `${name(g1.key)} leads the ${P} with ${g1.total}. Everyone else is just here for the pie.`,
            ]);
        const poolToPlay = (key) => tg.rows[key].players.some((c, i) => i !== kick && toPlay(c));
        if (d <= 5 && (poolToPlay(g1.key) || poolToPlay(g2.key))) {
          add(`tgclose|${g1.key}|${g2.key}`, [
            `${P} race: ${name(g1.key)} ${g1.total}, ${name(g2.key)} ${g2.total}. ${xmas ? "Too close to unwrap." : "Too close to carve."}`,
            `Just ${d} between ${name(g1.key)} and ${name(g2.key)} for the ${H} ${pot}. ${xmas ? "Nobody opens anything yet." : "Nobody leaves the table yet."}`,
          ]);
        }
      } else if (g1.total > 0 && rows.filter((r) => r.total === g1.total).some((r) => tg.rows[r.key].players.some((c, i) => i !== kick && toPlay(c)))) {
        const level = rows.filter((r) => r.total === g1.total).map((r) => name(r.key));
        add(`tglevel|${level.join("|")}`, [
          `${list(level)} are level in the ${P} on ${g1.total}. ${level.length === 2 ? `It may come down to the kickers: ${kicker(rows[0].key)} vs ${kicker(rows[1].key)}` : "It may come down to the kickers"}.`,
          `${list(level)} are tied on ${g1.total} in the ${P}. ${H}: decided by a kicker, as ${xmas ? "the elves" : "the Pilgrims"} intended.`,
        ]);
      }
    } else {
      const winners = tg.winners.map(name);
      const total = tg.rows[tg.winners[0]]?.total;
      add(`tgwin|${winners.join("|")}`,
        winners.length === 1
          ? tg.tiedOnTotal
            ? [`${winners[0]} wins the ${P} on the kicker tiebreak. Never doubt a kicker. Thanks, ${kicker(tg.winners[0])}.`]
            : xmas
              ? [
                  `${winners[0]} takes the ${H} ${pot} with ${total}. Santa came early for ${winners[0]}.`,
                  `${winners[0]} wins the ${P} with ${total}. The other ${others} got socks.`,
                  `${winners[0]} unwraps the ${P} with ${total}. Ho, ho, ho.`,
                ]
              : [
                  `${winners[0]} takes the ${H} ${pot} with ${total}. The leftovers are on ${winners[0]}.`,
                  `${winners[0]} carves up the ${P} with ${total}. Pass the gravy.`,
                  `${winners[0]} wins the ${P} with ${total}. The other ${others} are doing the dishes.`,
                ]
          : [`${list(winners)} split the ${H} ${pot}${tg.tiedOnTotal ? ", the kickers tied too" : ""}. ${xmas ? "Gifts all round." : "Everyone gets a slice."}`],
      );
    }
    // the bottom of the pool, once that owner's five players are done
    const gl = rows[rows.length - 1];
    const glDone = tg.rows[gl.key].players.every((c, i) => i === kick || ["final", "dnp", "bye"].includes(c.state));
    // (not when last place is shared: no singling one owner out)
    if (glDone && gl.total < g1.total && rows.at(-2).total !== gl.total) {
      add(`tglast|${gl.key}`, xmas
        ? [
            `${name(gl.key)} finished the ${P} on ${gl.total}. Coal, with a bow on it.`,
            `${name(gl.key)}'s Christmas lineup: ${gl.total} points. Santa checked the list and moved on.`,
            `${name(gl.key)} is bottom of the ${P} with ${gl.total}. At least there's still pudding.`,
          ]
        : [
            `${name(gl.key)} finished the ${P} on ${gl.total}. More turkey than team.`,
            `${name(gl.key)}'s Thanksgiving lineup: ${gl.total} points. Grandma's lineup would have done better.`,
            `${name(gl.key)} is bottom of the ${P} with ${gl.total}. At least the pie is still coming.`,
          ]);
    }
    // a player in all but one holiday lineup, paying off: the one owner without that player feels it
    const has = {};
    for (const o of owners) {
      tg.rows[o.key].players.forEach((c, i) => {
        if (i !== kick) (has[c.id] ??= { cell: c, owners: new Set() }).owners.add(o.key);
      });
    }
    for (const { cell, owners: who } of Object.values(has)) {
      if (who.size === owners.length - 1 && cell.points >= 15 && PLAYED.includes(cell.state)) {
        const missing = owners.find((o) => !who.has(o.key));
        addCapped("tgmiss", 1, `tgmiss|${cell.id}|${missing.key}`, [
          `${others.replace(/^./, (c) => c.toUpperCase())} of ${word(owners.length)} ${H} lineups have ${short(cell.name)}. ${missing.display} doesn't, and ${short(cell.name)} has ${cell.points}.`,
          `Everyone but ${missing.display} took ${short(cell.name)} for the ${P}. ${short(cell.name)}: ${cell.points}${cell.state === "live" ? " and counting" : ""}.`,
          `${missing.display} faded ${short(cell.name)} in the ${P}. ${short(cell.name)} has ${cell.points}. Bold. Wrong, but bold.`,
        ]);
      }
      // ...or flopping: the one owner who passed looks smart
      if (who.size === owners.length - 1 && cell.state === "final" && cell.points <= 5) {
        const missing = owners.find((o) => !who.has(o.key));
        addCapped("tgmiss", 1, `tgflop|${cell.id}|${missing.key}`, [
          xmas
            ? `Everyone but ${missing.display} took ${short(cell.name)} for Christmas, and ${short(cell.name)} gave them ${cell.points}. ${missing.display} got the real present.`
            : `Everyone but ${missing.display} took ${short(cell.name)} for Thanksgiving, and ${short(cell.name)} gave them ${cell.points}. ${missing.display} would like to say grace.`,
          `${others.replace(/^./, (c) => c.toUpperCase())} owners rode ${short(cell.name)} on ${H}: ${cell.points} points. ${missing.display} passed and is now insufferable.`,
        ]);
      }
    }
  }

  // ---- this week's money ----
  const net = owners.map((o) => ({ key: o.key, cents: result.settlement[o.key].total })).sort((a, b) => a.cents - b.cents);
  const worst = net[0];
  const best = net[net.length - 1];
  if (worst.cents <= -4000) {
    add(
      `pay|${worst.key}`,
      result.final
        ? [
            `${name(worst.key)} hands over ${money(worst.cents)} this week. The league thanks you for your generosity.`,
            `${name(worst.key)} finished down ${money(worst.cents)} this week. It's not a loss, it's an investment in everyone else.`,
          ]
        : [
            `${name(worst.key)} is on pace to hand over ${money(worst.cents)} this week. Venmo is standing by.`,
            `${name(worst.key)}: −${money(worst.cents)} this week and counting. The league thanks you for your generosity.`,
            `${name(worst.key)} is down ${money(worst.cents)} this week. It's not a loss, it's an investment in everyone else.`,
          ],
    );
  }
  if (best.cents >= 8000) {
    add(
      `win|${best.key}`,
      result.final
        ? [
            `${name(best.key)} finished up ${money(best.cents)} this week. Act humble. Nobody believes you.`,
            `${name(best.key)}: +${money(best.cents)} this week. The group chat is about to be unbearable.`,
          ]
        : [
            `${name(best.key)} is up ${money(best.cents)} this week. Act humble. Nobody believes you.`,
            `${name(best.key)} is ${money(best.cents)} up this week and already planning how to spend it.`,
            `${name(best.key)}: +${money(best.cents)} this week. The group chat is about to be unbearable.`,
          ],
    );
  }

  // ---- the live standings ----
  if (order) {
    const last = order[0];
    const first = order[order.length - 1];
    const lastLine = listOf(extra.onLast?.[last.key]);
    add(`last|${last.key}`, [
      `${last.display} is last in the live standings at ${fmtMoney(standings.totals[last.key])}.${lastLine?.length ? ` ${pick(lastLine, hash(last.key + result.team.rows[last.key].total))}` : ""}`,
    ]);
    add(`first|${first.key}`, [
      `${first.display} leads the season at ${fmtMoney(standings.totals[first.key])}. Everyone else: this is your fault.`,
      `${first.display} is top of the live standings at ${fmtMoney(standings.totals[first.key])}. Insufferable, and correct.`,
      `${first.display} sits on top of the season at ${fmtMoney(standings.totals[first.key])}. Please clap.`,
    ]);
    // the season's winner picks the lunch restaurant (data/banter.json "on_first")
    const firstLine = listOf(extra.onFirst?.[first.key]);
    if (firstLine.length) add(`lunch|${first.key}`, firstLine);
    // the gap at the bottom: how far last place is from getting out of it
    const nextUp = order[1];
    const gap = standings.totals[nextUp.key] - standings.totals[last.key];
    if (gap >= 30000) {
      add(`gap|${last.key}|${nextUp.key}`, [
        `${last.display} is ${money(gap)} behind ${nextUp.display} at the bottom. The steakhouse can see the gap from here.`,
        `Getting out of last would take ${last.display} ${money(gap)}. That's a lot of seafood towers.`,
      ]);
    } else if (gap <= 5000) {
      add(`gapclose|${last.key}|${nextUp.key}`, [
        `Only ${money(gap)} between ${last.display} and ${nextUp.display} at the bottom. Lunch is up for grabs.`,
        `${nextUp.display} is ${money(gap)} clear of last place. The Caymus is watching.`,
      ]);
    }
    // places changing hands compared with the settled standings (before this week)
    if (standings.base) {
      for (const o of owners) {
        const was = standings.base[o.key];
        const now = standings.totals[o.key];
        if (was < 0 && now > 0) {
          addCapped("black", 2, `black|${o.key}`, [
            `${o.display} is back in the black for the season, at ${fmtMoney(now)}. If it ends now.`,
            `${o.display} has climbed out of the red: ${fmtMoney(was)} before this week, ${fmtMoney(now)} now.`,
          ]);
        } else if (was > 0 && now < 0) {
          addCapped("black", 2, `red|${o.key}`, [
            `${o.display} has slipped into the red for the season, at ${fmtMoney(now)}. Painful.`,
            `${o.display} started the week at ${fmtMoney(was)} and is now ${fmtMoney(now)} for the season. That escalated.`,
          ]);
        }
      }
      const settled = [...owners].sort((a, b) => standings.base[a.key] - standings.base[b.key]);
      const wasFirst = settled[settled.length - 1];
      const wasLast = settled[0];
      if (wasFirst.key !== first.key) {
        add(`newfirst|${first.key}|${wasFirst.key}`, [
          `${first.display} has passed ${wasFirst.display} for first in the live standings. ${wasFirst.display} is refreshing nervously.`,
          `Change at the top: ${first.display} is first if it ends now, ${wasFirst.display} drops to chasing.`,
        ]);
      }
      if (wasLast.key !== last.key) {
        add(`newlast|${last.key}|${wasLast.key}`, [
          `${wasLast.display} is out of last place in the live standings! ${last.display} has taken over the basement.`,
          `Breaking: ${wasLast.display} has climbed out of last. ${last.display}, the basement is all yours, for now.`,
        ]);
      }
    }
  }
  // the capped situations: a stable but mixed selection (by hash), not just the first columns
  for (const { max, items } of Object.values(capped)) {
    lines.push(...[...items].sort((a, b) => hash(a.key) - hash(b.key)).slice(0, max).map((i) => i.text));
  }
  return [...new Set(lines)];
}

// The commentary file only when its switch is on ("on": true); anything else means no commentary.
export function banterIfOn(banter) {
  return banter?.on === true ? banter : null;
}

// The ticker's commentary: [] unless the commentary is switched on (`banter` is null when it is
// off, missing or broken). Live lines come from the site's week whose games are on the ticker
// (matched by a shared game: the two scoreboards can be separate copies of the same week), taking
// turns with the rest: the season lines worked out from the recorded weeks (`season`, {key, text}
// from js/season-banter.js) and the hand-written lines. While a week is live, its live standings
// speak for the leader and last place, so the season's "s-first" / "s-last" lines stay out.
export function tickerCommentary({ weeks, weekFiles, scoreboard, standings, league, banter, season = [] }) {
  if (!banter) return [];
  const ids = new Set((scoreboard?.games ?? []).map((g) => g.id));
  const week = weeks.find((w) => !w.recorded && w.result && w.scoreboard?.games?.some((g) => ids.has(g.id))) ?? null;
  const weekFile = week ? weekFiles.find((f) => f.season === week.season && f.week === week.week) ?? null : null;
  const live = Boolean(weekFile);
  season = season.filter((l) => !(live && (l.key === "s-first" || l.key === "s-last"))).map((l) => (typeof l === "string" ? l : l.text));
  const written = listOf(banter.lines);
  const both = [];
  for (let i = 0; i < Math.max(season.length, written.length); i++) {
    if (i < season.length) both.push(season[i]);
    if (i < written.length) both.push(written[i]);
  }
  banter = { ...banter, lines: both };
  return banterPool({ week: weekFile ? week : null, result: weekFile ? week.result : null, standings, league, weekFile, banter }).map((l) => l.text);
}

// A reminder for the scorekeeper: hand-written lines that quote running season numbers say so
// with "through_week"; once a later week is recorded they are out of date. Without
// "through_week" the hand-written lines are timeless (jokes and past weeks): no reminder. null
// when they are current (or the commentary is off).
export function banterStale(banter, latestRecorded) {
  if (banter?.on !== true || !Number.isInteger(latestRecorded)) return null;
  const through = banter.through_week;
  if (through === undefined || (Number.isInteger(through) && through >= latestRecorded)) return null;
  return `the ticker commentary (data/banter.json) is written through Week ${through ?? "?"}, but Week ${latestRecorded} is recorded: refresh its lines and "through_week", or switch it off ("on": false)`;
}

// The banner's pool for a week: live lines (while it is unrecorded) taking turns with the
// hand-written batch, so tapping through alternates between the two. Each is {text, live}.
export function banterPool({ week, result, standings, league, weekFile, banter }) {
  const live = week && !week.recorded && result ? liveBanter({ result, standings, league, weekFile, extra: { onLast: banter?.on_last, onFirst: banter?.on_first } }) : [];
  const written = listOf(banter?.lines);
  const out = [];
  for (let i = 0; i < Math.max(live.length, written.length); i++) {
    if (i < live.length) out.push({ text: live[i], live: true });
    if (i < written.length) out.push({ text: written[i], live: false });
  }
  return out;
}
