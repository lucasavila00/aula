import {
  type Mobject,
  type Point,
  Create,
  DOWN,
  FadeIn,
  FadeOut,
  LEFT,
  Line,
  ORIGIN,
  RIGHT,
  Rectangle,
  Text,
  Transform,
  UP,
  VGroup,
  add,
  defineScene,
  mul,
} from "@beff/lonim";

import {
  ASSET,
  BalanceSheet,
  CASH,
  EQUITY,
  INK,
  LIAB,
  LOSS,
  Stream,
  chip,
  figure,
  flowPipe,
  note,
  padlock,
  pipe,
  row,
  ruler,
  travel,
} from "example-kit";

const WIKI = "wiki/rompiendo/bank-funding-and-solvency.md";
const EPISODE_346 =
  "library/rompiendo-la-banca/2023-03-26-episodio-346-es-el-primer-mundo-no-me-van-a-cagar/summary-en.md";

// Every balance sheet obeys the accounting rule: cash out removes an equal liability,
// cash in adds one, and equity (derived by `BalanceSheet`) moves only with losses.

const UNIT = 0.062;

const slideOff = (m: Mobject) => m.animate.shift(mul(LEFT, 2.8)).setOpacity(0);

const show = (m: Mobject) => m.animate.setOpacity(1);

