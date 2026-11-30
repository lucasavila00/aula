import {
  type Mobject,
  type Point,
  Create,
  DOWN,
  DashedVMobject,
  FadeIn,
  FadeOut,
  GrowFromEdge,
  LEFT,
  Line,
  RIGHT,
  Rectangle,
  RoundedRectangle,
  Text,
  UP,
  UR,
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
  Slot,
  VIOLET,
  actor,
  dateTag,
  document,
  erased,
  figure,
  houseArrow,
  note,
  recap,
  row,
  travel,
} from "example-kit";

const EPISODE_346 =
  "library/rompiendo-la-banca/2023-03-26-episodio-346-es-el-primer-mundo-no-me-van-a-cagar/summary-en.md";
const EPISODE_346_TRANSCRIPT =
  "library/rompiendo-la-banca/2023-03-26-episodio-346-es-el-primer-mundo-no-me-van-a-cagar/transcript.md";
const WIKI = "wiki/rompiendo/bank-funding-and-solvency.md";

const fadedShift = (m: Mobject, v: Point) => m.animate.shift(v).setOpacity(0);

export default defineScene(
  {
    heading: "The contract and the court",
    metaphor:
      "the erased AT1 rung with its contract sheet on the left, and two routes away from it: the contract route, which ends at the erased rung, and a separate court track with appeal tokens and two empty outcome slots.",
  },
  (s) => {
    // The erased AT1 rung stays erased while a separate court track runs beside it:
    // appeals enter, and their outcome stays open. Then the recap: the balance sheet, the
    // insured slot and the claims ladder each replay their key motion.

    const schematic = note("schematic units");
    const rung = erased(Rectangle({ width: 2.4, height: 0.75 }).moveTo([-4.8, -1.2]));
    const at1 = Text("AT1", { fontSize: 20, color: LOSS }).nextTo(rung, DOWN, { buff: 0.12 });
    const doc = document(VIOLET, 0.5, 0.62).scale(1.5).moveTo([-4.8, 0.35]);
    const docLabel = Text("prospectus", { fontSize: 19, color: VIOLET }).nextTo(doc, LEFT, { buff: 0.2 });
    const holders = VGroup(...[0, 1, 2].map(() => figure({ color: INK })))
      .arrange(RIGHT, { buff: 0.2 })
      .moveTo([-4.8, 2.15]);
    const holdersLabel = Text("holders", { fontSize: 19, color: INK }).nextTo(holders, RIGHT, { buff: 0.2 });

    s.paragraph({
      sources: [EPISODE_346, EPISODE_346_TRANSCRIPT],
      mechanism:
        "The host read the clause as closing every route: the bonds go to zero and holders cannot sue, unlike Argentine holdouts.",
      labels: ["AT1", "prospectus", "holders", "court", "Host's view", "holdouts", "schematic units"],
    });
    s.say("The host's lesson was to");
    s.say("read the prospectus before buying. In his account, holders had accepted a contingency clause that could");
    s.show("a prospectus sheet unfolds above the erased AT1 rung; holder figures appear above it");
    s.play(FadeIn(rung), FadeIn(at1), FadeIn(schematic), { runTime: 0.6 });
    s.play(FadeIn(doc, { scale: 0.3 }), FadeIn(docLabel), FadeIn(holders), FadeIn(holdersLabel), {
      runTime: 1,
    });
    s.say("send the bonds to zero, and had");
    s.show("a line from the prospectus runs down into the erased rung");
    const zeroLine = Line(doc.getBottom(), rung.getTop()).setStroke(LOSS, { width: 3, opacity: 1 });
    s.play(Create(zeroLine), { runTime: 0.9 });
    s.say("agreed not to litigate, unlike");
    s.show('a court track appears to the right; a gate tagged "Decard\'s view" closes across its entrance');
    const lane = RoundedRectangle({ width: 5.8, height: 0.9, cornerRadius: 0.35 })
      .setStroke(INK, { width: 2.5, opacity: 1 })
      .moveTo([0.3, -1.2]);
    const court = Text("court", { fontSize: 19, color: INK }).nextTo(lane, DOWN, { buff: 0.12 }).alignTo(lane, RIGHT);
    const entry = add(lane.getLeft(), mul(RIGHT, 0.25));
    const gate = Line(add(entry, mul(UP, 0.6)), add(entry, mul(DOWN, 0.6))).setStroke(EQUITY, { width: 7, opacity: 1 });
    const gateTag = Text("Host's view", { fontSize: 18, color: EQUITY }).nextTo(gate, UP, { buff: 0.12 });
    s.play(Create(lane), FadeIn(court), { runTime: 0.7 });
    s.play(Create(gate), FadeIn(gateTag), { runTime: 0.7 });
    s.say("the Argentine bondholders who held out and sued.");
    s.show("on the far side, a separate group of figures walks into a small court box of their own");
    const smallCourt = RoundedRectangle({ width: 2, height: 1, cornerRadius: 0.2 })
      .setStroke(INK, { width: 2.5, opacity: 1 })
      .moveTo([5.2, 1.6]);
    const holdouts = VGroup(...[0, 1, 2].map(() => figure({ color: INK, scale: 0.8 })))
      .arrange(RIGHT, { buff: 0.12 })
      .moveTo([2, 1.6]);
    const holdoutsLabel = Text("holdouts", { fontSize: 18, color: INK }).nextTo(holdouts, DOWN, { buff: 0.12 });
    s.play(Create(smallCourt), FadeIn(holdouts), FadeIn(holdoutsLabel), { runTime: 0.6 });
    const [courtSpot, courtC] = [smallCourt.getCenter(), smallCourt];
    s.play(holdouts.animate.moveTo(courtSpot), holdoutsLabel.animate.nextTo(courtC, DOWN, { buff: 0.12 }), {
      runTime: 0.7,
    });

    s.paragraph({
      sources: [EPISODE_346, WIKI],
      mechanism: "the clause did exist and was applied, but the court route was open: about 230 appeals were recorded.",
      labels: [
        "AT1",
        "prospectus",
        "holders",
        "court",
        "May 2023",
        "230 appeals",
        "schematic units",
        "Host's view",
        "holdouts",
        "FINMA",
      ],
    });
    s.say("The clause was real: FINMA invoked it. But the claim that holders");
    s.show("a violet FINMA arrow runs along the prospectus line into the erased rung");
    const finma = actor("FINMA", VIOLET, null, 19).moveTo([-2.9, 1]);
    s.play(FadeIn(finma), { runTime: 0.5 });
    const push = houseArrow(
      add(finma.getBottom(), mul(LEFT, 0.2)),
      add(rung.getCriticalPoint(UR), mul(LEFT, 0.15)),
      VIOLET,
      5,
    );
    s.play(Create(push), { runTime: 0.8 });
    s.say("could not go to court was too categorical. In May twenty twenty-three,");
    s.show(
      "the holdouts' side panel fades; appeal tokens leave the holders toward the gate, and as the first one approaches, the \"Host's view\" tag lifts off the gate and the gate opens",
    );
    // The host's gate lifts away with its tag before any appeal passes beneath.
    const lifted = VGroup(gate, gateTag);
    s.play(FadeOut(holdouts), FadeOut(holdoutsLabel), FadeOut(smallCourt), fadedShift(lifted, mul(UP, 1.2)), {
      runTime: 0.8,
    });
    s.remove(lifted);
    const tokens = VGroup(
      ...[0, 1, 2].map(() =>
        RoundedRectangle({ width: 0.32, height: 0.32, cornerRadius: 0.1 })
          .setStroke(VIOLET, { width: 0, opacity: 1 })
          .setFill(VIOLET, { opacity: 0.95 }),
      ),
    );
    const holderList = holders.submobjects;
    tokens.submobjects.forEach((t, i) => {
      if (i < holderList.length) {
        t.moveTo(add(holderList[i].getBottom(), mul(DOWN, 0.25)));
      }
    });
    // Tokens queue above the court entrance, routed over FINMA rather than through it.
    const waiting = [0, 1, 2].map((i) => add(add(entry, mul(RIGHT, 0.45 * i)), mul(UP, 0.85)));
    s.play(FadeIn(tokens), { runTime: 0.4 });
    s.play(
      tokens.submobjects.map((t, i) => travel(t, [t.getCenter(), [waiting[i][0], t.getY()], waiting[i]])),
      { runTime: 1.3 },
    );
    s.say("a court recorded about two hundred and thirty appeals from investors.");
    s.show("the tokens roll into the court track; a May 2023 tag and a 230 count");
    const inside = [0, 1, 2].map((i) => add(lane.getLeft(), mul(RIGHT, 0.9 + 0.5 * i)));
    const may = dateTag("May 2023");
    const count = Text("230 appeals", { fontSize: 19, color: VIOLET }).nextTo(lane, DOWN, { buff: 0.12 });
    s.play(
      tokens.submobjects.map((t, i) => t.animate.moveTo(inside[i])),
      FadeIn(may),
      FadeIn(count),
      { runTime: 1 },
    );

    s.paragraph({
      sources: [WIKI],
      mechanism: "filing appeals proves the route is open, not that it will succeed; the two outcomes stay empty.",
      labels: ["AT1", "court", "appeal succeeds", "appeal fails", "schematic units", "prospectus", "holders"],
    });
    s.say("Those appeals showed only that");
    s.say("the door was open. They established");
    s.show("the court track's entrance stays clear, tokens inside");
    s.play(FadeOut(finma), FadeOut(push), FadeOut(may), FadeOut(count), tokens.animate.shift(mul(RIGHT, 0.6)), {
      runTime: 0.9,
    });
    s.say(
      "neither that the investors would win, nor that the write-down was unlawful. Accepting a loss clause, and losing every way to contest how it was applied,",
    );
    s.show(
      "two outcome slots appear at the far end of the track (appeal succeeds, appeal fails); the tokens stop mid-track; both slots stay empty",
    );
    const slots = VGroup(
      ...[0, 1].map(() =>
        DashedVMobject(Rectangle({ width: 1.6, height: 0.75 }).setStroke(INK, { width: 2, opacity: 1 }), {
          numDashes: 20,
        }),
      ),
    )
      .arrange(DOWN, { buff: 0.55 })
      .nextTo(lane, RIGHT, { buff: 0.5 });
    const feeds = VGroup(
      ...slots.submobjects.map((sl) => Line(lane.getRight(), sl.getLeft()).setStroke(DIM, { width: 1.5, opacity: 1 })),
    );
    const outcomes = VGroup(
      Text("appeal succeeds", { fontSize: 18, color: DIM }).nextTo(slots.submobjects[0], UP, { buff: 0.1 }),
      Text("appeal fails", { fontSize: 18, color: DIM }).nextTo(slots.submobjects[1], DOWN, { buff: 0.1 }),
    );
    const laneC = lane.getCenter();
    s.play(Create(slots), Create(feeds), FadeIn(outcomes), tokens.animate.moveTo(laneC), {
      runTime: 1.2,
    });
    s.say("are different things.");
    s.show(
      "side by side: the contract route ends at the erased rung, while the court track stays open with tokens inside",
    );
    s.play(zeroLine.animate.setStroke({ width: 6 }), lane.animate.setStroke(ASSET, { width: 3.5, opacity: 1 }), {
      runTime: 0.8,
    });

    s.paragraph({
      sources: ["recap"],
      mechanism:
        "the three questions sit on different parts of the video's core objects: cash and the cushion on the balance sheet, protection in the insurance slot, investors on the claims ladder.",
      labels: ["cash", "equity", "deposits", "shares", "AT1", "Tier 2", "schematic units", "$250,000"],
    });
    s.say("So");
    s.say("cash, solvency and protection are separate questions. Confidence can");
    s.show(
      "the court scene fades; the balance sheet, the insurance slot and the claims ladder return and spread into three equal panels; a balance pours into the slot, teal below the cap line and red above it",
    );
    const courtParts = [
      doc,
      docLabel,
      holders,
      holdersLabel,
      zeroLine,
      lane,
      court,
      tokens,
      slots,
      feeds,
      outcomes,
      rung,
      at1,
    ];
    const sheet = BalanceSheet(
      [row("_loans", 50, ASSET), row("cash", 25, CASH)],
      [row("_deposits", 55, LIAB)], // named once, on the ladder beside it
      {
        unit: 0.055,
        center: [-4.5, -0.5],
        width: 1.8,
        gap: 0.3,
        headers: false,
      },
    );
    const slot = Slot(0, -2.9, 250, 0.0082, { width: 1.6 });
    const slotCap = Text("$250,000", { fontSize: 19, color: EQUITY }).nextTo(slot.capLine(), LEFT, { buff: 0.15 });
    const insured = VGroup(slot.mob(), slotCap);
    const ladder = Ladder(
      [
        ["shares", DIM],
        ["AT1", LIAB],
        ["Tier 2", LIAB],
        ["deposits", LIAB],
      ],
      { width: 2.6, height: 0.75 },
    );
    ladder.moveTo([4.5, -0.6]);
    s.play(
      courtParts.map((m) => FadeOut(m)),
      FadeIn(sheet),
      FadeIn(insured),
      FadeIn(ladder),
      {
        runTime: 0.8,
      },
    );
    s.play(recap([sheet, insured, ladder], {}), { runTime: 0.9 });
    const slotFill = slot.contents([[450, "new"]]);
    s.play(
      slotFill.submobjects.map((part) => GrowFromEdge(part, DOWN)),
      { runTime: 0.9 },
    );
    s.say("drain the cash while the cushion still looks thick, and");
    s.show("the cash slice drains to zero with an equal deposit slab while the cushion keeps its thickness");
    s.play(
      sheet.to({
        assets: [row("_loans", 50, ASSET), row("cash", 0, CASH)],
        liabilities: [row("_deposits", 30, LIAB)],
      }),
      { runTime: 1.4 },
    );
    s.say("a rescue of the bank can still leave its investors with nothing.");
    s.show("the AT1 rung on the ladder empties to a dashed red outline while the rungs around it stay whole");
    const size = ladder.rung(1).submobjects[1].fontSize;
    s.play(ladder.erase(1, "AT1", size), { runTime: 1 });
  },
);
