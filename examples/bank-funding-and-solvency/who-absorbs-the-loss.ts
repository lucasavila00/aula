import { m, AulaChapter, say, show } from "@beff/aula";

import { kit, type BalanceSheet, type StreamComponent } from "example-kit";
import { paragraph } from "@beff/aula-method";

/** The sources of the chapter: the notes of the project. */
const NOTES = "examples/bank-funding-and-solvency/notes.md";

// The right-hand column splits into a claims ladder: losses hit the top rung first.
// General Motors: the business survives, the old shares do not. Credit Suisse: the host's
// breakup, the takeover by UBS, and the AT1 rung erased by its own contract.

const FLOOR = -1.5;

/** Rectangles of a claims ladder (top rung first), for blocks to morph into. */
const rungTargets = (rows: [string, m.Color][], x: number, y: number, width: number, height: number) => {
  const ladder = kit.Ladder(rows, { width, height, buff: 0.12, labels: false });
  ladder.moveTo([x, y]);
  return ladder.rects();
};

/** A bank as a block standing on the ground at `x`. */
const bankBlock = (height: number, x: number, floor: number) =>
  m
    .Rectangle({ width: 1, height })
    .setStroke(kit.LIAB, { width: 2.5, opacity: 1 })
    .setFill(kit.LIAB, { opacity: 0.3 })
    .moveTo([x, floor + height / 2]);

const toMob = (mob: m.Mobject, target: m.Mobject) => m.Transform(mob, target);

const absorb = (piece: m.Mobject, bank: m.Mobject) => {
  const target = bank.copy().stretchToFitHeight(bank.height + 0.56, { aboutEdge: m.DOWN });
  const landing = m.add(bank.getTop(), m.mul(m.UP, 0.28));
  return [piece.animate.moveTo(landing).setOpacity(0), m.Transform(bank, target)];
};

