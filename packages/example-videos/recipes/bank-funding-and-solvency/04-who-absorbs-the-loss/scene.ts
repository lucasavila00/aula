import {
  type Color,
  type Mobject,
  type Point,
  BOLD,
  Create,
  DOWN,
  DashedLine,
  FadeIn,
  FadeOut,
  FadeTransform,
  LEFT,
  Line,
  RIGHT,
  Rectangle,
  RoundedRectangle,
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
  DIM,
  EQUITY,
  INK,
  LIAB,
  LOSS,
  Ladder,
  Stream,
  VIOLET,
  actor,
  chip,
  dateTag,
  document,
  erased,
  exempt,
  figure,
  note,
  pipe,
  row,
  ruler,
} from "example-kit";

const EPISODE_346 =
  "library/rompiendo-la-banca/2023-03-26-episodio-346-es-el-primer-mundo-no-me-van-a-cagar/summary-en.md";
const EPISODE_346_TRANSCRIPT =
  "library/rompiendo-la-banca/2023-03-26-episodio-346-es-el-primer-mundo-no-me-van-a-cagar/transcript.md";
const EPISODE_345 = "library/rompiendo-la-banca/2023-03-19-episodio-345-manana-no-abre/summary-en.md";
const EPISODE_345_TRANSCRIPT = "library/rompiendo-la-banca/2023-03-19-episodio-345-manana-no-abre/transcript.md";
const WIKI = "wiki/rompiendo/bank-funding-and-solvency.md";

// The right-hand column splits into a claims ladder: losses hit the top rung first.
// General Motors: the business survives, the old shares do not. Credit Suisse: the host's
// breakup, the takeover by UBS, and the AT1 rung erased by its own contract.

const FLOOR = -2.7;

/** Rectangles of a claims ladder (top rung first), for blocks to morph into. */
const rungTargets = (rows: [string, Color][], x: number, y: number, width: number, height: number) => {
  const ladder = Ladder(rows, { width, height, buff: 0.12, labels: false });
  ladder.moveTo([x, y]);
  return ladder.rects();
};

/** A bank as a block standing on the ground at `x`. */
const bankBlock = (height: number, x: number, floor: number) =>
  Rectangle({ width: 1, height })
    .setStroke(LIAB, { width: 2.5, opacity: 1 })
    .setFill(LIAB, { opacity: 0.3 })
    .moveTo([x, floor + height / 2]);

const toMob = (m: Mobject, target: Mobject) => Transform(m, target);

const absorb = (piece: Mobject, bank: Mobject) => {
  const target = bank.copy().stretchToFitHeight(bank.height + 0.56, { aboutEdge: DOWN });
  const landing = add(bank.getTop(), mul(UP, 0.28));
  return [piece.animate.moveTo(landing).setOpacity(0), Transform(bank, target)];
};

