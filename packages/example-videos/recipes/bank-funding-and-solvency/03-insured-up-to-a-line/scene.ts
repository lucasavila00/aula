import {
  type Mobject,
  type Point,
  BOLD,
  Create,
  DOWN,
  DashedLine,
  FadeIn,
  FadeOut,
  GrowFromEdge,
  LEFT,
  LaggedStart,
  Line,
  ORIGIN,
  RIGHT,
  Rectangle,
  RoundedRectangle,
  Text,
  Transform,
  UP,
  VGroup,
  ValueTracker,
  add,
  alwaysRedraw,
  defineScene,
  mul,
} from "@beff/lonim";

import {
  ASSET,
  BalanceSheet,
  CASH,
  DIM,
  EQUITY,
  FAINT,
  INK,
  LIAB,
  LOSS,
  Slot,
  VIOLET,
  actor,
  chip,
  dateTag,
  figure,
  note,
  rope,
  row,
} from "example-kit";

const WIKI = "wiki/rompiendo/bank-funding-and-solvency.md";
const EPISODE_345 = "library/rompiendo-la-banca/2023-03-19-episodio-345-manana-no-abre/summary-en.md";
const EPISODE_345_TRANSCRIPT = "library/rompiendo-la-banca/2023-03-19-episodio-345-manana-no-abre/transcript.md";
const EPISODE_344 = "library/rompiendo-la-banca/2023-03-12-episodio-344-mirandose-al-espejo/summary-en.md";
const EPISODE_344_TRANSCRIPT = "library/rompiendo-la-banca/2023-03-12-episodio-344-mirandose-al-espejo/transcript.md";

// Deposit insurance as slots with a cap line: money below the line is insured (teal),
// money above it is not (red). Then SVB: its uninsured depositors run, regulators
// close it, and a one-off rescue covers every depositor of that one bank.

const FLOOR = -2.9;
const CAP = 250;
const U = 0.0082;
const UNIT = 0.06;

const slot = (x: number, width: number) => Slot(x, FLOOR, CAP, U, { width });

const faded = (m: Mobject, v: Point) => m.animate.shift(v).setOpacity(0);