export default defineScene(
  {
    heading: "A bank in two columns",
    metaphor:
      "the bank as a balance sheet — loans with a cash slice on top at the left, deposits and the gold equity cushion at the right — with a funding pipe into the deposits and payments leaving from the cash slice.",
  },
  (s) => {
    const ASSETS0 = [row("loans", 55, ASSET), row("cash", 12, CASH)];
    const LIAB0 = [row("deposits", 52, LIAB)];
    const DEPOSITED = [row("loans", 55, ASSET), row("cash", 27, CASH)];
    const DEPOSITS = [row("deposits", 67, LIAB)];
    const HOLED = [row("loans", 30, ASSET), row("cash", 27, CASH)];

    const sheet = BalanceSheet([], [], {
      unit: UNIT,
      center: [-1.6, -0.75],
      width: 2.5,
      gap: 0.45,
      headers: false,
      equityStyle: "hidden",
      shortfallName: "hole",
      labelSize: 22,
    });
    const [left, right] = [sheet.x("a"), sheet.x("l")];
    const [colW, base] = [sheet.colW(), sheet.base()];
    const w = colW / 2;
    const schematic = note("schematic units");

    s.paragraph({
      sources: [WIKI],
      mechanism: "what a bank owns stands on the left, what it owes on the right.",
      labels: ["loans", "cash", "deposits", "customers", "schematic units"],
    });
    s.say("Picture a bank as two columns. On the left, what it owns:");
    s.show("an empty floor line appears with two column outlines on it");
    // Opening hook: the whole balance sheet, the video's central object, rises at once;
    // its parts are then named as the narrator names them.
    const rise = sheet.to({
      assets: ASSETS0,
      liabilities: LIAB0,
      equityStyle: "outline",
      quiet: ["loans", "cash", "deposits", "equity"],
    });
    const floor = sheet.floor();
    floor.setStroke({ opacity: 0 });
    s.add(sheet);
    s.play(floor.animate.setStroke({ opacity: 1 }), rise, FadeIn(schematic), { runTime: 1.2 });
    s.say("mostly loans, with a slice of cash on top. On the right, what it owes:");
    s.show("the left column fills: a tall loans block, then a thin cash slice settles on top");
    s.play(show(sheet.block("loans").submobjects[2]), show(sheet.block("cash").submobjects[2]), { runTime: 0.8 });
    s.say("deposits, money it must repay to its customers.");
    s.show(
      "the right column fills with a deposits block, shorter than the left; thin lines run from it to three customer figures",
    );
    const customers = VGroup(...[0, 1, 2].map(() => figure({ color: LIAB, scale: 1.1 })))
      .arrange(DOWN, { buff: 0.45 })
      .moveTo([right + 3.4, base + 1.6]);
    const custLabel = Text("customers", { fontSize: 19, color: LIAB }).nextTo(customers, RIGHT, { buff: 0.25 });
    s.play(show(sheet.block("deposits").submobjects[2]), { runTime: 0.8 });
    const ties = VGroup(
      ...customers.submobjects.map((c) =>
        Line([right + w, base + 1.6], add(c.getLeft(), mul(LEFT, 0.08))).setStroke(LIAB, { width: 1.5, opacity: 1 }),
      ),
    );
    s.play(FadeIn(customers), Create(ties), FadeIn(custLabel), { runTime: 0.7 });

    s.paragraph({
      sources: [WIKI, EPISODE_346],
      mechanism: "equity is the difference between the columns, a cushion for losses.",
      labels: ["loans", "cash", "deposits", "equity", "schematic units", "customers"],
    });
    s.say("The gap at the top of the right-hand column is equity. It is simply");
    s.show("a dashed outline traces the empty space between the top of deposits and the height of the left column");
    const gap = ruler(sheet.span("equity")[0], sheet.top("a"), right + w + 0.35, INK, 0.14);
    s.play(Create(gap), { runTime: 1 });
    s.say("what the bank owns minus what it owes: the cushion that absorbs losses.");
    s.show("the outlined gap fills gold as the equity cushion, exactly closing the difference");
    s.play(sheet.to({ equityStyle: "solid" }), FadeOut(gap), { runTime: 1 });
    const old = sheet.cushionRuler(0.35, EQUITY);

    s.paragraph({
      sources: [WIKI],
      mechanism: "a deposit adds the same amount to cash and to what is owed, so equity does not move.",
      labels: ["loans", "cash", "deposits", "equity", "+15", "schematic units", "customers"],
    });
    s.say("When a customer deposits fifteen,");
    s.show("a +15 chunk leaves a customer figure and travels to the bank");
    const first = customers.submobjects[0];
    const plus = chip(15 * UNIT, CASH, { width: 0.9, label: "+15", size: 20 }).moveTo(first.getCenter());
    const aboveCash: Point = [left, sheet.top("a") + 0.6];
    s.play(travel(plus, [first.getCenter(), [right, sheet.top("l") + 0.9], aboveCash]), { runTime: 1.2 });
    s.say("cash grows by fifteen,");
    s.show("the chunk lands on the cash slice, which grows by 15");
    // The chip splits: half lands on cash, its twin joins the deposits, in one move.
    const twin = plus.submobjects[0].copy();
    s.add(twin);
    const cashLanding: Point = [left, sheet.top("a") + (15 * UNIT) / 2];
    const depositLanding: Point = [right, sheet.span("deposits")[1] + (15 * UNIT) / 2];
    s.play(
      plus.animate.moveTo(cashLanding).setOpacity(0),
      twin.animate.moveTo(depositLanding).setFill(LIAB, { opacity: 0 }).setStroke(LIAB, { width: 2, opacity: 0 }),
      sheet.to({ assets: DEPOSITED, liabilities: DEPOSITS }),
      { runTime: 1.6 },
    );
    s.remove(plus);
    s.remove(twin);
    s.say("and so does what the bank owes. Both columns rise together.");
    s.show("a matching +15 slab joins the deposits block, lifting the cushion without resizing it");
    s.say("The cushion stays exactly the same.");
    s.show("a ruler cut to the cushion's old height slides up beside it and matches it exactly");
    const nw = sheet.cushionRuler(0.35, EQUITY);
    s.play(FadeIn(old), { runTime: 0.4 });
    s.play(Transform(old, nw), { runTime: 1 });

    s.paragraph({
      sources: [WIKI],
      mechanism: "funding pressure acts on the inflow: less comes in, and keeping it costs more, paid out of cash.",
      labels: ["loans", "cash", "deposits", "equity", "funding", "interest", "schematic units"],
    });
    s.say("That leaves");
    s.say("three different kinds of trouble.");
    s.show("the cushion's ruler fades; a funding pipe from the right connects to the deposits block and dots flow in");
    const [d0, d1] = sheet.span("deposits");
    const depY = (d0 + d1) / 2;
    const fund = pipe([5.9, depY], [right + w, depY], LIAB, 16, 0.3);
    const fundLabel = Text("funding", { fontSize: 19, color: LIAB })
      .nextTo(fund, DOWN, { buff: 0.15 })
      .alignTo(fund, RIGHT);
    const inflow = Stream([fund.getStart(), fund.getEnd()], LIAB, { dots: 7, period: 1.4 });
    s.play(FadeOut(old), FadeOut(customers), FadeOut(ties), FadeOut(custLabel), FadeIn(fund), FadeIn(fundLabel), {
      runTime: 0.7,
    });
    s.add(inflow);
    s.say("The first is funding pressure: the money flowing in becomes");
    s.show("the pipe narrows and the incoming dots thin out");
    s.play(fund.animate.setStroke({ width: 5 }), { runTime: 0.9 });
    inflow.setRate(0.35);
    s.play(
      inflow.submobjects.map((d) => d.animate.scale(0.6)),
      { runTime: 0.3 },
    );
    s.say("harder, or more expensive, to raise and to keep.");
    s.show(
      "interest dots leave the cash slice back toward the pipe, bigger and more frequent; each one shaves the cash slice and the cushion by the same small amount",
    );
    const cashTop = sheet.top("a");
    const payX = 3.6;
    const back: Point[] = [
      [left + 0.6, cashTop],
      [left + 0.6, cashTop + 0.75],
      [payX, cashTop + 0.75],
      [payX, depY + 0.12],
    ];
    const interestLine = flowPipe(back, EQUITY, 4, 0.35);
    const interest = Stream(back, EQUITY, { dots: 6, radius: 0.11, period: 1.2 });
    const intLabel = Text("interest", { fontSize: 19, color: EQUITY })
      .nextTo(interestLine, UP, { buff: 0.12 })
      .shift(mul(RIGHT, 0.8));
    s.play(
      FadeIn(interestLine),
      FadeIn(intLabel),
      sheet.to({ assets: [row("loans", 55, ASSET), row("cash", 24, CASH)] }),
      { runTime: 1.6 },
    );
    s.add(interest);

    s.paragraph({
      sources: [WIKI],
      mechanism:
        "illiquidity is running out of cash for payments due while the balance sheet is solvent: each payment removes cash and an equal deposit slab, equity untouched, loans locked.",
      labels: ["loans", "deposits", "equity", "payments due", "schematic units", "cash"],
    });
    s.say("The second is illiquidity. Payments fall due, and");
    s.show("the funding pipe fades; a queue of four payment blocks slides in from the right above the columns");
    const qY = sheet.top("l") + 0.6;
    const queue = VGroup(...[0, 1, 2, 3].map(() => chip(12 * UNIT, CASH, { width: 0.6 })))
      .arrange(RIGHT, { buff: 0.2 })
      .moveTo([right + 2.6, qY]);
    const due = Text("payments due", { fontSize: 19, color: CASH }).nextTo(queue, UP, { buff: 0.15 });
    queue.shift(mul(RIGHT, 5));
    inflow.hide();
    interest.hide();
    s.remove(inflow);
    s.remove(interest);
    s.play(
      FadeOut(fund),
      FadeOut(fundLabel),
      FadeOut(interestLine),
      FadeOut(intLabel),
      queue.animate.shift(mul(LEFT, 5)),
      FadeIn(due),
      { runTime: 1 },
    );
    s.say("the cash slice runs out, even though");
    s.show(
      "the first two payments leave through the cash slice; with each one the cash slice and the deposits block shrink by the same amount; the cash slice reaches zero and the cushion rides down at the same thickness; the remaining payments turn red",
    );
    const cashC = sheet.point("cash", ORIGIN);
    // Two chunks of the cash slice leave it and pay the first two items in the queue.
    const paid = VGroup(...[0, 1].map(() => chip(12 * UNIT, CASH, { width: 0.6 }).moveTo(cashC)));
    s.add(paid);
    const items = queue.submobjects;
    const pays = paid.submobjects
      .slice(0, 2)
      .map((c, i) => travel(c, [cashC, [left + [0, 0.4][i], qY], items[i].getCenter()]));
    const unpaid = VGroup(...items.slice(2));
    const settled = VGroup(...items.slice(0, 2));
    s.play(
      pays,
      sheet.to({
        assets: [row("loans", 55, ASSET), row("cash", 0, CASH)],
        liabilities: [row("deposits", 43, LIAB)],
      }),
      unpaid.animate.setColor(LOSS),
      { runTime: 1.6 },
    );
    s.play(paid.animate.setOpacity(0), settled.animate.setOpacity(0), { runTime: 0.2 });
    s.say("the loans still outweigh everything the bank owes.");
    s.show(
      "padlocks snap onto the loans; a ruler shows the left column still taller than the deposits by the whole cushion",
    );
    const locks = VGroup(padlock(INK, 1.3), padlock(INK, 1.3))
      .arrange(RIGHT, { buff: 0.6 })
      .moveTo(sheet.point("loans", ORIGIN))
      .shift(mul(DOWN, 0.6));
    const held = sheet.cushionRuler(0.35, EQUITY);
    s.play(FadeIn(locks), FadeIn(held), { runTime: 0.8 });

    s.paragraph({
      sources: [WIKI],
      mechanism:
        "insolvency is losses eating the loans until assets fall below what is owed; new deposits pass through cash and leave the hole unchanged.",
      labels: ["loans", "cash", "deposits", "hole", "new deposits", "payments", "schematic units", "equity"],
    });
    s.say("The third is insolvency.");
    s.show(
      "a visible rewind: the queue, padlocks and ruler fade, the paid payments and their deposit slabs fly back, and the sheet returns to its cue-3 shape",
    );
    paid.setOpacity(0.5);
    const backHome = paid.submobjects.map((c) => travel(c, [c.getCenter(), sheet.point("cash", ORIGIN)]));
    s.play(
      FadeOut(unpaid),
      FadeOut(locks),
      FadeOut(held),
      FadeOut(due),
      backHome,
      sheet.to({ assets: DEPOSITED, liabilities: DEPOSITS }),
      { runTime: 1.2 },
    );
    s.remove(paid);
    s.say("Losses eat into the loans until");
    s.show(
      "a red bite comes off the top of the loans; the cushion thins by exactly that amount, down to a cap of zero height",
    );
    const bite = (oldLoans: number, newLoans: number) => {
      const h = (oldLoans - newLoans) * UNIT;
      return Rectangle({ width: colW, height: h })
        .setStroke(LOSS, { width: 0, opacity: 1 })
        .setFill(LOSS, { opacity: 0.85 })
        .moveTo([left, base + newLoans * UNIT + h / 2]);
    };
    const b1 = bite(55, 40);
    s.play(FadeIn(b1), { runTime: 0.4 });
    s.play(slideOff(b1), sheet.to({ assets: [row("loans", 40, ASSET), row("cash", 27, CASH)] }), {
      runTime: 0.8,
    });
    s.remove(b1);
    s.say("the left column is shorter than what is owed.");
    s.show(
      "a second bite takes the left column below the top of the deposits; the space between them becomes a dashed red hole",
    );
    const b2 = bite(40, 30);
    s.play(FadeIn(b2), { runTime: 0.4 });
    s.play(slideOff(b2), sheet.to({ assets: HOLED }), { runTime: 0.9 });
    s.remove(b2);
    s.say("New deposits can keep payments flowing for a while, but they only pass through the cash slice.");
    s.show(
      "a pipe from the right pours dots into the cash slice (a matching deposit slab joins the right column) while a pipe on the left carries payments out (an equal slab leaves)",
    );
    const top = sheet.top("l") + 0.55;
    const inPath: Point[] = [
      [5.6, top],
      [left + 0.8, top],
      [left + 0.8, sheet.top("a")],
    ];
    const outPath: Point[] = [
      [left - 0.8, sheet.top("a")],
      [left - 0.8, top],
      [-6.4, top],
    ];
    const inPipe = flowPipe(inPath, CASH, 10, 0.25);
    const outPipe = flowPipe(outPath, CASH, 10, 0.25);
    const inLabel = Text("new deposits", { fontSize: 19, color: CASH })
      .nextTo(inPath[0], UP, { buff: 0.15 })
      .shift(mul(LEFT, 0.9));
    const outLabel = Text("payments", { fontSize: 19, color: CASH })
      .nextTo(outPath[2], UP, { buff: 0.15 })
      .shift(mul(RIGHT, 0.6));
    const opts = { dots: 8 };
    const inStream = Stream(inPath, CASH, opts);
    const outStream = Stream(outPath, CASH, opts);
    s.play(
      FadeIn(inPipe),
      FadeIn(inLabel),
      sheet.to({
        assets: [row("loans", 30, ASSET), row("cash", 33, CASH)],
        liabilities: [row("deposits", 73, LIAB)],
      }),
      { runTime: 0.9 },
    );
    s.add(inStream);
    s.play(FadeIn(outPipe), FadeIn(outLabel), sheet.to({ assets: HOLED, liabilities: DEPOSITS }), {
      runTime: 0.9,
    });
    s.add(outStream);
    s.say("The hole stays the same size.");
    s.show("the flows keep running; a ruler beside the hole stays exactly the same length");
    const holeRuler = ruler(sheet.top("a"), sheet.top("l"), left - w - 0.3, LOSS, 0.14);
    s.play(FadeIn(holeRuler), { runTime: 0.6 });
  },
);