export default AulaChapter({
  id: "who-absorbs-the-loss",
  heading: say`Who absorbs the loss`,
  metaphor:
    "the right-hand column of the balance sheet split into a ladder of claims, filled from the top down by losses; then Credit Suisse's own blocks pushed, split or erased.",
  camera: "breathe",
  timeline: () => {
    const schematic = kit.note("schematic units");
    let sheet: BalanceSheet;
    let order: [string, m.Color][];
    let targets: m.Mobject[];
    let rungs: m.Mobject[];
    let names: m.Mobject[];
    let tag: m.Mobject;
    let businessLabel: m.Mobject;
    let assets: m.Mobject;
    let running: StreamComponent;
    let link: m.Mobject;
    let banks: m.Mobject[];
    let ubs: m.Mobject;
    let cs: m.Mobject;
    let buyer1: m.Mobject;
    let buyer2: m.Mobject;
    let ground: m.Mobject;
    let ubsLabel: m.Mobject;
    let csLabel: m.Mobject;
    let buyersLabel: m.Mobject;
    let view: m.Mobject;
    let pieces: m.Mobject;
    let level: m.Mobject;
    let march: m.Mobject;
    let finma: m.Mobject;
    let amount: m.Mobject;
    let merged: m.Mobject;
    let pub: m.Mobject;
    let publicLabel: m.Mobject;
    let publicFlow: StreamComponent;
    let service: StreamComponent;
    let cust: m.Mobject;
    let spots: m.Mobject[];
    let rects: m.Mobject[];
    let rungNames: m.Mobject[];
    let sheetDoc: m.Mobject;
    let zero: m.Mobject;
    let sheetZero: m.Mobject;

    return [
      paragraph`depositors are paid first and shareholders last; losses hit the bottom of the order first.`({
        sources: [NOTES],
      }),
      say`The host set out his simplified order of claims in a bank.`,
      show`a balance sheet appears; its right column slides out and separates into rungs``25%`((s) => {
        sheet = kit.BalanceSheet(
          [kit.row("assets", 100, kit.ASSET)],
          [kit.row("_dep", 50, kit.LIAB), kit.row("_debt", 15, kit.LIAB), kit.row("_bonds", 15, kit.LIAB)],
          {
            unit: 0.045,
            center: [-4.4, -0.75],
            width: 1.7,
            gap: 0.3,
            headers: false,
            equityName: "_equity",
          },
        );
        s.play(m.FadeIn(sheet), m.FadeIn(schematic));
        order = [
          ["shareholders", kit.EQUITY],
          ["bondholders", kit.LIAB],
          ["other debt", kit.LIAB],
          ["depositors", kit.LIAB],
        ];
        targets = rungTargets(order, 1, -0.35, 3.2, 0.8);
        rungs = ["equity", "_bonds", "_debt", "_dep"].map((key) => sheet.block(key).submobjects[0]);
        s.play(rungs.map((r, i) => m.Transform(r, targets[i])));
      }),
      say`Depositors come first, then other debt, then bondholders, and`,
      show`the rungs take their names in the host's order, depositors at the bottom, rising up``25%`((s) => {
        names = order.map(([n], i) => m.Text(n, { fontSize: 20, color: kit.INK }).moveTo(targets[i]));
        tag = m.Text("Host's order", { fontSize: 19, color: kit.EQUITY }).nextTo(targets[0], m.UP, { buff: 0.3 });
        s.play(m.FadeIn(names[3]), m.FadeIn(tag));
        s.play(m.FadeIn(names[2]));
        s.play(m.FadeIn(names[1]), m.FadeIn(names[0]));
      }),
      say`shareholders last, with whatever is left. Protecting depositors is not the same as protecting investors.`,
      show`a red loss block lands on the top rung, emptying shareholders first``25%`((s) => {
        const hit = kit
          .chip(0.8, kit.LOSS, { width: 3.2, opacity: 0.75 })
          .moveTo(targets[0])
          .shift(m.mul(m.RIGHT, 3.9));
        s.play(m.FadeIn(hit));
        const topRung = targets[0].getCenter();
        s.play(
          hit.animate.moveTo(topRung).setOpacity(0),
          toMob(rungs[0], kit.erased(targets[0])),
          names[0].animate.setColor(kit.LOSS),
        );
        s.remove(hit);
      }),

      paragraph`a business can survive while its old shares are cancelled.`({ sources: [NOTES] }),
      say`His example was`,
      say`General Motors after two thousand eight.`,
      show`the ladder is tagged General Motors, with its business block beside it``25%`((s) => {
        const gm = m.Text("General Motors", { fontSize: 22, color: kit.INK, weight: m.BOLD }).moveTo(tag);
        const business = m
          .Rectangle({ width: 1.7, height: 2.2 })
          .setStroke(kit.ASSET, { width: 4, opacity: 1 })
          .setFill(kit.ASSET, { opacity: 0.35 })
          .moveTo([-5.4, -1]);
        businessLabel = m.Text("business", { fontSize: 20, color: kit.INK }).moveTo(business);
        const oldLabel = m.Text("old shares", { fontSize: 20, color: kit.INK }).moveTo(targets[0]);
        assets = sheet.block("assets");
        s.play(
          toMob(rungs[0], targets[0].copy()),
          m.Transform(tag, gm),
          m.Transform(names[0], oldLabel),
          names.slice(1).map((n) => m.FadeOut(n)),
          m.Transform(assets.submobjects[0], business),
          m.FadeOut(assets.submobjects[2]),
          m.FadeOut(sheet.floor()),
          m.FadeIn(businessLabel),
        );
      }),
      say`The business survived a restructuring.`,
      show`the business block slides into a new box and keeps running``25%`((s) => {
        const frame = m
          .RoundedRectangle({ width: 2.3, height: 2.8, cornerRadius: 0.15 })
          .setStroke(kit.ASSET, { width: 2, opacity: 1 })
          .moveTo([-3.6, -0.9]);
        const survivor = m.VGroup(assets.submobjects[0], businessLabel);
        const spot = frame.getCenter();
        s.play(m.Create(frame), survivor.animate.moveTo(spot));
        running = kit.Stream(
          [m.add(frame.getTop(), m.mul(m.UP, 0.05)), m.add(frame.getTop(), m.mul(m.UP, 1.1))],
          kit.CASH,
          {
            dots: 4,
            period: 1.2,
          },
        );
        s.add(running);
      }),
      say`That restructuring cancelled the old shares, and their holders`,
      show`the old shares rung empties to a red outline, left behind``25%`((s) => {
        const holder = kit.figure({ color: kit.INK, scale: 1.2 }).moveTo([3.8, 1.6]);
        const holderLabel = m.Text("holder", { fontSize: 19, color: kit.INK }).nextTo(holder, m.RIGHT, { buff: 0.15 });
        link = m.Line(holder.getLeft(), targets[0].getRight()).setStroke(kit.INK, { width: 2, opacity: 1 });
        s.play(
          toMob(rungs[0], kit.erased(targets[0])),
          names[0].animate.setColor(kit.LOSS),
          m.FadeIn(holder),
          m.FadeIn(holderLabel),
          m.Create(link),
        );
      }),
      say`received nothing.`,
      show`a holder figure linked to the old shares rung receives nothing; the link drops``25%`((s) => {
        s.play(link.animate.shift(m.mul(m.DOWN, 0.4)).setOpacity(0));
      }),

      paragraph`The host's plan split Credit Suisse into pieces for several buyers, to avoid one oversized Swiss bank.`(
        { sources: [NOTES] },
      ),
      say`Before the decisive weekend,`,
      say`the host argued for breaking Credit Suisse up.`,
      show`a row of Swiss bank blocks stands on a floor; above it, a copy of Credit Suisse tagged "Host's view" splits into pieces``25%`(
        (s) => {
          const spec = [
            [-5.7, 1],
            [-4.2, 2.2],
            [-2.8, 1.8],
            [-1.3, 0.9],
            [0.1, 1.1],
            [2, 1],
            [3.4, 1.1],
          ];
          banks = spec.map(([x, h]) => bankBlock(h, x, FLOOR));
          [ubs, cs, buyer1, buyer2] = [banks[1], banks[2], banks[5], banks[6]];
          ground = m.Line([-6.4, FLOOR], [4.1, FLOOR]).setStroke(kit.DIM, { width: 2, opacity: 1 });
          ubsLabel = m.Text("UBS", { fontSize: 19, color: kit.INK }).nextTo(ubs, m.DOWN, { buff: 0.12 });
          csLabel = m.Text("Credit Suisse", { fontSize: 19, color: kit.INK }).nextTo(cs, m.DOWN, { buff: 0.12 });
          buyersLabel = m.Text("buyers", { fontSize: 19, color: kit.INK }).moveTo([2.7, FLOOR - 0.3]);
          const copy = bankBlock(1.8, -0.6, 0.6);
          view = m.Text("Host's view", { fontSize: 19, color: kit.EQUITY }).nextTo(copy, m.UP, { buff: 0.15 });
          const leaving = s.getTopLevelMobjects().filter((mob) => mob !== schematic && mob !== running);
          s.play(
            leaving.map((mob) => m.FadeOut(mob)),
            running.rate.animate.setValue(0),
            running.opacity.animate.setValue(0),
            m.FadeIn(ground),
            banks.map((b) => m.FadeIn(b)),
            m.FadeIn(ubsLabel),
            m.FadeIn(csLabel),
            m.FadeIn(buyersLabel),
            m.FadeIn(copy),
            m.FadeIn(view),
          );
          s.remove(running);
          pieces = m
            .VGroup(...[0, 1, 2].map(() => bankBlock(0.56, 0, 0)))
            .arrange(m.DOWN, { buff: 0.06 })
            .moveTo(copy);
          s.remove(copy);
          s.add(pieces);
          const copySpot = copy.getCenter();
          s.play(pieces.animate.arrange(m.RIGHT, { buff: 0.25 }).moveTo(copySpot));
        },
      ),
      say`His plan gave its strategic Swiss businesses to UBS,`,
      show`one piece slides into UBS, which grows a little``25%`((s) => {
        s.play(absorb(pieces.submobjects[0], ubs));
      }),
      say`and other viable parts to outside buyers. He warned that a wholesale takeover would leave Switzerland with`,
      show`the other pieces slide to two outside buyer blocks, which grow a little``25%`((s) => {
        s.play(absorb(pieces.submobjects[1], buyer1), absorb(pieces.submobjects[2], buyer2));
        s.remove(pieces);
      }),
      say`an even larger concentration of banking risk.`,
      show`a level line marks the tallest ordinary bank; in this split, no block passes it``25%`((s) => {
        const levelY = FLOOR + 2.2 + 0.56 + 0.06;
        level = m.Line([-6.4, levelY], [4.1, levelY]).setStroke(kit.DIM, {
          width: 2,
          opacity: 1,
        });
        s.play(m.Create(level));
      }),

      paragraph`FINMA moved the whole bank into UBS, with public money, and services continued.`({ sources: [NOTES] }),
      say`The Swiss supervisor is FINMA. On the nineteenth of March,`,
      show`the split pieces fade; a March 19 tag; Credit Suisse stands whole in the row``25%`((s) => {
        march = kit.dateTag("March 19");
        s.play(
          m.FadeOut(view),
          m.FadeOut(buyersLabel),
          m.FadeIn(march),
          toMob(ubs, bankBlock(2.2, -4.2, FLOOR)),
          toMob(buyer1, bankBlock(1, 2, FLOOR)),
          toMob(buyer2, bankBlock(1.1, 3.4, FLOOR)),
        );
      }),
      say`it approved a takeover of the whole bank by UBS.`,
      show`the violet FINMA box pushes the whole Credit Suisse block into UBS; the merged block rises far past the level line``25%`(
        (s) => {
          finma = kit.actor("FINMA", kit.VIOLET, null, 19).moveTo([-1.3, FLOOR + 1.5]);
          s.play(m.FadeIn(finma), m.FadeOut(csLabel));
          merged = bankBlock(4, -4.2, FLOOR);
          const aboveUbs = m.add(ubs.getTop(), m.mul(m.UP, 0.9));
          const finmaSpot: m.Point = [-3, ubs.top() + 1.4];
          s.play(cs.animate.moveTo(aboveUbs), finma.animate.moveTo(finmaSpot));
          const mergedC = merged;
          s.play(m.Transform(ubs, merged), m.FadeOut(cs), ubsLabel.animate.nextTo(mergedC, m.DOWN, { buff: 0.12 }));
        },
      ),
      say`The approval came with extraordinary public support and arrangements to`,
      show`a violet public pipe feeds cash into the merged block``25%`((s) => {
        pub = kit.pipe([-6, 2.5], m.add(merged.getLeft(), m.mul(m.UP, 1.4)), kit.VIOLET, 10, 0.4);
        publicLabel = m.Text("public support", { fontSize: 18, color: kit.VIOLET }).nextTo(pub.getStart(), m.UP, {
          buff: 0.12,
        });
        publicFlow = kit.Stream([pub.getStart(), pub.getEnd()], kit.CASH, { dots: 4, period: 1 });
        s.play(m.FadeIn(pub), m.FadeIn(publicLabel));
        s.add(publicFlow);
      }),
      say`keep banking services running without interruption.`,
      show`customer payment dots keep flowing out of the merged block without a break``25%`((s) => {
        const out = [
          m.add(m.add(merged.getTop(), m.mul(m.UP, 0.05)), m.mul(m.RIGHT, 0.2)),
          m.add(m.add(merged.getTop(), m.mul(m.UP, 0.7)), m.mul(m.RIGHT, 1.4)),
        ];
        service = kit.Stream(out, kit.CASH, { dots: 5, period: 1.1 });
        cust = m.Text("customers", { fontSize: 18, color: kit.CASH }).nextTo(out[1], m.RIGHT, { buff: 0.12 });
        s.play(m.FadeIn(cust));
        s.add(service);
      }),

      paragraph`the AT1 rung was erased to zero by FINMA acting on a clause in those bonds' own contract.`({
        sources: [NOTES],
      }),
      say`Credit Suisse had bonds called Additional Tier One, or AT1.`,
      show`the Credit Suisse part slides out of the merged block as a balance sheet; its right column separates into four rungs: deposits, Tier 2, AT1, and a grey shares rung; a contract sheet is clipped to AT1``25%`(
        (s) => {
          const csOut = bankBlock(1.8, -4.2, FLOOR).moveTo(m.add(ubs.getCenter(), m.mul(m.UP, 0.6)));
          s.add(csOut);
          const gone = [pub, publicLabel, cust, march, level, ground, ubsLabel]
            .concat(banks.slice(0, 1))
            .concat(banks.slice(3));
          s.play(
            gone.map((mob) => m.FadeOut(mob)),
            [publicFlow, service].flatMap((flow) => [flow.rate.animate.setValue(0), flow.opacity.animate.setValue(0)]),
            toMob(ubs, bankBlock(2.2, -4.2, FLOOR).setOpacity(0)),
            csOut.animate.moveTo([-4.6, -0.6]),
            finma.animate.moveTo([4.6, 0.6]),
          );
          s.remove(publicFlow, service);
          const csSheet = kit.BalanceSheet(
            [kit.row("assets", 100, kit.ASSET)],
            [kit.row("deposits", 55, kit.LIAB), kit.row("Tier 2", 12, kit.LIAB), kit.row("AT1", 10, kit.LIAB)],
            {
              unit: 0.045,
              center: [-4.6, -0.75],
              width: 1.7,
              gap: 0.3,
              headers: false,
              equityName: "_shares",
              equityColor: kit.DIM,
            },
          );
          // Its rows are too thin to name at this size: the rungs are named once separated.
          for (const key of ["assets", "AT1", "Tier 2", "deposits"]) {
            csSheet.block(key).submobjects[2].setOpacity(0);
          }
          s.play(m.FadeTransform(csOut, csSheet));
          const claims: [string, m.Color][] = [
            ["shares", kit.DIM],
            ["AT1", kit.LIAB],
            ["Tier 2", kit.LIAB],
            ["deposits", kit.LIAB],
          ];
          spots = rungTargets(claims, 0.9, -0.3, 2.8, 0.85);
          rects = ["equity", "AT1", "Tier 2", "deposits"].map((key) => csSheet.block(key).submobjects[0]);
          rungNames = claims.map(([n], i) => m.Text(n, { fontSize: 21, color: kit.INK }).moveTo(spots[i]));
          for (const key of ["AT1", "Tier 2", "deposits"]) {
            s.remove(csSheet.block(key).submobjects[2]);
          }
          s.play(rects.map((r, i) => m.Transform(r, spots[i])));
          const csTag = m
            .Text("Credit Suisse", { fontSize: 22, color: kit.INK, weight: m.BOLD })
            .nextTo(spots[0], m.UP, { buff: 0.3 });
          sheetDoc = kit.document(kit.VIOLET, 0.5, 0.62).scale(0.9).nextTo(spots[1], m.LEFT, { buff: 0.12 });
          s.play(
            rungNames.map((n) => m.FadeIn(n)),
            m.FadeIn(csTag),
            m.FadeIn(sheetDoc),
          );
        },
      ),
      say`FINMA wrote about sixteen billion francs of them down to zero.`,
      show`the FINMA box pushes into the AT1 rung, which empties to a red outline with a large 0, and the box leaves; a CHF 16 billion tag``25%`(
        (s) => {
          zero = m.Text("0", { fontSize: 34, color: kit.LOSS, weight: m.BOLD }).moveTo(spots[1]);
          const at1Label = m.Text("AT1", { fontSize: 20, color: kit.LOSS }).nextTo(spots[1], m.RIGHT, { buff: 0.2 });
          amount = m.Text("CHF 16 billion", { fontSize: 19, color: kit.LOSS }).nextTo(at1Label, m.RIGHT, { buff: 0.3 });
          const at1Spot = spots[1];
          s.play(finma.animate.nextTo(at1Spot, m.RIGHT, { buff: 0.05 }));
          s.play(
            toMob(rects[1], kit.erased(spots[1])),
            m.FadeOut(rungNames[1]),
            m.FadeIn(zero),
            // FINMA has acted: it leaves, so the labels on screen stay few.
            m.FadeOut(finma),
            m.FadeIn(at1Label),
            m.FadeIn(amount),
          );
        },
      ),
      say`It invoked emergency legislation and a viability-event clause in their contracts.`,
      show`the CHF 16 billion tag leaves; the clipped contract sheet opens beside the empty rung, showing the same 0``25%`(
        (s) => {
          const opened = sheetDoc.copy().scale(1.7).nextTo(spots[1], m.LEFT, { buff: 0.3 }).shift(m.mul(m.UP, 0.1));
          opened.submobjects[1].setStroke({ opacity: 0 });
          // A fainter page fill, so the red 0 keeps its contrast on the page.
          opened.submobjects[0].setFill(kit.VIOLET, { opacity: 0.1 });
          // The contract's text gives way to the same 0 as the emptied AT1 rung.
          sheetZero = m.Text("0", { fontSize: 30, color: kit.LOSS, weight: m.BOLD }).moveTo(opened.submobjects[0]);
          s.play(m.FadeOut(amount), m.Transform(sheetDoc, opened), m.FadeIn(sheetZero));
        },
      ),

      paragraph`Tier 2 stayed whole; rank alone did not decide the loss, the AT1 bonds' own contract did.`({
        sources: [NOTES],
      }),
      say`The write-down spared the Tier Two bonds.`,
      show`the Tier 2 rung next to it stays solid and full; a ruler shows it whole``25%`((s) => {
        const t2 = spots[2];
        const whole = kit.ruler(t2.bottom(), t2.top(), t2.right() + 0.3, kit.ASSET, 0.14);
        s.play(m.FadeIn(whole));
      }),
      say`The order of claims did not decide this on its own. The AT1 bonds carried`,
      show`the grey shares rung above stays untouched; the empty AT1 sits in the middle of the ladder, out of order``25%`(
        (s) => {
          const top = spots[0];
          const untouched = kit.ruler(top.bottom(), top.top(), top.right() + 0.3, kit.DIM, 0.14);
          s.play(m.FadeIn(untouched));
        },
      ),
      say`a loss trigger in their own contract.`,
      show`the contract sheet slides onto the empty rung and stays clipped there``25%`((s) => {
        const clipped = sheetDoc
          .copy()
          .scale(1 / 1.7)
          .moveTo([spots[1].left() + 0.45, spots[1].getY()]);
        clipped.submobjects[1].setStroke({ opacity: 1 });
        s.play(m.Transform(sheetDoc, clipped), m.FadeOut(sheetZero, { targetPosition: zero.getCenter() }));
      }),
    ];
  },
});
