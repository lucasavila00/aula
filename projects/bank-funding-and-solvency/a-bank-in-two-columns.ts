import { m, defineChapter, say, show } from "@beff/aula";

import { kit } from "example-kit";
import { paragraph } from "./paragraph.ts";

const WIKI = "wiki/rompiendo/bank-funding-and-solvency.md";
const EPISODE_346 =
  "library/rompiendo-la-banca/2023-03-26-episodio-346-es-el-primer-mundo-no-me-van-a-cagar/summary-en.md";

// Every balance sheet obeys the accounting rule: cash out removes an equal liability,
// cash in adds one, and equity (derived by `BalanceSheet`) moves only with losses.

const UNIT = 0.062;

const slideOff = (mob: m.Mobject) => mob.animate.shift(m.mul(m.LEFT, 2.8)).setOpacity(0);

const reveal = (mob: m.Mobject) => mob.animate.setOpacity(1);

export default defineChapter({
  heading: "A bank in two columns",
  metaphor:
    "the bank as a balance sheet — loans with a cash slice on top at the left, deposits and the gold equity cushion at the right — with a funding pipe into the deposits and payments leaving from the cash slice.",
  rows: () => {
    const ASSETS0 = [kit.row("loans", 55, kit.ASSET), kit.row("cash", 12, kit.CASH)];
    const LIAB0 = [kit.row("deposits", 52, kit.LIAB)];
    const DEPOSITED = [kit.row("loans", 55, kit.ASSET), kit.row("cash", 27, kit.CASH)];
    const DEPOSITS = [kit.row("deposits", 67, kit.LIAB)];
    const HOLED = [kit.row("loans", 30, kit.ASSET), kit.row("cash", 27, kit.CASH)];

    const sheet = kit.BalanceSheet([], [], {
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
    const schematic = kit.note("schematic units");
    let customers: m.Mobject;
    let custLabel: m.Mobject;
    let ties: m.Mobject;
    let gap: m.Mobject;
    let old: m.Mobject;
    let plus: m.Mobject;
    let depY: number;
    let fund: m.Mobject;
    let fundLabel: m.Mobject;
    let inflow: kit.StreamComponent;
    let interestLine: m.Mobject;
    let interest: kit.StreamComponent;
    let intLabel: m.Mobject;
    let qY: number;
    let queue: m.Mobject;
    let due: m.Mobject;
    let paid: m.Mobject;
    let unpaid: m.Mobject;
    let locks: m.Mobject;
    let held: m.Mobject;
    let bite: (oldLoans: number, newLoans: number) => m.Mobject;

    return [
      paragraph({
        sources: [WIKI],
        mechanism: "what a bank owns stands on the left, what it owes on the right.",
        labels: ["loans", "cash", "deposits", "customers", "schematic units"],
      }),
      say("Picture a bank as two columns. On the left, what it owns:"),
      show("an empty floor line appears with two column outlines on it", (s) => {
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
        s.play(floor.animate.setStroke({ opacity: 1 }), rise, m.FadeIn(schematic), { runTime: 1.2 });
      }),
      say("mostly loans, with a slice of cash on top. On the right, what it owes:"),
      show("the left column fills: a tall loans block, then a thin cash slice settles on top", (s) => {
        s.play(reveal(sheet.block("loans").submobjects[2]), reveal(sheet.block("cash").submobjects[2]), {
          runTime: 0.8,
        });
      }),
      say("deposits, money it must repay to its customers."),
      show(
        "the right column fills with a deposits block, shorter than the left; thin lines run from it to three customer figures",
        (s) => {
          customers = m
            .VGroup(...[0, 1, 2].map(() => kit.figure({ color: kit.LIAB, scale: 1.1 })))
            .arrange(m.DOWN, { buff: 0.45 })
            .moveTo([right + 3.4, base + 1.6]);
          custLabel = m.Text("customers", { fontSize: 19, color: kit.LIAB }).nextTo(customers, m.RIGHT, { buff: 0.25 });
          s.play(reveal(sheet.block("deposits").submobjects[2]), { runTime: 0.8 });
          ties = m.VGroup(
            ...customers.submobjects.map((item) =>
              m
                .Line([right + w, base + 1.6], m.add(item.getLeft(), m.mul(m.LEFT, 0.08)))
                .setStroke(kit.LIAB, { width: 1.5, opacity: 1 }),
            ),
          );
          s.play(m.FadeIn(customers), m.Create(ties), m.FadeIn(custLabel), { runTime: 0.7 });
        },
      ),

      paragraph({
        sources: [WIKI, EPISODE_346],
        mechanism: "equity is the difference between the columns, a cushion for losses.",
        labels: ["loans", "cash", "deposits", "equity", "schematic units", "customers"],
      }),
      say("The gap at the top of the right-hand column is equity. It is simply"),
      show(
        "a dashed outline traces the empty space between the top of deposits and the height of the left column",
        (s) => {
          gap = kit.ruler(sheet.span("equity")[0], sheet.top("a"), right + w + 0.35, kit.INK, 0.14);
          s.play(m.Create(gap), { runTime: 1 });
        },
      ),
      say("what the bank owns minus what it owes: the cushion that absorbs losses."),
      show("the outlined gap fills gold as the equity cushion, exactly closing the difference", (s) => {
        s.play(sheet.to({ equityStyle: "solid" }), m.FadeOut(gap), { runTime: 1 });
        old = sheet.cushionRuler(0.35, kit.EQUITY);
      }),

      paragraph({
        sources: [WIKI],
        mechanism: "a deposit adds the same amount to cash and to what is owed, so equity does not move.",
        labels: ["loans", "cash", "deposits", "equity", "+15", "schematic units", "customers"],
      }),
      say("When a customer deposits fifteen,"),
      show("a +15 chunk leaves a customer figure and travels to the bank", (s) => {
        const first = customers.submobjects[0];
        plus = kit.chip(15 * UNIT, kit.CASH, { width: 0.9, label: "+15", size: 20 }).moveTo(first.getCenter());
        const aboveCash: m.Point = [left, sheet.top("a") + 0.6];
        s.play(kit.travel(plus, [first.getCenter(), [right, sheet.top("l") + 0.9], aboveCash]), { runTime: 1.2 });
      }),
      say("cash grows by fifteen,"),
      show("the chunk lands on the cash slice, which grows by 15", (s) => {
        // The chip splits: half lands on cash, its twin joins the deposits, in one move.
        const twin = plus.submobjects[0].copy();
        s.add(twin);
        const cashLanding: m.Point = [left, sheet.top("a") + (15 * UNIT) / 2];
        const depositLanding: m.Point = [right, sheet.span("deposits")[1] + (15 * UNIT) / 2];
        s.play(
          plus.animate.moveTo(cashLanding).setOpacity(0),
          twin.animate
            .moveTo(depositLanding)
            .setFill(kit.LIAB, { opacity: 0 })
            .setStroke(kit.LIAB, { width: 2, opacity: 0 }),
          sheet.to({ assets: DEPOSITED, liabilities: DEPOSITS }),
          { runTime: 1.6 },
        );
        s.remove(plus);
        s.remove(twin);
      }),
      say("and so does what the bank owes. Both columns rise together."),
      show("a matching +15 slab joins the deposits block, lifting the cushion without resizing it", () => {}),
      say("The cushion stays exactly the same."),
      show("a ruler cut to the cushion's old height slides up beside it and matches it exactly", (s) => {
        const nw = sheet.cushionRuler(0.35, kit.EQUITY);
        s.play(m.FadeIn(old), { runTime: 0.4 });
        s.play(m.Transform(old, nw), { runTime: 1 });
      }),

      paragraph({
        sources: [WIKI],
        mechanism: "funding pressure acts on the inflow: less comes in, and keeping it costs more, paid out of cash.",
        labels: ["loans", "cash", "deposits", "equity", "funding", "interest", "schematic units"],
      }),
      say("That leaves"),
      say("three different kinds of trouble."),
      show(
        "the cushion's ruler fades; a funding pipe from the right connects to the deposits block and dots flow in",
        (s) => {
          const [d0, d1] = sheet.span("deposits");
          depY = (d0 + d1) / 2;
          fund = kit.pipe([5.9, depY], [right + w, depY], kit.LIAB, 16, 0.3);
          fundLabel = m
            .Text("funding", { fontSize: 19, color: kit.LIAB })
            .nextTo(fund, m.DOWN, { buff: 0.15 })
            .alignTo(fund, m.RIGHT);
          inflow = kit.Stream([fund.getStart(), fund.getEnd()], kit.LIAB, { dots: 7, period: 1.4 });
          s.play(
            m.FadeOut(old),
            m.FadeOut(customers),
            m.FadeOut(ties),
            m.FadeOut(custLabel),
            m.FadeIn(fund),
            m.FadeIn(fundLabel),
            {
              runTime: 0.7,
            },
          );
          s.add(inflow);
        },
      ),
      say("The first is funding pressure: the money flowing in becomes"),
      show("the pipe narrows and the incoming dots thin out", (s) => {
        s.play(fund.animate.setStroke({ width: 5 }), { runTime: 0.9 });
        inflow.setRate(0.35);
        s.play(
          inflow.submobjects.map((d) => d.animate.scale(0.6)),
          { runTime: 0.3 },
        );
      }),
      say("harder, or more expensive, to raise and to keep."),
      show(
        "interest dots leave the cash slice back toward the pipe, bigger and more frequent; each one shaves the cash slice and the cushion by the same small amount",
        (s) => {
          const cashTop = sheet.top("a");
          const payX = 3.6;
          const back: m.Point[] = [
            [left + 0.6, cashTop],
            [left + 0.6, cashTop + 0.75],
            [payX, cashTop + 0.75],
            [payX, depY + 0.12],
          ];
          interestLine = kit.flowPipe(back, kit.EQUITY, 4, 0.35);
          interest = kit.Stream(back, kit.EQUITY, { dots: 6, radius: 0.11, period: 1.2 });
          intLabel = m
            .Text("interest", { fontSize: 19, color: kit.EQUITY })
            .nextTo(interestLine, m.UP, { buff: 0.12 })
            .shift(m.mul(m.RIGHT, 0.8));
          s.play(
            m.FadeIn(interestLine),
            m.FadeIn(intLabel),
            sheet.to({ assets: [kit.row("loans", 55, kit.ASSET), kit.row("cash", 24, kit.CASH)] }),
            { runTime: 1.6 },
          );
          s.add(interest);
        },
      ),

      paragraph({
        sources: [WIKI],
        mechanism:
          "illiquidity is running out of cash for payments due while the balance sheet is solvent: each payment removes cash and an equal deposit slab, equity untouched, loans locked.",
        labels: ["loans", "deposits", "equity", "payments due", "schematic units", "cash"],
      }),
      say("The second is illiquidity. Payments fall due, and"),
      show("the funding pipe fades; a queue of four payment blocks slides in from the right above the columns", (s) => {
        qY = sheet.top("l") + 0.6;
        queue = m
          .VGroup(...[0, 1, 2, 3].map(() => kit.chip(12 * UNIT, kit.CASH, { width: 0.6 })))
          .arrange(m.RIGHT, { buff: 0.2 })
          .moveTo([right + 2.6, qY]);
        due = m.Text("payments due", { fontSize: 19, color: kit.CASH }).nextTo(queue, m.UP, { buff: 0.15 });
        queue.shift(m.mul(m.RIGHT, 5));
        inflow.hide();
        interest.hide();
        s.remove(inflow);
        s.remove(interest);
        s.play(
          m.FadeOut(fund),
          m.FadeOut(fundLabel),
          m.FadeOut(interestLine),
          m.FadeOut(intLabel),
          queue.animate.shift(m.mul(m.LEFT, 5)),
          m.FadeIn(due),
          { runTime: 1 },
        );
      }),
      say("the cash slice runs out, even though"),
      show(
        "the first two payments leave through the cash slice; with each one the cash slice and the deposits block shrink by the same amount; the cash slice reaches zero and the cushion rides down at the same thickness; the remaining payments turn red",
        (s) => {
          const cashC = sheet.point("cash", m.ORIGIN);
          // Two chunks of the cash slice leave it and pay the first two items in the queue.
          paid = m.VGroup(...[0, 1].map(() => kit.chip(12 * UNIT, kit.CASH, { width: 0.6 }).moveTo(cashC)));
          s.add(paid);
          const items = queue.submobjects;
          const pays = paid.submobjects
            .slice(0, 2)
            .map((item, i) => kit.travel(item, [cashC, [left + [0, 0.4][i], qY], items[i].getCenter()]));
          unpaid = m.VGroup(...items.slice(2));
          const settled = m.VGroup(...items.slice(0, 2));
          s.play(
            pays,
            sheet.to({
              assets: [kit.row("loans", 55, kit.ASSET), kit.row("cash", 0, kit.CASH)],
              liabilities: [kit.row("deposits", 43, kit.LIAB)],
            }),
            unpaid.animate.setColor(kit.LOSS),
            { runTime: 1.6 },
          );
          s.play(paid.animate.setOpacity(0), settled.animate.setOpacity(0), { runTime: 0.2 });
        },
      ),
      say("the loans still outweigh everything the bank owes."),
      show(
        "padlocks snap onto the loans; a ruler shows the left column still taller than the deposits by the whole cushion",
        (s) => {
          locks = m
            .VGroup(kit.padlock(kit.INK, 1.3), kit.padlock(kit.INK, 1.3))
            .arrange(m.RIGHT, { buff: 0.6 })
            .moveTo(sheet.point("loans", m.ORIGIN))
            .shift(m.mul(m.DOWN, 0.6));
          held = sheet.cushionRuler(0.35, kit.EQUITY);
          s.play(m.FadeIn(locks), m.FadeIn(held), { runTime: 0.8 });
        },
      ),

      paragraph({
        sources: [WIKI],
        mechanism:
          "insolvency is losses eating the loans until assets fall below what is owed; new deposits pass through cash and leave the hole unchanged.",
        labels: ["loans", "cash", "deposits", "hole", "new deposits", "payments", "schematic units", "equity"],
      }),
      say("The third is insolvency."),
      show(
        "a visible rewind: the queue, padlocks and ruler fade, the paid payments and their deposit slabs fly back, and the sheet returns to its cue-3 shape",
        (s) => {
          paid.setOpacity(0.5);
          const backHome = paid.submobjects.map((item) =>
            kit.travel(item, [item.getCenter(), sheet.point("cash", m.ORIGIN)]),
          );
          s.play(
            m.FadeOut(unpaid),
            m.FadeOut(locks),
            m.FadeOut(held),
            m.FadeOut(due),
            backHome,
            sheet.to({ assets: DEPOSITED, liabilities: DEPOSITS }),
            { runTime: 1.2 },
          );
          s.remove(paid);
        },
      ),
      say("Losses eat into the loans until"),
      show(
        "a red bite comes off the top of the loans; the cushion thins by exactly that amount, down to a cap of zero height",
        (s) => {
          bite = (oldLoans: number, newLoans: number) => {
            const h = (oldLoans - newLoans) * UNIT;
            return m
              .Rectangle({ width: colW, height: h })
              .setStroke(kit.LOSS, { width: 0, opacity: 1 })
              .setFill(kit.LOSS, { opacity: 0.85 })
              .moveTo([left, base + newLoans * UNIT + h / 2]);
          };
          const b1 = bite(55, 40);
          s.play(m.FadeIn(b1), { runTime: 0.4 });
          s.play(slideOff(b1), sheet.to({ assets: [kit.row("loans", 40, kit.ASSET), kit.row("cash", 27, kit.CASH)] }), {
            runTime: 0.8,
          });
          s.remove(b1);
        },
      ),
      say("the left column is shorter than what is owed."),
      show(
        "a second bite takes the left column below the top of the deposits; the space between them becomes a dashed red hole",
        (s) => {
          const b2 = bite(40, 30);
          s.play(m.FadeIn(b2), { runTime: 0.4 });
          s.play(slideOff(b2), sheet.to({ assets: HOLED }), { runTime: 0.9 });
          s.remove(b2);
        },
      ),
      say("New deposits can keep payments flowing for a while, but they only pass through the cash slice."),
      show(
        "a pipe from the right pours dots into the cash slice (a matching deposit slab joins the right column) while a pipe on the left carries payments out (an equal slab leaves)",
        (s) => {
          const top = sheet.top("l") + 0.55;
          const inPath: m.Point[] = [
            [5.6, top],
            [left + 0.8, top],
            [left + 0.8, sheet.top("a")],
          ];
          const outPath: m.Point[] = [
            [left - 0.8, sheet.top("a")],
            [left - 0.8, top],
            [-6.4, top],
          ];
          const inPipe = kit.flowPipe(inPath, kit.CASH, 10, 0.25);
          const outPipe = kit.flowPipe(outPath, kit.CASH, 10, 0.25);
          const inLabel = m
            .Text("new deposits", { fontSize: 19, color: kit.CASH })
            .nextTo(inPath[0], m.UP, { buff: 0.15 })
            .shift(m.mul(m.LEFT, 0.9));
          const outLabel = m
            .Text("payments", { fontSize: 19, color: kit.CASH })
            .nextTo(outPath[2], m.UP, { buff: 0.15 })
            .shift(m.mul(m.RIGHT, 0.6));
          const opts = { dots: 8 };
          const inStream = kit.Stream(inPath, kit.CASH, opts);
          const outStream = kit.Stream(outPath, kit.CASH, opts);
          s.play(
            m.FadeIn(inPipe),
            m.FadeIn(inLabel),
            sheet.to({
              assets: [kit.row("loans", 30, kit.ASSET), kit.row("cash", 33, kit.CASH)],
              liabilities: [kit.row("deposits", 73, kit.LIAB)],
            }),
            { runTime: 0.9 },
          );
          s.add(inStream);
          s.play(m.FadeIn(outPipe), m.FadeIn(outLabel), sheet.to({ assets: HOLED, liabilities: DEPOSITS }), {
            runTime: 0.9,
          });
          s.add(outStream);
        },
      ),
      say("The hole stays the same size."),
      show("the flows keep running; a ruler beside the hole stays exactly the same length", (s) => {
        const holeRuler = kit.ruler(sheet.top("a"), sheet.top("l"), left - w - 0.3, kit.LOSS, 0.14);
        s.play(m.FadeIn(holeRuler), { runTime: 0.6 });
      }),
    ];
  },
});
