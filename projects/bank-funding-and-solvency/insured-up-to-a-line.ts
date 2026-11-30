import { m, defineChapter, say, show } from "@beff/aula";

import { kit } from "example-kit";
import { paragraph } from "./paragraph.ts";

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
  rows: () => {
    const schematic = kit.note("schematic units");
    const date = kit.dateTag("March 2023");
    let slotA: ReturnType<typeof kit.Slot>;
    let aLabel: m.Mobject;
    let balance: m.Mobject;
    let slotB: ReturnType<typeof kit.Slot>;
    let bLabel: m.Mobject;
    let c1Label: m.Mobject;
    let c2Label: m.Mobject;
    let fills: m.Mobject[];
    let bar: m.Mobject;
    let tag: m.Mobject;
    let xs: number[];
    let floors: number[];
    let slots: Array<ReturnType<typeof kit.Slot>>;
    let cover: m.Mobject;
    let pieces: m.Mobject;
    let net: m.Mobject;
    let netLabel: m.Mobject;
    let runners: string[];
    let sheet: kit.BalanceSheet;
    let left: number;
    let right: number;
    let frame: m.Mobject;
    let svb: m.Mobject;
    let capLine: m.Mobject;
    let people: [string, m.Mobject][];
    let uninsured: m.Mobject;
    let ties: [string, m.Mobject][];
    let lid: m.Mobject;
    let closed: m.Mobject;
    let axes: m.Mobject;
    let rates: m.Mobject;
    let rateLine: m.Mobject;
    let mgmt: m.Mobject;
    let sups: m.Mobject;
    let barrier: m.Mobject;
    let owners: m.Mobject;
    let others: Array<ReturnType<typeof kit.Slot>>;
    let held: m.Mobject[];

    return [
      paragraph({
        sources: [WIKI, EPISODE_345],
        mechanism: "the $250,000 cap applies per depositor, per bank, per ownership category.",
        labels: ["March 2023", "Bank A", "Bank B", "cat. 1", "cat. 2", "schematic units", "$250,000"],
      }),
      say("In March twenty twenty-three, standard American"),
      show("the date tag sets in the corner", (s) => {
        s.play(m.FadeIn(date), m.FadeIn(schematic), { runTime: 0.8 });
      }),
      say("deposit insurance from the FDIC covered"),
      show("an empty Bank A slot appears with its $250,000 cap line", (s) => {
        slotA = slot(-2.6, 1.6);
        aLabel = m.Text("Bank A", { fontSize: 19, color: kit.INK }).nextTo(slotA, m.DOWN, { buff: 0.12 });
        const capLabel = m
          .Text("$250,000", { fontSize: 19, color: kit.EQUITY })
          .nextTo(slotA.capLine(), m.LEFT, { buff: 0.15 });
        s.play(m.Create(slotA), m.FadeIn(aLabel), m.FadeIn(capLabel), { runTime: 0.9 });
      }),
      say("two hundred and fifty thousand dollars per depositor,"),
      show("a tall balance bar pours into a Bank A slot: below the cap line teal, above it red", (s) => {
        balance = kit.chip(450 * U, kit.LIAB, { width: 1 }).moveTo([-5.6, FLOOR + 225 * U]);
        s.play(m.FadeIn(balance), { runTime: 0.5 });
        const filled = slotA.contents([[450, "new"]]);
        s.play(m.Transform(balance, filled), { runTime: 1.1 });
      }),
      say("per insured bank, per"),
      show("a Bank B slot appears beside it with its own cap line at the same height", (s) => {
        slotB = slot(0.9, 1.6);
        bLabel = m.Text("Bank B", { fontSize: 19, color: kit.INK }).nextTo(slotB, m.DOWN, { buff: 0.12 });
        s.play(m.Create(slotB), m.FadeIn(bLabel), { runTime: 0.8 });
      }),
      say("ownership category."),
      show(
        "in one quick motion, Bank A's slot divides into two side-by-side slots, each with its own full cap line",
        (s) => {
          const [cat1, cat2] = [slot(-3.07, 0.78), slot(-2.13, 0.78)];
          const topY = FLOOR + CAP * U * 1.9 + 0.25;
          c1Label = m.Text("cat. 1", { fontSize: 17, color: kit.DIM }).moveTo([-3.07, topY]);
          c2Label = m.Text("cat. 2", { fontSize: 17, color: kit.DIM }).moveTo([-2.13, topY]);
          s.play(
            m.Transform(slotA, m.VGroup(cat1.mob(), cat2.mob())),
            m.Transform(balance, cat1.contents([[450, "new"]])),
            m.FadeIn(c1Label),
            m.FadeIn(c2Label),
            { runTime: 0.6 },
          );
        },
      ),
      say("Above that line, money was uninsured."),
      show(
        "the category split merges back, and as it completes the red part above Bank A's line deepens once to a solid red",
        (s) => {
          const whole = slot(-2.6, 1.6);
          const refill = whole.contents([[450, "new"]]);
          s.play(m.Transform(slotA, whole), m.Transform(balance, refill), m.FadeOut(c1Label), m.FadeOut(c2Label), {
            runTime: 0.7,
          });
          s.play(balance.submobjects[1].animate.setFill(kit.LOSS, { opacity: 1 }), { runTime: 0.5 });
        },
      ),

      paragraph({
        sources: [WIKI],
        mechanism: "the uninsured part has the reason to leave first.",
        labels: ["depositors", "schematic units", "$250,000"],
      }),
      say("Uninsured balances give large depositors a reason to"),
      show("two more large balances appear in their own slots: each is mostly red above the line", (s) => {
        const slotC = slot(4.4, 1.6);
        fills = [slotB.contents([[550, "new"]]), slotC.contents([[600, "new"]])];
        const deps = m.Text("depositors", { fontSize: 19, color: kit.LIAB }).moveTo([0.9, 2.3]);
        s.play(
          m.FadeOut(date),
          m.FadeOut(aLabel),
          m.FadeOut(bLabel),
          m.Create(slotC),
          fills.map((f) => m.FadeIn(f, { shift: m.mul(m.DOWN, 0.3) })),
          m.FadeIn(deps),
          { runTime: 1 },
        );
      }),
      say("leave first and wait for answers later."),
      show("the red parts lift out of the slots and leave right, while the teal parts below the line stay", (s) => {
        const reds = m.VGroup(balance.submobjects[1], fills[0].submobjects[1], fills[1].submobjects[1]);
        s.play(faded(reds, m.add(m.mul(m.RIGHT, 1.2), m.mul(m.UP, 0.8))), { runTime: 1.4 });
        s.remove(reds);
      }),

      paragraph({
        sources: [EPISODE_345_TRANSCRIPT, EPISODE_345],
        mechanism: "The host's bank advertised much higher coverage by spreading one balance across many banks.",
        labels: ["Host's bank", "$5 million", "network", "schematic units", "$250,000"],
      }),
      say("The host described"),
      say("a bank he uses raising the coverage it advertised,"),
      show('one large balance bar stands at the left, tagged "Host\'s bank", over one slot tagged $250,000', (s) => {
        s.fadeAll({ keep: [schematic] });
        bar = kit.chip(5, kit.LIAB, { width: 0.9, opacity: 0.6 }).moveTo([-5.9, -0.4]);
        tag = m.Text("Host's bank", { fontSize: 19, color: kit.LIAB }).nextTo(bar, m.UP, { buff: 0.15 });
        const [gu, gcap] = [0.001, 250];
        xs = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => -4.3 + 1.1 * i);
        floors = [-2.4, 0.3];
        slots = floors.flatMap((f) => xs.map((x) => kit.Slot(x, f, gcap, gu, { width: 0.66, depth: 0.6 })));
        for (const sl of slots) {
          sl.capLine().setOpacity(0);
        }
        cover = m.Text("$250,000", { fontSize: 20, color: kit.EQUITY, weight: m.BOLD }).nextTo(slots[0], m.RIGHT, {
          buff: 0.25,
        });
        s.play(m.FadeIn(bar), m.FadeIn(tag), m.Create(slots[0]), m.FadeIn(cover), { runTime: 0.9 });
      }),
      say("from two hundred and fifty thousand to five million dollars per account, by"),
      show(
        "the balance splits into pieces that fill a grid of twenty small slots, one by one, as the coverage tag climbs from $250,000 to $5 million",
        (s) => {
          pieces = m
            .VGroup(...Array.from({ length: 20 }, () => kit.chip(0.25, kit.LIAB, { width: 0.9, opacity: 0.6 })))
            .arrange(m.UP, { buff: 0 })
            .moveTo(bar);
          const landed = slots.map((sl) =>
            kit.chip(0.22, kit.LIAB, { width: 0.5, opacity: 0.6 }).moveTo([sl.x0(), sl.floor() + 0.12]),
          );
          // The bar itself breaks into the pieces (same footprint) and empties into the slots.
          s.remove(bar);
          s.add(pieces);
          const tagSpot: m.Point = [xs[0] - 0.33, floors[1] + 1.35];
          s.play(
            slots.slice(1).map((sl) => m.Create(sl)),
            m.LaggedStart(...pieces.submobjects.map((p, i) => m.Transform(p, landed[i])), { lagRatio: 0.04 }),
            m.Transform(
              cover,
              m.Text("$5 million", { fontSize: 20, color: kit.EQUITY, weight: m.BOLD }).moveTo([4.6, 2.35]),
            ),
            tag.animate.moveTo(tagSpot, { alignedEdge: m.LEFT }),
            { runTime: 1.4 },
          );
        },
      ),
      say("spreading deposits across a network of banks."),
      show("thin lines join the twenty slots into one network", (s) => {
        // One outline around the whole grid: every slot is inside the network.
        net = m
          .RoundedRectangle({
            width: xs[9] - xs[0] + 1.1,
            height: floors[1] - floors[0] + 0.6 + 0.5,
            cornerRadius: 0.2,
          })
          .setStroke(kit.DIM, { width: 1.5, opacity: 1 })
          .moveTo([(xs[0] + xs[9]) / 2, (floors[0] + floors[1] + 0.6) / 2]);
        netLabel = m
          .Text("network", { fontSize: 18, color: kit.DIM })
          .nextTo(net, m.UP, { buff: 0.1 })
          .alignTo(net, m.RIGHT);
        s.play(m.Create(net), m.FadeIn(netLabel), { runTime: 1.2 });
      }),

      paragraph({
        sources: [EPISODE_345, WIKI],
        mechanism: "the network spreads the money; each bank's limit stays where it was.",
        labels: ["Host's bank", "$5 million", "schematic units", "$250,000"],
      }),
      say("The FDIC describes these networks more narrowly. They"),
      say("split one large balance into pieces at many banks,"),
      show("the twenty pieces settle, one in each slot", (s) => {
        s.play(m.FadeOut(net), m.FadeOut(netLabel), { runTime: 1 });
      }),
      say("each under that bank's own limit. The money is spread;"),
      show("every slot's own cap line shows, each piece sitting just under it, teal", (s) => {
        s.play(
          slots.map((sl) => sl.capLine().animate.setOpacity(1)),
          pieces.animate.setColor(kit.ASSET),
          { runTime: 1 },
        );
      }),
      say("no bank's limit rises."),
      show("a level line across all twenty cap lines stays flat as the network lines fade", (s) => {
        const levels = m.VGroup(
          ...floors.map((f) =>
            m.DashedLine([xs[0] - 0.5, f + 0.25], [xs[9] + 0.5, f + 0.25], { numDashes: 109 }).setStroke(kit.EQUITY, {
              width: 2,
              opacity: 1,
            }),
          ),
        );
        s.play(m.Create(levels), { runTime: 1.2 });
      }),

      paragraph({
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
      }),
      say("Silicon Valley Bank showed what the line meant in a run."),
      show(
        "SVB's balance sheet builds: an assets block and a thin cash slice; deposit slabs, each red above the cap line, roped to depositor figures at the right",
        (s) => {
          runners = ["_u4", "_u3", "_u2"];
          sheet = kit.BalanceSheet(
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
          [left, right] = [sheet.x("a"), sheet.x("l")];
          const w = sheet.colW() / 2;
          frame = m
            .RoundedRectangle({ width: 5.6, height: 5.4, cornerRadius: 0.15 })
            .setStroke(kit.FAINT, { width: 2, opacity: 1 })
            .moveTo([(left + right) / 2, -0.4]);
          svb = m
            .Text("SVB", { fontSize: 22, color: kit.INK, weight: m.BOLD })
            .nextTo(frame, m.UP, { buff: 0.08 })
            .alignTo(frame, m.LEFT)
            .shift(m.mul(m.RIGHT, 0.2));
          const capY = sheet.span("deposits")[1];
          capLine = m.Line([right - w - 0.15, capY], [right + w + 0.15, capY]).setStroke(kit.EQUITY, {
            width: 3,
            opacity: 1,
          });
          people = ["_u1", "_u2", "_u3", "_u4"].map((key, i): [string, m.Mobject] => {
            const n = i + 1;
            const f = kit
              .figure({ color: kit.LIAB, scale: 0.9 })
              .moveTo([right + w + 1.1 + (n % 2) * 0.9, sheet.point(key, m.ORIGIN)[1]]);
            return [key, f];
          });
          uninsured = m
            .Text("uninsured", { fontSize: 19, color: kit.LOSS })
            .nextTo(people[0][1], m.RIGHT, { buff: 0.2 });
          s.fadeAll({ keep: [schematic] });
          ties = people.map(([key, f]): [string, m.Mobject] => {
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
          s.play(m.FadeIn(sheet), m.Create(frame), m.FadeIn(svb), { runTime: 0.8 });
          s.play(
            m.Create(capLine),
            m.FadeIn(uninsured),
            people.map(([, f]) => m.FadeIn(f)),
            ties.map(([, t]) => m.Create(t)),
            { runTime: 0.8 },
          );
        },
      ),
      say("Its uninsured depositors ran, its cash drained, and"),
      show(
        "the figures pull the red slabs away; the cash slice drains by the same amounts; the cushion keeps its thickness",
        (s) => {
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
          s.play(anims, { runTime: 1.3 });
          s.remove(gone);
          for (const mo of carriers) {
            s.remove(mo);
          }
        },
      ),
      say("regulators closed it on the tenth of March. A Federal Reserve review later named"),
      show(
        "a violet regulator box draws a bar across the top of both columns, shutting the bank; a March 10 tag",
        (s) => {
          sheet.block("cash").submobjects[2].setOpacity(0); // the emptied slice's name goes with it
          // The regulators' bar is drawn from their box across both columns, just above
          // them: a lid shutting the bank.
          const lidY = sheet.top("l") + 0.3;
          lid = m
            .Rectangle({ width: right - left + sheet.colW() + 0.4, height: 0.26 })
            .setStroke(kit.VIOLET, { width: 4, opacity: 1 })
            .setFill(kit.VIOLET, { opacity: 0.7 })
            .moveTo([(left + right) / 2, lidY]);
          const regulators = kit.actor("regulators", kit.VIOLET, null, 18).nextTo(lid, m.RIGHT, { buff: 0.15 });
          closed = kit.dateTag("March 10");
          s.play(m.FadeIn(regulators), m.FadeIn(closed), { runTime: 0.6 });
          s.play(m.GrowFromEdge(lid, m.RIGHT), { runTime: 1.1 });
          s.play(m.FadeOut(regulators), { runTime: 0.5 });
        },
      ),
      say("interest-rate and liquidity risks, and"),
      show("an April 2023 tag; a small rate line climbs beside the bank, next to its emptied cash slice", (s) => {
        const ax0: m.Point = [-6.3, 0.2];
        axes = m.VGroup(
          m.Line(ax0, m.add(ax0, m.mul(m.RIGHT, 1.4))).setStroke(kit.DIM, { width: 2, opacity: 1 }),
          m.Line(ax0, m.add(ax0, m.mul(m.UP, 1.5))).setStroke(kit.DIM, { width: 2, opacity: 1 }),
        );
        rates = m.Text("rates", { fontSize: 17, color: kit.LIAB }).nextTo(axes, m.DOWN, { buff: 0.12 });
        const rate = m.ValueTracker(0.2);
        const tracked = rate;
        rateLine = m.alwaysRedraw(() =>
          m.Line([ax0[0] + 0.05, ax0[1] + 0.2], [ax0[0] + 1.35, ax0[1] + tracked.getValue()]).setStroke(kit.LIAB, {
            width: 4,
            opacity: 1,
          }),
        );
        const review = kit.dateTag("April 2023");
        s.play(m.Transform(closed, review), m.FadeOut(uninsured), m.FadeIn(axes), m.FadeIn(rates), m.FadeIn(rateLine), {
          runTime: 0.6,
        });
        s.play(rate.animate.setValue(1.4), { runTime: 1.2 });
      }),
      say("failures by management and supervisors."),
      show(
        "a violet management box inside the bank and a supervisors box outside it appear; nothing passes from either to the bank",
        (s) => {
          mgmt = kit.actor("management", kit.VIOLET, null, 17).moveTo([left, frame.top() - 1]);
          sups = kit.actor("supervisors", kit.VIOLET, null, 17).moveTo([4.6, 1.3]);
          s.play(m.FadeIn(mgmt), m.FadeIn(sups), { runTime: 0.8 });
        },
      ),

      paragraph({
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
      }),
      say("On the twelfth of March, the authorities announced that"),
      show("the management and supervisors boxes and the rate line retire; a March 12 tag replaces April 2023", (s) => {
        const twelfth = kit.dateTag("March 12");
        s.play(
          m.FadeOut(mgmt),
          m.FadeOut(sups),
          m.FadeOut(axes),
          m.FadeOut(rates),
          m.FadeOut(rateLine),
          m.FadeOut(lid),
          m.Transform(closed, twelfth),
          { runTime: 0.8 },
        );
      }),
      say("all of its depositors would be protected, above the line as well."),
      show(
        "a green barrier rises over the deposit slabs still on the sheet, past the cap line; their red tops turn teal",
        (s) => {
          const base = sheet.base();
          const depTop = base + sheet.total("l") * UNIT;
          barrier = m
            .Rectangle({ width: sheet.colW() + 0.3, height: 0.05 })
            .setStroke(kit.ASSET, { width: 5, opacity: 1 })
            .setFill(kit.ASSET, { opacity: 0.1 })
            .moveTo([right, base]);
          const full = barrier
            .copy()
            .stretchToFitHeight(depTop - base + 0.1, { aboutEdge: m.ORIGIN })
            .moveTo([right, (depTop + base) / 2 + 0.05]);
          const teal = sheet.rows("l").map((r) => (r.color === kit.LOSS ? { ...r, color: kit.ASSET } : r));
          s.play(m.FadeIn(barrier), { runTime: 0.3 });
          const [u1, u1Tie] = [people[0][1], ties[0][1]];
          s.play(
            m.Transform(barrier, full),
            sheet.to({ liabilities: teal }),
            m.FadeOut(u1),
            u1Tie.animate.setOpacity(0),
            {
              runTime: 1.6,
            },
          );
          s.remove(u1);
          s.remove(u1Tie);
        },
      ),
      say("Its shareholders were excluded."),
      show(
        "the barrier stops at the top of the deposits; the shareholders' cushion stays outside it, unchanged and unprotected",
        (s) => {
          // Above the equity slab, inside the SVB frame: beside it, the frame edge cut the word.
          owners = m.Text("shareholders", { fontSize: 19, color: kit.EQUITY }).nextTo(sheet.block("equity"), m.UP, {
            buff: 0.15,
          });
          s.play(m.FadeIn(owners), { runTime: 0.8 });
        },
      ),

      paragraph({
        sources: [WIKI],
        mechanism: "the rescue covered one bank; other banks still have the same cap line.",
        labels: ["SVB", "other banks", "schematic units", "assets", "deposits", "equity", "shareholders", "$250,000"],
      }),
      say("That rescue covered one failed bank. It did not create an ordinary right to"),
      show("SVB slides left; three other bank slots appear with their cap lines at $250,000", (s) => {
        const svbGroup = m.VGroup(sheet.mob(), frame, svb, barrier, capLine, owners);
        others = [2.6, 4.1, 5.6].map((x) => kit.Slot(x, -2.8, 250, 0.006, { width: 1 }));
        held = others.map((o, i) => o.contents([[[180, 200, 160][i], "new"]]));
        const othersLabel = m.Text("other banks", { fontSize: 19, color: kit.INK }).moveTo([4.1, -3.25]);
        const cap3 = m
          .Text("$250,000", { fontSize: 17, color: kit.EQUITY })
          .nextTo(others[0].capLine(), m.LEFT, { buff: 0.12 });
        s.play(svbGroup.animate.shift(m.mul(m.LEFT, 2.5)), m.FadeOut(closed), { runTime: 0.9 });
        s.play(
          others.map((o) => m.Create(o)),
          held.map((h) => m.FadeIn(h)),
          m.FadeIn(othersLabel),
          m.FadeIn(cap3),
          {
            runTime: 1,
          },
        );
      }),
      say("unlimited insurance anywhere else."),
      show("a new deposit lands in one of the other slots; the part above its line stays red, with no barrier", (s) => {
        const newDeposit = kit.chip(150 * 0.006, kit.LIAB, { width: 0.8 }).moveTo([4.1, 1.6]);
        s.play(m.FadeIn(newDeposit), { runTime: 0.4 });
        s.play(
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
      }),
    ];
  },
});
