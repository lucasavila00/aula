import { m, defineChapter } from "@beff/lonim";

import { kit } from "example-kit";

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

const slot = (x: number, width: number) => kit.Slot(x, FLOOR, CAP, U, { width });

const faded = (mo: m.Mobject, v: m.Point) => mo.animate.shift(v).setOpacity(0);

export default defineChapter({
  heading: "Insured up to a line",
  metaphor:
    "insurance as capped slots — each depositor, at each bank, in each ownership category, gets one slot with the same gold cap line; money below the line is insured (teal), money above it is uninsured (red).",
  body: (c) => {
    const schematic = kit.note("schematic units");
    const date = kit.dateTag("March 2023");

    kit.paragraph(c, {
      sources: [WIKI, EPISODE_345],
      mechanism: "the $250,000 cap applies per depositor, per bank, per ownership category.",
      labels: ["March 2023", "Bank A", "Bank B", "cat. 1", "cat. 2", "schematic units", "$250,000"],
    });
    c.say("In March twenty twenty-three, standard American");
    c.show("the date tag sets in the corner");
    c.play(m.FadeIn(date), m.FadeIn(schematic), { runTime: 0.8 });
    c.say("deposit insurance from the FDIC covered");
    c.show("an empty Bank A slot appears with its $250,000 cap line");
    const slotA = slot(-2.6, 1.6);
    const aLabel = m.Text("Bank A", { fontSize: 19, color: kit.INK }).nextTo(slotA, m.DOWN, { buff: 0.12 });
    const capLabel = m
      .Text("$250,000", { fontSize: 19, color: kit.EQUITY })
      .nextTo(slotA.capLine(), m.LEFT, { buff: 0.15 });
    c.play(m.Create(slotA), m.FadeIn(aLabel), m.FadeIn(capLabel), { runTime: 0.9 });
    c.say("two hundred and fifty thousand dollars per depositor,");
    c.show("a tall balance bar pours into a Bank A slot: below the cap line teal, above it red");
    const balance = kit.chip(450 * U, kit.LIAB, { width: 1 }).moveTo([-5.6, FLOOR + 225 * U]);
    c.play(m.FadeIn(balance), { runTime: 0.5 });
    const filled = slotA.contents([[450, "new"]]);
    c.play(m.Transform(balance, filled), { runTime: 1.1 });
    c.say("per insured bank, per");
    c.show("a Bank B slot appears beside it with its own cap line at the same height");
    const slotB = slot(0.9, 1.6);
    const bLabel = m.Text("Bank B", { fontSize: 19, color: kit.INK }).nextTo(slotB, m.DOWN, { buff: 0.12 });
    c.play(m.Create(slotB), m.FadeIn(bLabel), { runTime: 0.8 });
    c.say("ownership category.");
    c.show("in one quick motion, Bank A's slot divides into two side-by-side slots, each with its own full cap line");
    const [cat1, cat2] = [slot(-3.07, 0.78), slot(-2.13, 0.78)];
    const topY = FLOOR + CAP * U * 1.9 + 0.25;
    const c1Label = m.Text("cat. 1", { fontSize: 17, color: kit.DIM }).moveTo([-3.07, topY]);
    const c2Label = m.Text("cat. 2", { fontSize: 17, color: kit.DIM }).moveTo([-2.13, topY]);
    c.play(
      m.Transform(slotA, m.VGroup(cat1.mob(), cat2.mob())),
      m.Transform(balance, cat1.contents([[450, "new"]])),
      m.FadeIn(c1Label),
      m.FadeIn(c2Label),
      { runTime: 0.6 },
    );
    c.say("Above that line, money was uninsured.");
    c.show(
      "the category split merges back, and as it completes the red part above Bank A's line deepens once to a solid red",
    );
    const whole = slot(-2.6, 1.6);
    const refill = whole.contents([[450, "new"]]);
    c.play(m.Transform(slotA, whole), m.Transform(balance, refill), m.FadeOut(c1Label), m.FadeOut(c2Label), {
      runTime: 0.7,
    });
    c.play(balance.submobjects[1].animate.setFill(kit.LOSS, { opacity: 1 }), { runTime: 0.5 });

    kit.paragraph(c, {
      sources: [WIKI],
      mechanism: "the uninsured part has the reason to leave first.",
      labels: ["depositors", "schematic units", "$250,000"],
    });
    c.say("Uninsured balances give large depositors a reason to");
    c.show("two more large balances appear in their own slots: each is mostly red above the line");
    const slotC = slot(4.4, 1.6);
    const fills = [slotB.contents([[550, "new"]]), slotC.contents([[600, "new"]])];
    const deps = m.Text("depositors", { fontSize: 19, color: kit.LIAB }).moveTo([0.9, 2.3]);
    c.play(
      m.FadeOut(date),
      m.FadeOut(aLabel),
      m.FadeOut(bLabel),
      m.Create(slotC),
      fills.map((f) => m.FadeIn(f, { shift: m.mul(m.DOWN, 0.3) })),
      m.FadeIn(deps),
      { runTime: 1 },
    );
    c.say("leave first and wait for answers later.");
    c.show("the red parts lift out of the slots and leave right, while the teal parts below the line stay");
    const reds = m.VGroup(balance.submobjects[1], fills[0].submobjects[1], fills[1].submobjects[1]);
    c.play(faded(reds, m.add(m.mul(m.RIGHT, 1.2), m.mul(m.UP, 0.8))), { runTime: 1.4 });
    c.remove(reds);

    kit.paragraph(c, {
      sources: [EPISODE_345_TRANSCRIPT, EPISODE_345],
      mechanism: "The host's bank advertised much higher coverage by spreading one balance across many banks.",
      labels: ["Host's bank", "$5 million", "network", "schematic units", "$250,000"],
    });
    c.say("The host described");
    c.say("a bank he uses raising the coverage it advertised,");
    c.show('one large balance bar stands at the left, tagged "Host\'s bank", over one slot tagged $250,000');
    c.fadeAll({ keep: [schematic] });
    const bar = kit.chip(5, kit.LIAB, { width: 0.9, opacity: 0.6 }).moveTo([-5.9, -0.4]);
    const tag = m.Text("Host's bank", { fontSize: 19, color: kit.LIAB }).nextTo(bar, m.UP, { buff: 0.15 });
    const [gu, gcap] = [0.001, 250];
    const xs = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => -4.3 + 1.1 * i);
    const floors = [-2.4, 0.3];
    const slots = floors.flatMap((f) => xs.map((x) => kit.Slot(x, f, gcap, gu, { width: 0.66, depth: 0.6 })));
    for (const sl of slots) {
      sl.capLine().setOpacity(0);
    }
    const cover = m.Text("$250,000", { fontSize: 20, color: kit.EQUITY, weight: m.BOLD }).nextTo(slots[0], m.RIGHT, {
      buff: 0.25,
    });
    c.play(m.FadeIn(bar), m.FadeIn(tag), m.Create(slots[0]), m.FadeIn(cover), { runTime: 0.9 });
    c.say("from two hundred and fifty thousand to five million dollars per account, by");
    c.show(
      "the balance splits into pieces that fill a grid of twenty small slots, one by one, as the coverage tag climbs from $250,000 to $5 million",
    );
    const pieces = m
      .VGroup(...Array.from({ length: 20 }, () => kit.chip(0.25, kit.LIAB, { width: 0.9, opacity: 0.6 })))
      .arrange(m.UP, { buff: 0 })
      .moveTo(bar);
    const landed = slots.map((sl) =>
      kit.chip(0.22, kit.LIAB, { width: 0.5, opacity: 0.6 }).moveTo([sl.x0(), sl.floor() + 0.12]),
    );
    // The bar itself breaks into the pieces (same footprint) and empties into the slots.
    c.remove(bar);
    c.add(pieces);
    const tagSpot: m.Point = [xs[0] - 0.33, floors[1] + 1.35];
    c.play(
      slots.slice(1).map((sl) => m.Create(sl)),
      m.LaggedStart(...pieces.submobjects.map((p, i) => m.Transform(p, landed[i])), { lagRatio: 0.04 }),
      m.Transform(cover, m.Text("$5 million", { fontSize: 20, color: kit.EQUITY, weight: m.BOLD }).moveTo([4.6, 2.35])),
      tag.animate.moveTo(tagSpot, { alignedEdge: m.LEFT }),
      { runTime: 1.4 },
    );
    c.say("spreading deposits across a network of banks.");
    c.show("thin lines join the twenty slots into one network");
    // One outline around the whole grid: every slot is inside the network.
    const net = m
      .RoundedRectangle({
        width: xs[9] - xs[0] + 1.1,
        height: floors[1] - floors[0] + 0.6 + 0.5,
        cornerRadius: 0.2,
      })
      .setStroke(kit.DIM, { width: 1.5, opacity: 1 })
      .moveTo([(xs[0] + xs[9]) / 2, (floors[0] + floors[1] + 0.6) / 2]);
    const netLabel = m
      .Text("network", { fontSize: 18, color: kit.DIM })
      .nextTo(net, m.UP, { buff: 0.1 })
      .alignTo(net, m.RIGHT);
    c.play(m.Create(net), m.FadeIn(netLabel), { runTime: 1.2 });

    kit.paragraph(c, {
      sources: [EPISODE_345, WIKI],
      mechanism: "the network spreads the money; each bank's limit stays where it was.",
      labels: ["Host's bank", "$5 million", "schematic units", "$250,000"],
    });
    c.say("The FDIC describes these networks more narrowly. They");
    c.say("split one large balance into pieces at many banks,");
    c.show("the twenty pieces settle, one in each slot");
    c.play(m.FadeOut(net), m.FadeOut(netLabel), { runTime: 1 });
    c.say("each under that bank's own limit. The money is spread;");
    c.show("every slot's own cap line shows, each piece sitting just under it, teal");
    c.play(
      slots.map((sl) => sl.capLine().animate.setOpacity(1)),
      pieces.animate.setColor(kit.ASSET),
      { runTime: 1 },
    );
    c.say("no bank's limit rises.");
    c.show("a level line across all twenty cap lines stays flat as the network lines fade");
    const levels = m.VGroup(
      ...floors.map((f) =>
        m.DashedLine([xs[0] - 0.5, f + 0.25], [xs[9] + 0.5, f + 0.25], { numDashes: 109 }).setStroke(kit.EQUITY, {
          width: 2,
          opacity: 1,
        }),
      ),
    );
    c.play(m.Create(levels), { runTime: 1.2 });

    kit.paragraph(c, {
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
    c.say("Silicon Valley Bank showed what the line meant in a run.");
    c.show(
      "SVB's balance sheet builds: an assets block and a thin cash slice; deposit slabs, each red above the cap line, roped to depositor figures at the right",
    );
    const runners = ["_u4", "_u3", "_u2"];
    const sheet = kit.BalanceSheet(
      [kit.row("assets", 44, kit.ASSET), kit.row("cash", 24, kit.CASH)],
      [
        kit.row("deposits", 20, kit.LIAB),
        kit.row("_u1", 8, kit.LOSS),
        kit.row("_u2", 8, kit.LOSS),
        kit.row("_u3", 8, kit.LOSS),
        kit.row("_u4", 8, kit.LOSS),
      ],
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
    const frame = m
      .RoundedRectangle({ width: 5.6, height: 5.4, cornerRadius: 0.15 })
      .setStroke(kit.FAINT, { width: 2, opacity: 1 })
      .moveTo([(left + right) / 2, -0.4]);
    const svb = m
      .Text("SVB", { fontSize: 22, color: kit.INK, weight: m.BOLD })
      .nextTo(frame, m.UP, { buff: 0.08 })
      .alignTo(frame, m.LEFT)
      .shift(m.mul(m.RIGHT, 0.2));
    const capY = sheet.span("deposits")[1];
    const capLine = m.Line([right - w - 0.15, capY], [right + w + 0.15, capY]).setStroke(kit.EQUITY, {
      width: 3,
      opacity: 1,
    });
    const people = ["_u1", "_u2", "_u3", "_u4"].map((key, i): [string, m.Mobject] => {
      const n = i + 1;
      const f = kit
        .figure({ color: kit.LIAB, scale: 0.9 })
        .moveTo([right + w + 1.1 + (n % 2) * 0.9, sheet.point(key, m.ORIGIN)[1]]);
      return [key, f];
    });
    const uninsured = m
      .Text("uninsured", { fontSize: 19, color: kit.LOSS })
      .nextTo(people[0][1], m.RIGHT, { buff: 0.2 });
    c.fadeAll({ keep: [schematic] });
    const ties = people.map(([key, f]): [string, m.Mobject] => {
      const rect = sheet.block(key).submobjects[0];
      return [
        key,
        kit.rope(
          () => rect.getRight(),
          () => m.add(f.getLeft(), m.mul(m.LEFT, 0.05)),
          kit.LIAB,
          1.5,
        ),
      ];
    });
    c.play(m.FadeIn(sheet), m.Create(frame), m.FadeIn(svb), { runTime: 0.8 });
    c.play(
      m.Create(capLine),
      m.FadeIn(uninsured),
      people.map(([, f]) => m.FadeIn(f)),
      ties.map(([, t]) => m.Create(t)),
      { runTime: 0.8 },
    );
    c.say("Its uninsured depositors ran, its cash drained, and");
    c.show(
      "the figures pull the red slabs away; the cash slice drains by the same amounts; the cushion keeps its thickness",
    );
    const carriers = people.flatMap(([key, f], i) => (runners.includes(key) ? [f, ties[i][1]] : []));
    const [gone, anims] = sheet.withdraw(
      runners,
      {
        assets: [kit.row("assets", 44, kit.ASSET), kit.row("cash", 0, kit.CASH)],
        liabilities: [kit.row("deposits", 20, kit.LIAB), kit.row("_u1", 8, kit.LOSS)],
      },
      m.mul(m.RIGHT, 3.2),
      carriers,
    );
    c.play(anims, { runTime: 1.3 });
    c.remove(gone);
    for (const mo of carriers) {
      c.remove(mo);
    }
    c.say("regulators closed it on the tenth of March. A Federal Reserve review later named");
    c.show("a violet regulator box draws a bar across the top of both columns, shutting the bank; a March 10 tag");
    sheet.block("cash").submobjects[2].setOpacity(0); // the emptied slice's name goes with it
    // The regulators' bar is drawn from their box across both columns, just above
    // them: a lid shutting the bank.
    const lidY = sheet.top("l") + 0.3;
    const lid = m
      .Rectangle({ width: right - left + sheet.colW() + 0.4, height: 0.26 })
      .setStroke(kit.VIOLET, { width: 4, opacity: 1 })
      .setFill(kit.VIOLET, { opacity: 0.7 })
      .moveTo([(left + right) / 2, lidY]);
    const regulators = kit.actor("regulators", kit.VIOLET, null, 18).nextTo(lid, m.RIGHT, { buff: 0.15 });
    const closed = kit.dateTag("March 10");
    c.play(m.FadeIn(regulators), m.FadeIn(closed), { runTime: 0.6 });
    c.play(m.GrowFromEdge(lid, m.RIGHT), { runTime: 1.1 });
    c.play(m.FadeOut(regulators), { runTime: 0.5 });
    c.say("interest-rate and liquidity risks, and");
    c.show("an April 2023 tag; a small rate line climbs beside the bank, next to its emptied cash slice");
    const ax0: m.Point = [-6.3, 0.2];
    const axes = m.VGroup(
      m.Line(ax0, m.add(ax0, m.mul(m.RIGHT, 1.4))).setStroke(kit.DIM, { width: 2, opacity: 1 }),
      m.Line(ax0, m.add(ax0, m.mul(m.UP, 1.5))).setStroke(kit.DIM, { width: 2, opacity: 1 }),
    );
    const rates = m.Text("rates", { fontSize: 17, color: kit.LIAB }).nextTo(axes, m.DOWN, { buff: 0.12 });
    const rate = m.ValueTracker(0.2);
    const tracked = rate;
    const rateLine = m.alwaysRedraw(() =>
      m.Line([ax0[0] + 0.05, ax0[1] + 0.2], [ax0[0] + 1.35, ax0[1] + tracked.getValue()]).setStroke(kit.LIAB, {
        width: 4,
        opacity: 1,
      }),
    );
    const review = kit.dateTag("April 2023");
    c.play(m.Transform(closed, review), m.FadeOut(uninsured), m.FadeIn(axes), m.FadeIn(rates), m.FadeIn(rateLine), {
      runTime: 0.6,
    });
    c.play(rate.animate.setValue(1.4), { runTime: 1.2 });
    c.say("failures by management and supervisors.");
    c.show(
      "a violet management box inside the bank and a supervisors box outside it appear; nothing passes from either to the bank",
    );
    const mgmt = kit.actor("management", kit.VIOLET, null, 17).moveTo([left, frame.top() - 1]);
    const sups = kit.actor("supervisors", kit.VIOLET, null, 17).moveTo([4.6, 1.3]);
    c.play(m.FadeIn(mgmt), m.FadeIn(sups), { runTime: 0.8 });

    kit.paragraph(c, {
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
    c.say("On the twelfth of March, the authorities announced that");
    c.show("the management and supervisors boxes and the rate line retire; a March 12 tag replaces April 2023");
    const twelfth = kit.dateTag("March 12");
    c.play(
      m.FadeOut(mgmt),
      m.FadeOut(sups),
      m.FadeOut(axes),
      m.FadeOut(rates),
      m.FadeOut(rateLine),
      m.FadeOut(lid),
      m.Transform(closed, twelfth),
      { runTime: 0.8 },
    );
    c.say("all of its depositors would be protected, above the line as well.");
    c.show(
      "a green barrier rises over the deposit slabs still on the sheet, past the cap line; their red tops turn teal",
    );
    const base = sheet.base();
    const depTop = base + sheet.total("l") * UNIT;
    const barrier = m
      .Rectangle({ width: sheet.colW() + 0.3, height: 0.05 })
      .setStroke(kit.ASSET, { width: 5, opacity: 1 })
      .setFill(kit.ASSET, { opacity: 0.1 })
      .moveTo([right, base]);
    const full = barrier
      .copy()
      .stretchToFitHeight(depTop - base + 0.1, { aboutEdge: m.ORIGIN })
      .moveTo([right, (depTop + base) / 2 + 0.05]);
    const teal = sheet.rows("l").map((r) => (r.color === kit.LOSS ? { ...r, color: kit.ASSET } : r));
    c.play(m.FadeIn(barrier), { runTime: 0.3 });
    const [u1, u1Tie] = [people[0][1], ties[0][1]];
    c.play(m.Transform(barrier, full), sheet.to({ liabilities: teal }), m.FadeOut(u1), u1Tie.animate.setOpacity(0), {
      runTime: 1.6,
    });
    c.remove(u1);
    c.remove(u1Tie);
    c.say("Its shareholders were excluded.");
    c.show(
      "the barrier stops at the top of the deposits; the shareholders' cushion stays outside it, unchanged and unprotected",
    );
    // Above the equity slab, inside the SVB frame: beside it, the frame edge cut the word.
    const owners = m.Text("shareholders", { fontSize: 19, color: kit.EQUITY }).nextTo(sheet.block("equity"), m.UP, {
      buff: 0.15,
    });
    c.play(m.FadeIn(owners), { runTime: 0.8 });

    kit.paragraph(c, {
      sources: [WIKI],
      mechanism: "the rescue covered one bank; other banks still have the same cap line.",
      labels: ["SVB", "other banks", "schematic units", "assets", "deposits", "equity", "shareholders", "$250,000"],
    });
    c.say("That rescue covered one failed bank. It did not create an ordinary right to");
    c.show("SVB slides left; three other bank slots appear with their cap lines at $250,000");
    const svbGroup = m.VGroup(sheet.mob(), frame, svb, barrier, capLine, owners);
    const others = [2.6, 4.1, 5.6].map((x) => kit.Slot(x, -2.8, 250, 0.006, { width: 1 }));
    const held = others.map((o, i) => o.contents([[[180, 200, 160][i], "new"]]));
    const othersLabel = m.Text("other banks", { fontSize: 19, color: kit.INK }).moveTo([4.1, -3.25]);
    const cap3 = m
      .Text("$250,000", { fontSize: 17, color: kit.EQUITY })
      .nextTo(others[0].capLine(), m.LEFT, { buff: 0.12 });
    c.play(svbGroup.animate.shift(m.mul(m.LEFT, 2.5)), m.FadeOut(closed), { runTime: 0.9 });
    c.play(
      others.map((o) => m.Create(o)),
      held.map((h) => m.FadeIn(h)),
      m.FadeIn(othersLabel),
      m.FadeIn(cap3),
      {
        runTime: 1,
      },
    );
    c.say("unlimited insurance anywhere else.");
    c.show("a new deposit lands in one of the other slots; the part above its line stays red, with no barrier");
    const newDeposit = kit.chip(150 * 0.006, kit.LIAB, { width: 0.8 }).moveTo([4.1, 1.6]);
    c.play(m.FadeIn(newDeposit), { runTime: 0.4 });
    c.play(
      m.Transform(
        newDeposit,
        others[1].contents([
          [200, "new"],
          [150, "new"],
        ]),
      ),
      m.FadeOut(held[1]),
      { runTime: 1 },
    );
  },
});