export default defineScene(
  {
    heading: "Who absorbs the loss",
    metaphor:
      "the right-hand column of the balance sheet split into a ladder of claims, filled from the top down by losses; then Credit Suisse's own blocks pushed, split or erased.",
  },
  (s) => {
    const schematic = note("schematic units");

    s.paragraph({
      sources: [EPISODE_346, EPISODE_346_TRANSCRIPT],
      mechanism: "depositors are paid first and shareholders last; losses hit the bottom of the order first.",
      labels: [
        "depositors",
        "other debt",
        "bondholders",
        "shareholders",
        "Host's order",
        "schematic units",
        "assets",
        "loss",
      ],
    });
    s.say(
      "Protecting depositors is not the same as protecting investors. The host set out his simplified order of claims in a bank:",
    );
    s.show("a balance sheet appears; its right column slides out and separates into rungs");
    const sheet = BalanceSheet(
      [row("assets", 100, ASSET)],
      [row("_dep", 50, LIAB), row("_debt", 15, LIAB), row("_bonds", 15, LIAB)],
      {
        unit: 0.045,
        center: [-4.4, -0.75],
        width: 1.7,
        gap: 0.3,
        headers: false,
        equityName: "_equity",
      },
    );
    s.play(FadeIn(sheet), FadeIn(schematic), { runTime: 0.9 });
    const order: [string, Color][] = [
      ["shareholders", EQUITY],
      ["bondholders", LIAB],
      ["other debt", LIAB],
      ["depositors", LIAB],
    ];
    const targets = rungTargets(order, 1, -0.6, 3.2, 0.8);
    const rungs = ["equity", "_bonds", "_debt", "_dep"].map((key) => sheet.block(key).submobjects[0]);
    s.play(
      rungs.map((r, i) => Transform(r, targets[i])),
      { runTime: 1.6 },
    );
    s.say("depositors first, then other debt, then bondholders, and");
    s.show("the rungs take their names in the host's order, depositors at the bottom, rising up");
    const names = order.map(([n], i) => Text(n, { fontSize: 20, color: INK }).moveTo(targets[i]));
    const tag = Text("Host's order", { fontSize: 19, color: EQUITY }).nextTo(targets[0], UP, { buff: 0.3 });
    s.play(FadeIn(names[3]), FadeIn(tag), { runTime: 0.6 });
    s.play(FadeIn(names[2]), { runTime: 0.5 });
    s.play(FadeIn(names[1]), FadeIn(names[0]), { runTime: 0.5 });
    s.say("shareholders last, with whatever is left.");
    s.show("a red loss block lands on the top rung, emptying shareholders first");
    const hit = chip(0.8, LOSS, { width: 3.2, opacity: 0.75 }).moveTo(targets[0]).shift(mul(RIGHT, 3.9));
    const lossTag = Text("loss", { fontSize: 19, color: LOSS }).nextTo(hit, UP, { buff: 0.1 });
    s.play(FadeIn(hit), FadeIn(lossTag), { runTime: 0.5 });
    const topRung = targets[0].getCenter();
    s.play(
      hit.animate.moveTo(topRung).setOpacity(0),
      FadeOut(lossTag),
      toMob(rungs[0], erased(targets[0])),
      names[0].animate.setColor(LOSS),
      { runTime: 1 },
    );
    s.remove(hit);

    s.paragraph({
      sources: [EPISODE_346, EPISODE_346_TRANSCRIPT],
      mechanism: "a business can survive while its old shares are cancelled.",
      labels: ["General Motors", "business", "old shares", "holder", "schematic units", "Host's order", "shareholders"],
    });
    s.say("His example was");
    s.say("General Motors after two thousand eight.");
    s.show("the ladder is tagged General Motors, with its business block beside it");
    const gm = Text("General Motors", { fontSize: 22, color: INK, weight: BOLD }).moveTo(tag);
    const business = Rectangle({ width: 1.7, height: 2.2 })
      .setStroke(ASSET, { width: 4, opacity: 1 })
      .setFill(ASSET, { opacity: 0.35 })
      .moveTo([-5.4, -1]);
    const businessLabel = Text("business", { fontSize: 20, color: INK }).moveTo(business);
    const oldLabel = Text("old shares", { fontSize: 20, color: INK }).moveTo(targets[0]);
    const assets = sheet.block("assets");
    s.play(
      toMob(rungs[0], targets[0].copy()),
      Transform(tag, gm),
      Transform(names[0], oldLabel),
      names.slice(1).map((n) => FadeOut(n)),
      Transform(assets.submobjects[0], business),
      FadeOut(assets.submobjects[2]),
      FadeOut(sheet.floor()),
      FadeIn(businessLabel),
      { runTime: 1.2 },
    );
    s.say("The business survived a restructuring, but");
    s.show("the business block slides into a new box and keeps running");
    const frame = RoundedRectangle({ width: 2.3, height: 2.8, cornerRadius: 0.15 })
      .setStroke(ASSET, { width: 2, opacity: 1 })
      .moveTo([-3.6, -0.9]);
    const survivor = VGroup(assets.submobjects[0], businessLabel);
    const spot = frame.getCenter();
    s.play(Create(frame), survivor.animate.moveTo(spot), { runTime: 1.2 });
    const running = Stream([add(frame.getTop(), mul(UP, 0.05)), add(frame.getTop(), mul(UP, 1.1))], CASH, {
      dots: 4,
      period: 1.2,
    });
    s.add(running);
    s.say("the old shares were cancelled, and their holders");
    s.show("the old shares rung empties to a dashed red outline, left behind");
    const holder = figure({ color: INK, scale: 1.2 }).moveTo([3.8, 1.6]);
    const holderLabel = Text("holder", { fontSize: 19, color: INK }).nextTo(holder, RIGHT, { buff: 0.15 });
    const link = Line(holder.getLeft(), targets[0].getRight()).setStroke(INK, { width: 2, opacity: 1 });
    s.play(
      toMob(rungs[0], erased(targets[0])),
      names[0].animate.setColor(LOSS),
      FadeIn(holder),
      FadeIn(holderLabel),
      Create(link),
      { runTime: 0.9 },
    );
    s.say("received nothing.");
    s.show("a holder figure linked to the old shares rung receives nothing; the link drops");
    s.play(link.animate.shift(mul(DOWN, 0.4)).setOpacity(0), { runTime: 0.8 });

    s.paragraph({
      sources: [EPISODE_345, EPISODE_345_TRANSCRIPT],
      mechanism:
        "The host's plan split Credit Suisse into pieces for several buyers, to avoid one oversized Swiss bank.",
      labels: ["Credit Suisse", "UBS", "Host's view", "buyers", "schematic units"],
    });
    s.say("Before the decisive weekend,");
    s.say("the host argued for breaking Credit Suisse up:");
    s.show(
      'a row of Swiss bank blocks stands on a floor; above it, a copy of Credit Suisse tagged "Decard\'s view" splits into pieces',
    );
    running.hide();
    const spec = [
      [-5.7, 1],
      [-4.2, 2.2],
      [-2.8, 1.8],
      [-1.3, 0.9],
      [0.1, 1.1],
      [2, 1],
      [3.4, 1.1],
    ];
    const banks = spec.map(([x, h]) => bankBlock(h, x, FLOOR));
    const [ubs, cs, buyer1, buyer2] = [banks[1], banks[2], banks[5], banks[6]];
    const ground = Line([-6.4, FLOOR], [4.1, FLOOR]).setStroke(DIM, { width: 2, opacity: 1 });
    const ubsLabel = Text("UBS", { fontSize: 19, color: INK }).nextTo(ubs, DOWN, { buff: 0.12 });
    const csLabel = Text("Credit Suisse", { fontSize: 19, color: INK }).nextTo(cs, DOWN, { buff: 0.12 });
    const buyersLabel = Text("buyers", { fontSize: 19, color: INK }).moveTo([2.7, FLOOR - 0.3]);
    const copy = bankBlock(1.8, -0.6, 0.6);
    const view = Text("Host's view", { fontSize: 19, color: EQUITY }).nextTo(copy, UP, { buff: 0.15 });
    const leaving = s.canvas().submobjects.filter((m) => m.id() !== schematic.id());
    s.play(
      leaving.map((m) => FadeOut(m)),
      FadeIn(ground),
      banks.map((b) => FadeIn(b)),
      FadeIn(ubsLabel),
      FadeIn(csLabel),
      FadeIn(buyersLabel),
      FadeIn(copy),
      FadeIn(view),
      { runTime: 0.9 },
    );
    const pieces = VGroup(...[0, 1, 2].map(() => bankBlock(0.56, 0, 0)))
      .arrange(DOWN, { buff: 0.06 })
      .moveTo(copy);
    s.remove(copy);
    s.add(pieces);
    const copySpot = copy.getCenter();
    s.play(pieces.animate.arrange(RIGHT, { buff: 0.25 }).moveTo(copySpot), { runTime: 0.8 });
    s.say("strategic Swiss businesses to UBS,");
    s.show("one piece slides into UBS, which grows a little");
    s.play(absorb(pieces.submobjects[0], ubs), { runTime: 1 });
    s.say("other viable parts to outside buyers. A wholesale takeover, he warned, would leave Switzerland with");
    s.show("the other pieces slide to two outside buyer blocks, which grow a little");
    s.play(absorb(pieces.submobjects[1], buyer1), absorb(pieces.submobjects[2], buyer2), { runTime: 1.2 });
    s.remove(pieces);
    s.say("an even larger concentration of banking risk.");
    s.show("a dashed level line marks the tallest ordinary bank; in this split, no block passes it");
    const levelY = FLOOR + 2.2 + 0.56 + 0.06;
    const level = DashedLine([-6.4, levelY], [4.1, levelY], { numDashes: 105 }).setStroke(DIM, {
      width: 2,
      opacity: 1,
    });
    s.play(Create(level), { runTime: 1 });

    s.paragraph({
      sources: [EPISODE_345, WIKI],
      mechanism: "FINMA moved the whole bank into UBS, with public money, and services continued.",
      labels: ["FINMA", "UBS", "March 19", "public support", "customers", "schematic units", "Credit Suisse"],
    });
    s.say("On the nineteenth of March, the Swiss supervisor, FINMA,");
    s.show("the split pieces fade; a March 19 tag; Credit Suisse stands whole in the row");
    const march = dateTag("March 19");
    s.play(
      FadeOut(view),
      FadeOut(buyersLabel),
      FadeIn(march),
      toMob(ubs, bankBlock(2.2, -4.2, FLOOR)),
      toMob(buyer1, bankBlock(1, 2, FLOOR)),
      toMob(buyer2, bankBlock(1.1, 3.4, FLOOR)),
      { runTime: 0.9 },
    );
    s.say("approved a takeover of the whole bank by UBS, with");
    s.show(
      "the violet FINMA box pushes the whole Credit Suisse block into UBS; the merged block rises far past the level line",
    );
    const finma = actor("FINMA", VIOLET, null, 19).moveTo([-1.3, FLOOR + 1.5]);
    s.play(FadeIn(finma), FadeOut(csLabel), { runTime: 0.5 });
    const merged = bankBlock(4, -4.2, FLOOR);
    const aboveUbs = add(ubs.getTop(), mul(UP, 0.9));
    const finmaSpot: Point = [-3, ubs.top() + 1.4];
    s.play(cs.animate.moveTo(aboveUbs), finma.animate.moveTo(finmaSpot), {
      runTime: 1.2,
    });
    const mergedC = merged;
    s.play(Transform(ubs, merged), FadeOut(cs), ubsLabel.animate.nextTo(mergedC, DOWN, { buff: 0.12 }), {
      runTime: 0.8,
    });
    s.say("extraordinary public support and arrangements to");
    s.show("a violet public pipe feeds cash into the merged block");
    const pub = pipe([-6, 2.5], add(merged.getLeft(), mul(UP, 1.4)), VIOLET, 10, 0.4);
    const publicLabel = Text("public support", { fontSize: 18, color: VIOLET }).nextTo(pub.getStart(), UP, {
      buff: 0.12,
    });
    const publicFlow = Stream([pub.getStart(), pub.getEnd()], CASH, { dots: 4, period: 1 });
    s.play(FadeIn(pub), FadeIn(publicLabel), { runTime: 0.7 });
    s.add(publicFlow);
    s.say("keep banking services running without interruption.");
    s.show("customer payment dots keep flowing out of the merged block without a break");
    const out = [
      add(add(merged.getTop(), mul(UP, 0.05)), mul(RIGHT, 0.2)),
      add(add(merged.getTop(), mul(UP, 0.7)), mul(RIGHT, 1.4)),
    ];
    const service = Stream(out, CASH, { dots: 5, period: 1.1 });
    const cust = Text("customers", { fontSize: 18, color: CASH }).nextTo(out[1], RIGHT, { buff: 0.12 });
    s.play(FadeIn(cust), { runTime: 0.6 });
    s.add(service);

    s.paragraph({
      sources: [EPISODE_345, EPISODE_346, WIKI],
      mechanism:
        "the AT1 rung was erased to zero by FINMA acting on a clause in those bonds' own contract, while Tier 2 stayed whole; rank alone did not decide the loss.",
      labels: [
        "Credit Suisse",
        "deposits",
        "Tier 2",
        "AT1",
        "shares",
        "0",
        "FINMA",
        "CHF 16 billion",
        "schematic units",
      ],
    });
    s.say(
      "Then came the write-down. About sixteen billion francs of Credit Suisse's Additional Tier One bonds, known as AT1,",
    );
    s.show(
      "the Credit Suisse part slides out of the merged block as a balance sheet; its right column separates into four rungs: deposits, Tier 2, AT1, and a grey shares rung; a contract sheet is clipped to AT1",
    );
    publicFlow.hide();
    service.hide();
    const csOut = bankBlock(1.8, -4.2, FLOOR).moveTo(add(ubs.getCenter(), mul(UP, 0.6)));
    s.add(csOut);
    const gone = [pub, publicLabel, cust, march, level, ground, ubsLabel]
      .concat(banks.slice(0, 1))
      .concat(banks.slice(3));
    s.play(
      gone.map((m) => FadeOut(m)),
      toMob(ubs, bankBlock(2.2, -4.2, FLOOR).setOpacity(0)),
      csOut.animate.moveTo([-4.6, -0.6]),
      finma.animate.moveTo([4.6, 0.6]),
      { runTime: 1 },
    );
    const csSheet = BalanceSheet(
      [row("assets", 100, ASSET)],
      [row("deposits", 55, LIAB), row("Tier 2", 12, LIAB), row("AT1", 10, LIAB)],
      {
        unit: 0.045,
        center: [-4.6, -0.75],
        width: 1.7,
        gap: 0.3,
        headers: false,
        equityName: "_shares",
        equityColor: DIM,
      },
    );
    // Its rows are too thin to name at this size: the rungs are named once separated.
    for (const key of ["assets", "AT1", "Tier 2", "deposits"]) {
      csSheet.block(key).submobjects[2].setOpacity(0);
    }
    s.play(FadeTransform(csOut, csSheet), { runTime: 0.8 });
    const claims: [string, Color][] = [
      ["shares", DIM],
      ["AT1", LIAB],
      ["Tier 2", LIAB],
      ["deposits", LIAB],
    ];
    const spots = rungTargets(claims, 0.9, -0.6, 2.8, 0.85);
    const rects = ["equity", "AT1", "Tier 2", "deposits"].map((key) => csSheet.block(key).submobjects[0]);
    const rungNames = claims.map(([n], i) =>
      Text(n, { fontSize: 21, color: n === "shares" ? DIM : INK }).moveTo(spots[i]),
    );
    for (const key of ["AT1", "Tier 2", "deposits"]) {
      s.remove(csSheet.block(key).submobjects[2]);
    }
    s.play(
      rects.map((r, i) => Transform(r, spots[i])),
      { runTime: 1.1 },
    );
    const csTag = Text("Credit Suisse", { fontSize: 22, color: INK, weight: BOLD }).nextTo(spots[0], UP, { buff: 0.3 });
    const sheetDoc = document(VIOLET, 0.5, 0.62).scale(0.9).nextTo(spots[1], LEFT, { buff: 0.12 });
    s.play(
      rungNames.map((n) => FadeIn(n)),
      FadeIn(csTag),
      FadeIn(sheetDoc),
      { runTime: 0.6 },
    );
    s.say("were written down to zero.");
    s.show(
      "the FINMA box pushes into the AT1 rung, which empties to a dashed red outline with a large 0; a CHF 16 billion tag",
    );
    const zero = Text("0", { fontSize: 34, color: LOSS, weight: BOLD }).moveTo(spots[1]);
    const at1Label = Text("AT1", { fontSize: 20, color: LOSS }).nextTo(spots[1], RIGHT, { buff: 0.2 });
    const amount = Text("CHF 16 billion", { fontSize: 19, color: LOSS }).nextTo(at1Label, RIGHT, { buff: 0.3 });
    const at1Spot = spots[1];
    s.play(finma.animate.nextTo(at1Spot, RIGHT, { buff: 0.05 }), { runTime: 0.6 });
    s.play(
      toMob(rects[1], erased(spots[1])),
      FadeOut(rungNames[1]),
      FadeIn(zero),
      finma.animate.moveTo([4.9, -2.3]),
      FadeIn(at1Label),
      FadeIn(amount),
      { runTime: 0.9 },
    );
    s.say("FINMA invoked their contractual viability-event clause and emergency legislation.");
    s.show("the clipped contract sheet opens beside the empty rung, showing the same 0");
    const opened = sheetDoc.copy().scale(1.7).nextTo(spots[1], LEFT, { buff: 0.3 }).shift(mul(UP, 0.1));
    opened.submobjects[1].setStroke({ opacity: 0 });
    // The contract's text gives way to the same 0 as the emptied AT1 rung (one 0, shown
    // twice on purpose, so it is exempt from the duplicate-label check).
    const sheetZero = exempt(Text("0", { fontSize: 30, color: LOSS, weight: BOLD })).moveTo(opened.submobjects[0]);
    s.play(Transform(sheetDoc, opened), FadeIn(sheetZero), { runTime: 1 });
    s.say("Tier Two bonds were excluded.");
    s.show("the Tier 2 rung next to it stays solid and full; a ruler shows it whole");
    const t2 = spots[2];
    const whole = ruler(t2.bottom(), t2.top(), t2.right() + 0.3, ASSET, 0.14);
    s.play(FadeIn(whole), { runTime: 0.8 });
    s.say("Their place in the order of claims did not decide this on its own: these bonds carried");
    s.show("the grey shares rung above stays untouched; the empty AT1 sits in the middle of the ladder, out of order");
    const top = spots[0];
    const untouched = ruler(top.bottom(), top.top(), top.right() + 0.3, DIM, 0.14);
    s.play(FadeIn(untouched), { runTime: 0.8 });
    s.say("a loss trigger in their own contract.");
    s.show("the contract sheet slides onto the empty rung and stays clipped there");
    const clipped = sheetDoc
      .copy()
      .scale(1 / 1.7)
      .moveTo([spots[1].left() + 0.45, spots[1].getY()]);
    clipped.submobjects[1].setStroke({ opacity: 1 });
    s.play(Transform(sheetDoc, clipped), FadeOut(sheetZero, { targetPosition: zero.getCenter() }), { runTime: 1 });
  },
);