export default defineScene(
  {
    heading: "Insured up to a line",
    metaphor:
      "insurance as capped slots — each depositor, at each bank, in each ownership category, gets one slot with the same gold cap line; money below the line is insured (teal), money above it is uninsured (red).",
  },
  (s) => {
    const schematic = note("schematic units");
    const date = dateTag("March 2023");

    s.paragraph({
      sources: [WIKI, EPISODE_345],
      mechanism: "the $250,000 cap applies per depositor, per bank, per ownership category.",
      labels: ["March 2023", "Bank A", "Bank B", "cat. 1", "cat. 2", "schematic units", "$250,000"],
    });
    s.say("In March twenty twenty-three, standard American");
    s.show("the date tag sets in the corner; then an empty Bank A slot appears with its $250,000 cap line");
    s.play(FadeIn(date), FadeIn(schematic), { runTime: 0.8 });
    s.say("deposit insurance from the FDIC covered");
    const slotA = slot(-2.6, 1.6);
    const aLabel = Text("Bank A", { fontSize: 19, color: INK }).nextTo(slotA, DOWN, { buff: 0.12 });
    const capLabel = Text("$250,000", { fontSize: 19, color: EQUITY }).nextTo(slotA.capLine(), LEFT, { buff: 0.15 });
    s.play(Create(slotA), FadeIn(aLabel), FadeIn(capLabel), { runTime: 0.9 });
    s.say("two hundred and fifty thousand dollars per depositor,");
    s.show("a tall balance bar pours into a Bank A slot: below the cap line teal, above it red");
    const balance = chip(450 * U, LIAB, { width: 1 }).moveTo([-5.6, FLOOR + 225 * U]);
    s.play(FadeIn(balance), { runTime: 0.5 });
    const filled = slotA.contents([[450, "new"]]);
    s.play(Transform(balance, filled), { runTime: 1.1 });
    s.say("per insured bank, per");
    s.show("a Bank B slot appears beside it with its own cap line at the same height");
    const slotB = slot(0.9, 1.6);
    const bLabel = Text("Bank B", { fontSize: 19, color: INK }).nextTo(slotB, DOWN, { buff: 0.12 });
    s.play(Create(slotB), FadeIn(bLabel), { runTime: 0.8 });
    s.say("ownership category.");
    s.show("in one quick motion, Bank A's slot divides into two side-by-side slots, each with its own full cap line");
    const [cat1, cat2] = [slot(-3.07, 0.78), slot(-2.13, 0.78)];
    const topY = FLOOR + CAP * U * 1.9 + 0.25;
    const c1Label = Text("cat. 1", { fontSize: 17, color: DIM }).moveTo([-3.07, topY]);
    const c2Label = Text("cat. 2", { fontSize: 17, color: DIM }).moveTo([-2.13, topY]);
    s.play(
      Transform(slotA, VGroup(cat1.mob(), cat2.mob())),
      Transform(balance, cat1.contents([[450, "new"]])),
      FadeIn(c1Label),
      FadeIn(c2Label),
      { runTime: 0.6 },
    );
    s.say("Above that line, money was uninsured.");
    s.show(
      "the category split merges back, and as it completes the red part above Bank A's line deepens once to a solid red",
    );
    const whole = slot(-2.6, 1.6);
    const refill = whole.contents([[450, "new"]]);
    s.play(Transform(slotA, whole), Transform(balance, refill), FadeOut(c1Label), FadeOut(c2Label), {
      runTime: 0.7,
    });
    s.play(balance.submobjects[1].animate.setFill(LOSS, { opacity: 1 }), { runTime: 0.5 });

    s.paragraph({
      sources: [WIKI],
      mechanism: "the uninsured part has the reason to leave first.",
      labels: ["depositors", "schematic units", "$250,000"],
    });
    s.say("Uninsured balances give large depositors a reason to");
    s.show("two more large balances appear in their own slots: each is mostly red above the line");
    const slotC = slot(4.4, 1.6);
    const fills = [slotB.contents([[550, "new"]]), slotC.contents([[600, "new"]])];
    const deps = Text("depositors", { fontSize: 19, color: LIAB }).moveTo([0.9, 2.3]);
    s.play(
      FadeOut(date),
      FadeOut(aLabel),
      FadeOut(bLabel),
      Create(slotC),
      fills.map((f) => FadeIn(f, { shift: mul(DOWN, 0.3) })),
      FadeIn(deps),
      { runTime: 1 },
    );
    s.say("leave first and wait for answers later.");
    s.show("the red parts lift out of the slots and leave right, while the teal parts below the line stay");
    const reds = VGroup(balance.submobjects[1], fills[0].submobjects[1], fills[1].submobjects[1]);
    s.play(faded(reds, add(mul(RIGHT, 1.2), mul(UP, 0.8))), { runTime: 1.4 });
    s.remove(reds);

    s.paragraph({
      sources: [EPISODE_345_TRANSCRIPT, EPISODE_345],
      mechanism: "The host's bank advertised much higher coverage by spreading one balance across many banks.",
      labels: ["Host's bank", "$5 million", "network", "schematic units", "$250,000"],
    });
    s.say("The host described");
    s.say("a bank he uses raising the coverage it advertised,");
    s.show('one large balance bar stands at the left, tagged "Decard\'s bank", over one slot tagged $250,000');
    s.fadeAll({ keep: [schematic] });
    const bar = chip(5, LIAB, { width: 0.9, opacity: 0.6 }).moveTo([-5.9, -0.4]);
    const tag = Text("Host's bank", { fontSize: 19, color: LIAB }).nextTo(bar, UP, { buff: 0.15 });
    const [gu, gcap] = [0.001, 250];
    const xs = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => -4.3 + 1.1 * i);
    const floors = [-2.4, 0.3];
    const slots = floors.flatMap((f) => xs.map((x) => Slot(x, f, gcap, gu, { width: 0.66, depth: 0.6 })));
    for (const sl of slots) {
      sl.capLine().setOpacity(0);
    }
    const cover = Text("$250,000", { fontSize: 20, color: EQUITY, weight: BOLD }).nextTo(slots[0], RIGHT, {
      buff: 0.25,
    });
    s.play(FadeIn(bar), FadeIn(tag), Create(slots[0]), FadeIn(cover), { runTime: 0.9 });
    s.say("from two hundred and fifty thousand to five million dollars per account, by");
    s.show(
      "the balance splits into pieces that fill a grid of twenty small slots, one by one, as the coverage tag climbs from $250,000 to $5 million",
    );
    const pieces = VGroup(...Array.from({ length: 20 }, () => chip(0.25, LIAB, { width: 0.9, opacity: 0.6 })))
      .arrange(UP, { buff: 0 })
      .moveTo(bar);
    const landed = slots.map((sl) =>
      chip(0.22, LIAB, { width: 0.5, opacity: 0.6 }).moveTo([sl.x0(), sl.floor() + 0.12]),
    );
    // The bar itself breaks into the pieces (same footprint) and empties into the slots.
    s.remove(bar);
    s.add(pieces);
    const tagSpot: Point = [xs[0] - 0.33, floors[1] + 1.35];
    s.play(
      slots.slice(1).map((sl) => Create(sl)),
      LaggedStart(...pieces.submobjects.map((p, i) => Transform(p, landed[i])), { lagRatio: 0.04 }),
      Transform(cover, Text("$5 million", { fontSize: 20, color: EQUITY, weight: BOLD }).moveTo([4.6, 2.35])),
      tag.animate.moveTo(tagSpot, { alignedEdge: LEFT }),
      { runTime: 1.4 },
    );
    s.say("spreading deposits across a network of banks.");
    s.show("thin lines join the twenty slots into one network");
    // One outline around the whole grid: every slot is inside the network.
    const net = RoundedRectangle({
      width: xs[9] - xs[0] + 1.1,
      height: floors[1] - floors[0] + 0.6 + 0.5,
      cornerRadius: 0.2,
    })
      .setStroke(DIM, { width: 1.5, opacity: 1 })
      .moveTo([(xs[0] + xs[9]) / 2, (floors[0] + floors[1] + 0.6) / 2]);
    const netLabel = Text("network", { fontSize: 18, color: DIM }).nextTo(net, UP, { buff: 0.1 }).alignTo(net, RIGHT);
    s.play(Create(net), FadeIn(netLabel), { runTime: 1.2 });

    s.paragraph({
      sources: [EPISODE_345, WIKI],
      mechanism: "the network spreads the money; each bank's limit stays where it was.",
      labels: ["Host's bank", "$5 million", "schematic units", "$250,000"],
    });
    s.say("The FDIC describes these networks more narrowly. They");
    s.say("split one large balance into pieces at many banks,");
    s.show("the twenty pieces settle, one in each slot");
    s.play(FadeOut(net), FadeOut(netLabel), { runTime: 1 });
    s.say("each under that bank's own limit. The money is spread;");
    s.show("every slot's own cap line shows, each piece sitting just under it, teal");
    s.play(
      slots.map((sl) => sl.capLine().animate.setOpacity(1)),
      pieces.animate.setColor(ASSET),
      { runTime: 1 },
    );
    s.say("no bank's limit rises.");
    s.show("a level line across all twenty cap lines stays flat as the network lines fade");
    const levels = VGroup(
      ...floors.map((f) =>
        DashedLine([xs[0] - 0.5, f + 0.25], [xs[9] + 0.5, f + 0.25], { numDashes: 109 }).setStroke(EQUITY, {
          width: 2,
          opacity: 1,
        }),
      ),
    );
    s.play(Create(levels), { runTime: 1.2 });

    s.paragraph({
      sources: [EPISODE_345, EPISODE_344, EPISODE_344_TRANSCRIPT, WIKI],
      mechanism:
        "SVB's run in order: uninsured depositors run, cash drains, regulators close it; the Fed review later names the risks and the failures of management and supervisors.",
      labels: [
        "SVB",
        "assets",
        "cash",
        "deposits",
        "equity",
        "uninsured",
        "March 10",
        "April 2023",
        "management",
        "supervisors",
        "schematic units",
        "regulators",
        "rates",
      ],
    });
    s.say("Silicon Valley Bank showed what the line meant in a run.");
    s.show(
      "SVB's balance sheet builds: an assets block and a thin cash slice; deposit slabs, each red above the cap line, roped to depositor figures at the right",
    );
    const runners = ["_u4", "_u3", "_u2"];
    const sheet = BalanceSheet(
      [row("assets", 44, ASSET), row("cash", 24, CASH)],
      [row("deposits", 20, LIAB), row("_u1", 8, LOSS), row("_u2", 8, LOSS), row("_u3", 8, LOSS), row("_u4", 8, LOSS)],
      {
        unit: UNIT,
        center: [-1, -0.6],
        width: 2.2,
        gap: 0.4,
        headers: false,
        labelSize: 22,
      },
    );
    const [left, right] = [sheet.x("a"), sheet.x("l")];
    const w = sheet.colW() / 2;
    const frame = RoundedRectangle({ width: 5.6, height: 5.4, cornerRadius: 0.15 })
      .setStroke(FAINT, { width: 2, opacity: 1 })
      .moveTo([(left + right) / 2, -0.4]);
    const svb = Text("SVB", { fontSize: 22, color: INK, weight: BOLD })
      .nextTo(frame, UP, { buff: 0.08 })
      .alignTo(frame, LEFT)
      .shift(mul(RIGHT, 0.2));
    const capY = sheet.span("deposits")[1];
    const capLine = Line([right - w - 0.15, capY], [right + w + 0.15, capY]).setStroke(EQUITY, {
      width: 3,
      opacity: 1,
    });
    const people = ["_u1", "_u2", "_u3", "_u4"].map((key, i): [string, Mobject] => {
      const n = i + 1;
      const f = figure({ color: LIAB, scale: 0.9 }).moveTo([
        right + w + 1.1 + (n % 2) * 0.9,
        sheet.point(key, ORIGIN)[1],
      ]);
      return [key, f];
    });
    const uninsured = Text("uninsured", { fontSize: 19, color: LOSS }).nextTo(people[0][1], RIGHT, { buff: 0.2 });
    s.fadeAll({ keep: [schematic] });
    const ties = people.map(([key, f]): [string, Mobject] => {
      const rect = sheet.block(key).submobjects[0];
      return [
        key,
        rope(
          () => rect.getRight(),
          () => add(f.getLeft(), mul(LEFT, 0.05)),
          LIAB,
          1.5,
        ),
      ];
    });
    s.play(FadeIn(sheet), Create(frame), FadeIn(svb), { runTime: 0.8 });
    s.play(
      Create(capLine),
      FadeIn(uninsured),
      people.map(([, f]) => FadeIn(f)),
      ties.map(([, t]) => Create(t)),
      { runTime: 0.8 },
    );
    s.say("Its uninsured depositors ran, its cash drained, and");
    s.show(
      "the figures pull the red slabs away; the cash slice drains by the same amounts; the cushion keeps its thickness",
    );
    const carriers = people.flatMap(([key, f], i) => (runners.includes(key) ? [f, ties[i][1]] : []));
    const [gone, anims] = sheet.withdraw(
      runners,
      {
        assets: [row("assets", 44, ASSET), row("cash", 0, CASH)],
        liabilities: [row("deposits", 20, LIAB), row("_u1", 8, LOSS)],
      },
      mul(RIGHT, 3.2),
      carriers,
    );
    s.play(anims, { runTime: 1.3 });
    s.remove(gone);
    for (const m of carriers) {
      s.remove(m);
    }
    s.say("regulators closed it on the tenth of March. A Federal Reserve review later named");
    s.show("a violet regulator box draws a bar across the top of both columns, shutting the bank; a March 10 tag");
    sheet.block("cash").submobjects[2].setOpacity(0); // the emptied slice's name goes with it
    // The regulators' bar is drawn from their box across both columns, just above
    // them: a lid shutting the bank.
    const lidY = sheet.top("l") + 0.3;
    const lid = Rectangle({ width: right - left + sheet.colW() + 0.4, height: 0.26 })
      .setStroke(VIOLET, { width: 4, opacity: 1 })
      .setFill(VIOLET, { opacity: 0.7 })
      .moveTo([(left + right) / 2, lidY]);
    const regulators = actor("regulators", VIOLET, null, 18).nextTo(lid, RIGHT, { buff: 0.15 });
    const closed = dateTag("March 10");
    s.play(FadeIn(regulators), FadeIn(closed), { runTime: 0.6 });
    s.play(GrowFromEdge(lid, RIGHT), { runTime: 1.1 });
    s.play(FadeOut(regulators), { runTime: 0.5 });
    s.say("interest-rate and liquidity risks, and");
    s.show("an April 2023 tag; a small rate line climbs beside the bank, next to its emptied cash slice");
    const ax0: Point = [-6.3, 0.2];
    const axes = VGroup(
      Line(ax0, add(ax0, mul(RIGHT, 1.4))).setStroke(DIM, { width: 2, opacity: 1 }),
      Line(ax0, add(ax0, mul(UP, 1.5))).setStroke(DIM, { width: 2, opacity: 1 }),
    );
    const rates = Text("rates", { fontSize: 17, color: LIAB }).nextTo(axes, DOWN, { buff: 0.12 });
    const rate = ValueTracker(0.2);
    const tracked = rate;
    const rateLine = alwaysRedraw(() =>
      Line([ax0[0] + 0.05, ax0[1] + 0.2], [ax0[0] + 1.35, ax0[1] + tracked.getValue()]).setStroke(LIAB, {
        width: 4,
        opacity: 1,
      }),
    );
    const review = dateTag("April 2023");
    s.play(Transform(closed, review), FadeOut(uninsured), FadeIn(axes), FadeIn(rates), FadeIn(rateLine), {
      runTime: 0.6,
    });
    s.play(rate.animate.setValue(1.4), { runTime: 1.2 });
    s.say("failures by management and supervisors.");
    s.show(
      "a violet management box inside the bank and a supervisors box outside it appear; nothing passes from either to the bank",
    );
    const mgmt = actor("management", VIOLET, null, 17).moveTo([left, frame.top() - 1]);
    const sups = actor("supervisors", VIOLET, null, 17).moveTo([4.6, 1.3]);
    s.play(FadeIn(mgmt), FadeIn(sups), { runTime: 0.8 });

    s.paragraph({
      sources: [EPISODE_344, WIKI],
      mechanism: "on March 12 the authorities covered every depositor, above the line too, but not shareholders.",
      labels: [
        "SVB",
        "assets",
        "shareholders",
        "March 12",
        "$250,000",
        "schematic units",
        "deposits",
        "equity",
        "March 10",
      ],
    });
    s.say("On the twelfth of March, the authorities announced that");
    s.show("the management and supervisors boxes and the rate line retire; a March 12 tag replaces April 2023");
    const twelfth = dateTag("March 12");
    s.play(
      FadeOut(mgmt),
      FadeOut(sups),
      FadeOut(axes),
      FadeOut(rates),
      FadeOut(rateLine),
      FadeOut(lid),
      Transform(closed, twelfth),
      { runTime: 0.8 },
    );
    s.say("all of its depositors would be protected, above the line as well.");
    s.show(
      "a green barrier rises over the deposit slabs still on the sheet, past the cap line; their red tops turn teal",
    );
    const base = sheet.base();
    const depTop = base + sheet.total("l") * UNIT;
    const barrier = Rectangle({ width: sheet.colW() + 0.3, height: 0.05 })
      .setStroke(ASSET, { width: 5, opacity: 1 })
      .setFill(ASSET, { opacity: 0.1 })
      .moveTo([right, base]);
    const full = barrier
      .copy()
      .stretchToFitHeight(depTop - base + 0.1, { aboutEdge: ORIGIN })
      .moveTo([right, (depTop + base) / 2 + 0.05]);
    const teal = sheet.rows("l").map((r) => (r.color === LOSS ? { ...r, color: ASSET } : r));
    s.play(FadeIn(barrier), { runTime: 0.3 });
    const [u1, u1Tie] = [people[0][1], ties[0][1]];
    s.play(Transform(barrier, full), sheet.to({ liabilities: teal }), FadeOut(u1), u1Tie.animate.setOpacity(0), {
      runTime: 1.6,
    });
    s.remove(u1);
    s.remove(u1Tie);
    s.say("Its shareholders were excluded.");
    s.show(
      "the barrier stops at the top of the deposits; the shareholders' cushion stays outside it, unchanged and unprotected",
    );
    // Above the equity slab, inside the SVB frame: beside it, the frame edge cut the word.
    const owners = Text("shareholders", { fontSize: 19, color: EQUITY }).nextTo(sheet.block("equity"), UP, {
      buff: 0.15,
    });
    s.play(FadeIn(owners), { runTime: 0.8 });

    s.paragraph({
      sources: [WIKI],
      mechanism: "the rescue covered one bank; other banks still have the same cap line.",
      labels: ["SVB", "other banks", "schematic units", "assets", "deposits", "equity", "shareholders", "$250,000"],
    });
    s.say("That rescue covered one failed bank. It did not create an ordinary right to");
    s.show("SVB slides left; three other bank slots appear with their cap lines at $250,000");
    const svbGroup = VGroup(sheet.mob(), frame, svb, barrier, capLine, owners);
    const others = [2.6, 4.1, 5.6].map((x) => Slot(x, -2.8, 250, 0.006, { width: 1 }));
    const held = others.map((o, i) => o.contents([[[180, 200, 160][i], "new"]]));
    const othersLabel = Text("other banks", { fontSize: 19, color: INK }).moveTo([4.1, -3.25]);
    const cap3 = Text("$250,000", { fontSize: 17, color: EQUITY }).nextTo(others[0].capLine(), LEFT, { buff: 0.12 });
    s.play(svbGroup.animate.shift(mul(LEFT, 2.5)), FadeOut(closed), { runTime: 0.9 });
    s.play(
      others.map((o) => Create(o)),
      held.map((h) => FadeIn(h)),
      FadeIn(othersLabel),
      FadeIn(cap3),
      {
        runTime: 1,
      },
    );
    s.say("unlimited insurance anywhere else.");
    s.show("a new deposit lands in one of the other slots; the part above its line stays red, with no barrier");
    const newDeposit = chip(150 * 0.006, LIAB, { width: 0.8 }).moveTo([4.1, 1.6]);
    s.play(FadeIn(newDeposit), { runTime: 0.4 });
    s.play(
      Transform(
        newDeposit,
        others[1].contents([
          [200, "new"],
          [150, "new"],
        ]),
      ),
      FadeOut(held[1]),
      { runTime: 1 },
    );
  },
);
