import { m, defineChapter, say, show } from "@beff/aula";

import { kit } from "example-kit";
import { paragraph } from "./paragraph.ts";

const EPISODE_346 =
  "library/rompiendo-la-banca/2023-03-26-episodio-346-es-el-primer-mundo-no-me-van-a-cagar/summary-en.md";
const EPISODE_346_TRANSCRIPT =
  "library/rompiendo-la-banca/2023-03-26-episodio-346-es-el-primer-mundo-no-me-van-a-cagar/transcript.md";
const WIKI = "wiki/rompiendo/bank-funding-and-solvency.md";

const fadedShift = (mo: m.Mobject, v: m.Point) => mo.animate.shift(v).setOpacity(0);

export default defineChapter({
  heading: "The contract and the court",
  metaphor:
    "the erased AT1 rung with its contract sheet on the left, and two routes away from it: the contract route, which ends at the erased rung, and a separate court track with appeal tokens and two empty outcome slots.",
  rows: () => {
    // The erased AT1 rung stays erased while a separate court track runs beside it:
    // appeals enter, and their outcome stays open. Then the recap: the balance sheet, the
    // insured slot and the claims ladder each replay their key motion.

    const schematic = kit.note("schematic units");
    const rung = kit.erased(m.Rectangle({ width: 2.4, height: 0.75 }).moveTo([-4.8, -1.2]));
    const at1 = m.Text("AT1", { fontSize: 20, color: kit.LOSS }).nextTo(rung, m.DOWN, { buff: 0.12 });
    const doc = kit.document(kit.VIOLET, 0.5, 0.62).scale(1.5).moveTo([-4.8, 0.35]);
    const docLabel = m.Text("prospectus", { fontSize: 19, color: kit.VIOLET }).nextTo(doc, m.LEFT, { buff: 0.2 });
    const holders = m
      .VGroup(...[0, 1, 2].map(() => kit.figure({ color: kit.INK })))
      .arrange(m.RIGHT, { buff: 0.2 })
      .moveTo([-4.8, 2.15]);
    const holdersLabel = m.Text("holders", { fontSize: 19, color: kit.INK }).nextTo(holders, m.RIGHT, { buff: 0.2 });
    let zeroLine: m.Mobject;
    let lane: m.Mobject;
    let court: m.Mobject;
    let entry: m.Point;
    let gate: m.Mobject;
    let gateTag: m.Mobject;
    let smallCourt: m.Mobject;
    let holdouts: m.Mobject;
    let holdoutsLabel: m.Mobject;
    let finma: m.Mobject;
    let push: m.Mobject;
    let tokens: m.Mobject;
    let may: m.Mobject;
    let count: m.Mobject;
    let slots: m.Mobject;
    let feeds: m.Mobject;
    let outcomes: m.Mobject;
    let sheet: kit.BalanceSheet;
    let ladder: ReturnType<typeof kit.Ladder>;

    return [
      paragraph({
        sources: [EPISODE_346, EPISODE_346_TRANSCRIPT],
        mechanism:
          "The host read the clause as closing every route: the bonds go to zero and holders cannot sue, unlike Argentine holdouts.",
        labels: ["AT1", "prospectus", "holders", "court", "Host's view", "holdouts", "schematic units"],
      }),
      say("The host's lesson was to"),
      say("read the prospectus before buying. In his account, holders had accepted a contingency clause that could"),
      show("a prospectus sheet unfolds above the erased AT1 rung; holder figures appear above it", (s) => {
        s.play(m.FadeIn(rung), m.FadeIn(at1), m.FadeIn(schematic), { runTime: 0.6 });
        s.play(m.FadeIn(doc, { scale: 0.3 }), m.FadeIn(docLabel), m.FadeIn(holders), m.FadeIn(holdersLabel), {
          runTime: 1,
        });
      }),
      say("send the bonds to zero, and had"),
      show("a line from the prospectus runs down into the erased rung", (s) => {
        zeroLine = m.Line(doc.getBottom(), rung.getTop()).setStroke(kit.LOSS, { width: 3, opacity: 1 });
        s.play(m.Create(zeroLine), { runTime: 0.9 });
      }),
      say("agreed not to litigate, unlike"),
      show('a court track appears to the right; a gate tagged "Host\'s view" closes across its entrance', (s) => {
        lane = m
          .RoundedRectangle({ width: 5.8, height: 0.9, cornerRadius: 0.35 })
          .setStroke(kit.INK, { width: 2.5, opacity: 1 })
          .moveTo([0.3, -1.2]);
        court = m
          .Text("court", { fontSize: 19, color: kit.INK })
          .nextTo(lane, m.DOWN, { buff: 0.12 })
          .alignTo(lane, m.RIGHT);
        entry = m.add(lane.getLeft(), m.mul(m.RIGHT, 0.25));
        gate = m
          .Line(m.add(entry, m.mul(m.UP, 0.6)), m.add(entry, m.mul(m.DOWN, 0.6)))
          .setStroke(kit.EQUITY, { width: 7, opacity: 1 });
        gateTag = m.Text("Host's view", { fontSize: 18, color: kit.EQUITY }).nextTo(gate, m.UP, { buff: 0.12 });
        s.play(m.Create(lane), m.FadeIn(court), { runTime: 0.7 });
        s.play(m.Create(gate), m.FadeIn(gateTag), { runTime: 0.7 });
      }),
      say("the Argentine bondholders who held out and sued."),
      show("on the far side, a separate group of figures walks into a small court box of their own", (s) => {
        smallCourt = m
          .RoundedRectangle({ width: 2, height: 1, cornerRadius: 0.2 })
          .setStroke(kit.INK, { width: 2.5, opacity: 1 })
          .moveTo([5.2, 1.6]);
        holdouts = m
          .VGroup(...[0, 1, 2].map(() => kit.figure({ color: kit.INK, scale: 0.8 })))
          .arrange(m.RIGHT, { buff: 0.12 })
          .moveTo([2, 1.6]);
        holdoutsLabel = m.Text("holdouts", { fontSize: 18, color: kit.INK }).nextTo(holdouts, m.DOWN, { buff: 0.12 });
        s.play(m.Create(smallCourt), m.FadeIn(holdouts), m.FadeIn(holdoutsLabel), { runTime: 0.6 });
        const [courtSpot, courtC] = [smallCourt.getCenter(), smallCourt];
        s.play(holdouts.animate.moveTo(courtSpot), holdoutsLabel.animate.nextTo(courtC, m.DOWN, { buff: 0.12 }), {
          runTime: 0.7,
        });
      }),

      paragraph({
        sources: [EPISODE_346, WIKI],
        mechanism:
          "the clause did exist and was applied, but the court route was open: about 230 appeals were recorded.",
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
      }),
      say("The clause was real: FINMA invoked it. But the claim that holders"),
      show("a violet FINMA arrow runs along the prospectus line into the erased rung", (s) => {
        finma = kit.actor("FINMA", kit.VIOLET, null, 19).moveTo([-2.9, 1]);
        s.play(m.FadeIn(finma), { runTime: 0.5 });
        push = kit.houseArrow(
          m.add(finma.getBottom(), m.mul(m.LEFT, 0.2)),
          m.add(rung.getCriticalPoint(m.UR), m.mul(m.LEFT, 0.15)),
          kit.VIOLET,
          5,
        );
        s.play(m.Create(push), { runTime: 0.8 });
      }),
      say("could not go to court was too categorical. In May twenty twenty-three,"),
      show(
        "the holdouts' side panel fades; appeal tokens leave the holders toward the gate, and as the first one approaches, the \"Host's view\" tag lifts off the gate and the gate opens",
        (s) => {
          // The host's gate lifts away with its tag before any appeal passes beneath.
          const lifted = m.VGroup(gate, gateTag);
          s.play(
            m.FadeOut(holdouts),
            m.FadeOut(holdoutsLabel),
            m.FadeOut(smallCourt),
            fadedShift(lifted, m.mul(m.UP, 1.2)),
            {
              runTime: 0.8,
            },
          );
          s.remove(lifted);
          tokens = m.VGroup(
            ...[0, 1, 2].map(() =>
              m
                .RoundedRectangle({ width: 0.32, height: 0.32, cornerRadius: 0.1 })
                .setStroke(kit.VIOLET, { width: 0, opacity: 1 })
                .setFill(kit.VIOLET, { opacity: 0.95 }),
            ),
          );
          const holderList = holders.submobjects;
          tokens.submobjects.forEach((t, i) => {
            if (i < holderList.length) {
              t.moveTo(m.add(holderList[i].getBottom(), m.mul(m.DOWN, 0.25)));
            }
          });
          // Tokens queue above the court entrance, routed over FINMA rather than through it.
          const waiting = [0, 1, 2].map((i) => m.add(m.add(entry, m.mul(m.RIGHT, 0.45 * i)), m.mul(m.UP, 0.85)));
          s.play(m.FadeIn(tokens), { runTime: 0.4 });
          s.play(
            tokens.submobjects.map((t, i) => kit.travel(t, [t.getCenter(), [waiting[i][0], t.getY()], waiting[i]])),
            { runTime: 1.3 },
          );
        },
      ),
      say("a court recorded about two hundred and thirty appeals from investors."),
      show("the tokens roll into the court track; a May 2023 tag and a 230 count", (s) => {
        const inside = [0, 1, 2].map((i) => m.add(lane.getLeft(), m.mul(m.RIGHT, 0.9 + 0.5 * i)));
        may = kit.dateTag("May 2023");
        count = m.Text("230 appeals", { fontSize: 19, color: kit.VIOLET }).nextTo(lane, m.DOWN, { buff: 0.12 });
        s.play(
          tokens.submobjects.map((t, i) => t.animate.moveTo(inside[i])),
          m.FadeIn(may),
          m.FadeIn(count),
          { runTime: 1 },
        );
      }),

      paragraph({
        sources: [WIKI],
        mechanism: "filing appeals proves the route is open, not that it will succeed; the two outcomes stay empty.",
        labels: ["AT1", "court", "appeal succeeds", "appeal fails", "schematic units", "prospectus", "holders"],
      }),
      say("Those appeals showed only that"),
      say("the door was open. They established"),
      show("the court track's entrance stays clear, tokens inside", (s) => {
        s.play(
          m.FadeOut(finma),
          m.FadeOut(push),
          m.FadeOut(may),
          m.FadeOut(count),
          tokens.animate.shift(m.mul(m.RIGHT, 0.6)),
          {
            runTime: 0.9,
          },
        );
      }),
      say(
        "neither that the investors would win, nor that the write-down was unlawful. Accepting a loss clause, and losing every way to contest how it was applied,",
      ),
      show(
        "two outcome slots appear at the far end of the track (appeal succeeds, appeal fails); the tokens stop mid-track; both slots stay empty",
        (s) => {
          slots = m
            .VGroup(
              ...[0, 1].map(() =>
                m.DashedVMobject(
                  m.Rectangle({ width: 1.6, height: 0.75 }).setStroke(kit.INK, { width: 2, opacity: 1 }),
                  {
                    numDashes: 20,
                  },
                ),
              ),
            )
            .arrange(m.DOWN, { buff: 0.55 })
            .nextTo(lane, m.RIGHT, { buff: 0.5 });
          feeds = m.VGroup(
            ...slots.submobjects.map((sl) =>
              m.Line(lane.getRight(), sl.getLeft()).setStroke(kit.DIM, { width: 1.5, opacity: 1 }),
            ),
          );
          outcomes = m.VGroup(
            m
              .Text("appeal succeeds", { fontSize: 18, color: kit.DIM })
              .nextTo(slots.submobjects[0], m.UP, { buff: 0.1 }),
            m
              .Text("appeal fails", { fontSize: 18, color: kit.DIM })
              .nextTo(slots.submobjects[1], m.DOWN, { buff: 0.1 }),
          );
          const laneC = lane.getCenter();
          s.play(m.Create(slots), m.Create(feeds), m.FadeIn(outcomes), tokens.animate.moveTo(laneC), {
            runTime: 1.2,
          });
        },
      ),
      say("are different things."),
      show(
        "side by side: the contract route ends at the erased rung, while the court track stays open with tokens inside",
        (s) => {
          s.play(
            zeroLine.animate.setStroke({ width: 6 }),
            lane.animate.setStroke(kit.ASSET, { width: 3.5, opacity: 1 }),
            {
              runTime: 0.8,
            },
          );
        },
      ),

      paragraph({
        sources: ["recap"],
        mechanism:
          "the three questions sit on different parts of the video's core objects: cash and the cushion on the balance sheet, protection in the insurance slot, investors on the claims ladder.",
        labels: ["cash", "equity", "deposits", "shares", "AT1", "Tier 2", "schematic units", "$250,000"],
      }),
      say("So"),
      say("cash, solvency and protection are separate questions. Confidence can"),
      show(
        "the court chapter fades; the balance sheet, the insurance slot and the claims ladder return and spread into three equal panels; a balance pours into the slot, teal below the cap line and red above it",
        (s) => {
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
          sheet = kit.BalanceSheet(
            [kit.row("_loans", 50, kit.ASSET), kit.row("cash", 25, kit.CASH)],
            [kit.row("_deposits", 55, kit.LIAB)], // named once, on the ladder beside it
            {
              unit: 0.055,
              center: [-4.5, -0.5],
              width: 1.8,
              gap: 0.3,
              headers: false,
            },
          );
          const slot = kit.Slot(0, -2.9, 250, 0.0082, { width: 1.6 });
          const slotCap = m
            .Text("$250,000", { fontSize: 19, color: kit.EQUITY })
            .nextTo(slot.capLine(), m.LEFT, { buff: 0.15 });
          const insured = m.VGroup(slot.mob(), slotCap);
          ladder = kit.Ladder(
            [
              ["shares", kit.DIM],
              ["AT1", kit.LIAB],
              ["Tier 2", kit.LIAB],
              ["deposits", kit.LIAB],
            ],
            { width: 2.6, height: 0.75 },
          );
          ladder.moveTo([4.5, -0.6]);
          s.play(
            courtParts.map((mo) => m.FadeOut(mo)),
            m.FadeIn(sheet),
            m.FadeIn(insured),
            m.FadeIn(ladder),
            {
              runTime: 0.8,
            },
          );
          s.play(kit.recap([sheet, insured, ladder], {}), { runTime: 0.9 });
          const slotFill = slot.contents([[450, "new"]]);
          s.play(
            slotFill.submobjects.map((part) => m.GrowFromEdge(part, m.DOWN)),
            { runTime: 0.9 },
          );
        },
      ),
      say("drain the cash while the cushion still looks thick, and"),
      show("the cash slice drains to zero with an equal deposit slab while the cushion keeps its thickness", (s) => {
        s.play(
          sheet.to({
            assets: [kit.row("_loans", 50, kit.ASSET), kit.row("cash", 0, kit.CASH)],
            liabilities: [kit.row("_deposits", 30, kit.LIAB)],
          }),
          { runTime: 1.4 },
        );
      }),
      say("a rescue of the bank can still leave its investors with nothing."),
      show("the AT1 rung on the ladder empties to a dashed red outline while the rungs around it stay whole", (s) => {
        const size = ladder.rung(1).submobjects[1].fontSize;
        s.play(ladder.erase(1, "AT1", size), { runTime: 1 });
      }),
    ];
  },
});
