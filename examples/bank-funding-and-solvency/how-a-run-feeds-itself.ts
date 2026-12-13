import { m, AulaChapter, say, show } from "@beff/aula";

import { kit, type BalanceSheet, type Row, type StreamComponent } from "example-kit";
import { paragraph } from "@beff/aula-method";

/** The sources of the chapter: the notes of the project. */
const NOTES = "examples/bank-funding-and-solvency/notes.md";

// A run on one bank: every withdrawal takes cash and an equal deposit slab, a forced
// sale realizes a loss that comes out of the cushion, and emergency money refills cash
// without repairing the loss.

const UNIT = 0.06;
const SLABS = ["_d1", "_d2", "_d3", "_d4"];

/** A keyed list: `[key, mobject]` pairs. */
type Keyed = [string, m.Mobject][];

const get = (items: Keyed, key: string): m.Mobject | null | undefined => {
  const found = items.find(([name]) => name === key);
  return found == null ? null : found[1];
};

/** The mobject of `key`, which the chapter knows is in `items`. */
const need = (items: Keyed, key: string): m.Mobject => {
  const found = get(items, key);
  if (found == null) {
    throw new Error(`${key} is not in the list`);
  }
  return found;
};

const tidy = (chapter: m.Scene, leaving: m.Mobject[]) => {
  for (const mob of leaving) {
    chapter.remove(mob);
  }
};

const shifted = (mob: m.Mobject, v: m.Point) => mob.animate.shift(v);

/** Rope from the right edge of a sheet block to the left of a figure or crowd. */
const tie = (sheet: BalanceSheet, key: string, who: m.Mobject) => {
  const rect = sheet.block(key).submobjects[0];
  return kit.rope(
    () => rect.getRight(),
    () => m.add(who.getLeft(), m.mul(m.LEFT, 0.05)),
    kit.LIAB,
    1.5,
  );
};

const rivalsBoxes = () =>
  m.VGroup(
    kit.actor("Deutsche Bank", kit.VIOLET, 2.4, 18).moveTo([4.6, 0.7]),
    kit.actor("SocGen", kit.VIOLET, 2.4, 18).moveTo([4.6, -0.05]),
  );

const rivalPipes = (sheet: BalanceSheet, boxes: m.Mobject[], width: number, pull: number) =>
  m.VGroup(
    ...boxes.map((b, i) =>
      kit.pipe(
        m.add(b.getLeft(), m.mul(m.RIGHT, pull)),
        sheet.point(["_f2", "_f1"][i], m.RIGHT),
        kit.VIOLET,
        width,
        0.5,
      ),
    ),
  );

export default AulaChapter({
  id: "how-a-run-feeds-itself",
  heading: say`How a run feeds itself`,
  metaphor:
    "a bank's two-column balance sheet with its funders tied on: large depositor figures roped to deposit slabs, rival banks piped into the right column, and a market box beside the loans where forced sales happen. Every funder who leaves detaches its slab and takes the same amount of cash. The sheet carries the Credit Suisse tag only where the narration speaks about Credit Suisse (cues 1, 4, 5, 6); the general mechanism (cues 2 and 3) plays on the same sheet untagged.",
  camera: "breathe",
  timeline: () => {
    const LOANS = [kit.row("loans", 22, kit.ASSET), kit.row("_l1", 8, kit.ASSET)];
    const START_ASSETS = [
      kit.row("loans", 22, kit.ASSET),
      kit.row("_l1", 8, kit.ASSET),
      kit.row("_l2", 10, kit.ASSET),
      kit.row("cash", 32, kit.CASH),
    ];
    const START_LIAB = [
      kit.row("_r1", 6, kit.LIAB),
      kit.row("_r2", 6, kit.LIAB),
      kit.row("_d1", 6, kit.LIAB),
      kit.row("_d2", 6, kit.LIAB),
      kit.row("_d3", 6, kit.LIAB),
      kit.row("_d4", 6, kit.LIAB),
      kit.row("_f1", 4, kit.LIAB),
      kit.row("_f2", 4, kit.LIAB),
    ];

    /** The starting liabilities `keys`, in order, then `extra`. */
    const liab = (keys: string[], extra: Row[]) => START_LIAB.filter((r) => keys.includes(r.name)).concat(extra);

    /** The first three starting assets (loans and the sale slab) and `cash`. */
    const withCash = (cash: number) => START_ASSETS.slice(0, 3).concat([kit.row("cash", cash, kit.CASH)]);

    /** The loans and `cash` (after the sale). */
    const loansAnd = (cash: number) => LOANS.concat([kit.row("cash", cash, kit.CASH)]);

    const sheet = kit.BalanceSheet(START_ASSETS, START_LIAB, {
      unit: UNIT,
      center: [-2.4, -0.05],
      width: 2.2,
      gap: 0.4,
      headers: false,
      labelSize: 22,
    });
    const [left, right] = [sheet.x("a"), sheet.x("l")];
    const w = sheet.colW() / 2;
    const schematic = kit.note("schematic units");
    const cs = m
      .Text("Credit Suisse", { fontSize: 22, color: kit.INK, weight: m.BOLD })
      .moveTo([left, sheet.top("a") + 0.4]);
    const date = kit.dateTag("March 2023");
    const gone: Keyed = [];

    // Depositors: one large figure per slab, beside its own slab, so ropes never cross.
    const people = SLABS.map((key, n): [string, m.Mobject] => {
      const y = sheet.point(key, m.ORIGIN)[1];
      const f = kit.figure({ color: kit.LIAB, scale: 0.9 }).moveTo([1.2 + (n % 2) * 1.25, y]);
      return [key, f];
    });
    const home = people.map(([, f]) => f.getCenter());
    const crowds = ["_r1", "_r2"].map((key): [string, m.Mobject] => {
      const item = m
        .VGroup(...[0, 1, 2, 3].map(() => kit.figure({ color: kit.LIAB, scale: 0.5 })))
        .arrange(m.RIGHT, { buff: 0.06 })
        .moveTo([3.6, sheet.point(key, m.ORIGIN)[1]]);
      return [key, item];
    });
    const crowdHome = crowds.map(([, item]) => item.getCenter());
    const makeRopes = (target: BalanceSheet) =>
      people.concat(crowds).map(([key, f]): [string, m.Mobject] => [key, tie(target, key, f)]);

    // Slabs leave with whoever pulls them while cash drops: one coupled move. Returns
    // the animations and what to remove after the move.
    const depart = (
      target: BalanceSheet,
      tied: Keyed,
      departed: Keyed,
      keys: string[],
      assets: Row[],
      liabilities: Row[],
    ): [m.Animation[], m.Mobject[]] => {
      const carriers = keys
        .flatMap((key) => [get(people, key), get(crowds, key), get(tied, key)])
        .filter((mob) => mob != null);
      const [blocks, anims] = target.withdraw(keys, { assets, liabilities }, m.mul(m.RIGHT, 3.2), carriers);
      const children = blocks.submobjects;
      keys.forEach((key, i) => {
        if (i < children.length) {
          departed.push([key, children[i]]);
        }
      });
      const leaving = [blocks].concat(carriers);
      return [anims, leaving];
    };
    let ropes: [string, m.Mobject][];
    let clients: m.Mobject;
    let step: (keys: string[]) => m.AnimationBuilder[];
    let anims: m.Animation[];
    let leaving: m.Mobject[];
    let bar: m.Mobject;
    let market: m.Mobject;
    let sold: m.Mobject;
    let red: m.Mobject;
    let lossLabel: m.Mobject;
    let rivals: m.Mobject;
    let boxes: m.Mobject;
    let names: m.Mobject;
    let lines: m.Mobject;
    let shut: m.Mobject;
    let CENTRAL: Row;
    let feed: m.Mobject;
    let flow: StreamComponent;
    let full: m.Mobject;
    let missing: m.Mobject;
    let walker: m.Mobject;
    let amount: m.Mobject;
    let view: m.Mobject;
    let frames: m.Mobject[];
    let eb: number;
    let et: number;
    let ratio: m.Mobject;
    let tagged: m.Mobject;

    return [
      paragraph`a few wealthy clients can drain a bank without any mass panic, and they bring others along.`({
        sources: [NOTES],
      }),
      say`In mid-March twenty twenty-three, the host turned to Credit Suisse. He pointed out that`,
      show`the date tag and the bank name set; the balance sheet appears with a tall cash slice``25%`((s) => {
        s.play(m.FadeIn(sheet), m.FadeIn(cs), m.FadeIn(date), m.FadeIn(schematic));
      }),
      say`a bank serving wealthy clients does not need a mass panic.`,
      show`the deposits block splits into a dozen thick slabs, each roped to a large depositor figure; a thin strip at the bottom ropes to a still crowd of small figures``25%`(
        (s) => {
          ropes = makeRopes(sheet);
          clients = m
            .Text("wealthy clients", { fontSize: 19, color: kit.LIAB })
            .moveTo([1.75, sheet.point("_d4", m.ORIGIN)[1] + 0.55]);
          s.play(
            people.map(([, f]) => m.FadeIn(f)),
            crowds.map(([, item]) => m.FadeIn(item)),
            ropes.map(([, r]) => m.Create(r)),
            m.FadeIn(clients),
          );
        },
      ),
      say`A dozen worried clients can pull their own money, their companies' money, and`,
      show`several large figures turn and walk right; their ropes pull taut, and their slabs begin to slide out but stay attached to the column``25%`(
        (s) => {
          step = (keys: string[]) => keys.map((key) => shifted(need(people, key), m.mul(m.RIGHT, 0.7)));
          s.play(step(["_d4", "_d3"]));
        },
      ),
      say`tell their friends to follow.`,
      show`more large figures turn and follow, their ropes taut too; the small crowd stays still``25%`((s) => {
        s.play(step(["_d2", "_d1"]));
      }),

      paragraph`each withdrawal removes cash and an equal deposit; the cushion keeps its thickness; cash is what runs out.`(
        { sources: [NOTES] },
      ),
      say`Every withdrawal takes cash out of the left column, and`,
      show`the Credit Suisse and date tags fade; the pulled slabs leave with their figures and, in the same motion, the cash slice drops by their total``25%`(
        (s) => {
          [anims, leaving] = depart(
            sheet,
            ropes,
            gone,
            ["_d4"],
            withCash(26),
            liab(["_r1", "_r2", "_d1", "_d2", "_d3", "_f1", "_f2"], []),
          );
          s.play(anims, m.FadeOut(cs), m.FadeOut(date), m.FadeOut(clients));
          tidy(s, leaving);
        },
      ),
      say`the deposits shrink by an equal amount.`,
      show`the gaps in the right column close; both columns are now shorter by the same amount``25%`(() => {}),
      say`Watch the cushion. It rides down, but it keeps its thickness.`,
      show`a ruler beside the cushion shows its old height; the cushion rides down and matches the ruler exactly``25%`(
        (s) => {
          bar = sheet.cushionRuler(0.35, kit.EQUITY);
          s.play(m.FadeIn(bar));
          [anims, leaving] = depart(
            sheet,
            ropes,
            gone,
            ["_d3"],
            withCash(20),
            liab(["_r1", "_r2", "_d1", "_d2", "_f1", "_f2"], []),
          );
          s.play(anims, shifted(bar, m.mul(m.DOWN, 6 * UNIT)));
          tidy(s, leaving);
        },
      ),
      say`What runs out first is cash.`,
      show`one more slab leaves with its figure and the cash slice thins to a sliver``25%`((s) => {
        [anims, leaving] = depart(
          sheet,
          ropes,
          gone,
          ["_d2"],
          withCash(14),
          liab(["_r1", "_r2", "_d1", "_f1", "_f2"], []),
        );
        s.play(anims, bar.animate.shift(m.mul(m.DOWN, 6 * UNIT)).setOpacity(0));
        tidy(s, leaving);
        s.remove(bar);
      }),

      paragraph`forced sales below value realize a loss that comes out of the cushion, and the thinner cushion itself drives more departures: a loop.`(
        { sources: [NOTES] },
      ),
      say`Short of cash, a bank may have to`,
      say`sell loans quickly, below their value.`,
      show`a loan block is pushed out to the market box; a smaller cash block comes back into the cash slice``25%`(
        (s) => {
          market = kit.actor("market", kit.DIM, null, 19).moveTo([-6.1, -1.6]);
          const liab3 = liab(["_r1", "_r2", "_d1", "_f1", "_f2"], []);
          const atMarket = m.add(market.getTop(), m.mul(m.UP, 0.15 + 5 * UNIT));
          sold = sheet.detach("_l2");
          s.add(sold);
          const selling = LOANS.concat([
            kit.rowStyled("_sale", 10, kit.ASSET, "outline"),
            kit.row("cash", 14, kit.CASH),
          ]);
          s.play(
            m.FadeIn(market),
            sold.animate.stretchToFitWidth(1.1, { aboutEdge: m.ORIGIN }).moveTo(atMarket),
            sheet.to({ assets: selling, liabilities: liab3 }),
          );
          const price = kit
            .chip(4 * UNIT, kit.CASH, { width: 1.1 })
            .moveTo(sold)
            .alignTo(sold, m.DOWN);
          red = kit.chip(6 * UNIT, kit.LOSS, { width: 1.1, opacity: 0.85 }).nextTo(price, m.UP, { buff: 0 });
          s.add(price);
          s.add(red);
          s.remove(sold);
          const soldAtLoss = LOANS.concat([kit.rowStyled("_sale", 6, kit.LOSS, "hole"), kit.row("cash", 18, kit.CASH)]);
          const cashPoint = sheet.point("cash", m.ORIGIN);
          s.play(price.animate.moveTo(cashPoint).setOpacity(0), sheet.to({ assets: soldAtLoss }));
          s.remove(price);
        },
      ),
      say`That difference is a real loss, and`,
      show`the missing part of the loan block stays at the market as a red piece``25%`((s) => {
        lossLabel = m.Text("loss", { fontSize: 19, color: kit.LOSS }).nextTo(red, m.UP, { buff: 0.1 });
        s.play(m.FadeIn(lossLabel));
      }),
      say`it comes straight out of the cushion. A thinner cushion frightens more depositors, so`,
      show`the red piece flies to the cushion, which thins by exactly that amount``25%`((s) => {
        const [, e1] = sheet.span("equity");
        const sliceTop: m.Point = [right, e1 - 3 * UNIT];
        // Over the top of both columns, then down into the cap: never across the cash.
        const above = e1 + 0.45;
        const start = red.getCenter();
        s.play(kit.travel(red, [start, [start[0], above], [right, above]]), m.FadeOut(lossLabel));
        const colW = sheet.colW();
        s.play(
          red.animate.stretchToFitWidth(colW, { aboutEdge: m.ORIGIN }).moveTo(sliceTop).setOpacity(0),
          sheet.to({ assets: loansAnd(18) }),
        );
        s.remove(red);
      }),
      say`the loop turns faster.`,
      show`as the cushion thins, the figures nearest it turn and leave at once with their slabs, faster than before; the cash slice drops with them and the next loan block heads to the market``25%`(
        (s) => {
          [anims, leaving] = depart(sheet, ropes, gone, ["_r2"], loansAnd(12), liab(["_r1", "_d1", "_f1", "_f2"], []));
          s.play(anims);
          tidy(s, leaving);
        },
      ),

      paragraph`isolation: rivals limit their dealings, and for any bank, funding that is not renewed drains cash like a withdrawal.`(
        { sources: [NOTES] },
      ),
      say`The host's second point was isolation. He reported that rivals`,
      show`the Credit Suisse tag returns; two violet bank boxes stand to the right, each with a pipe into its own slab of the right column``25%`(
        (s) => {
          rivals = rivalsBoxes();
          boxes = m.VGroup(...rivals.submobjects.map((r) => r.submobjects[0]));
          names = m.VGroup(...rivals.submobjects.map((r) => r.submobjects[1]));
          names.setOpacity(0);
          lines = rivalPipes(sheet, boxes.submobjects, 9, 0);
          s.play(m.FadeIn(cs), m.FadeIn(boxes), m.FadeIn(lines));
        },
      ),
      say`were limiting their dealings with Credit Suisse, among them Deutsche Bank and Société Générale.`,
      show`the boxes take their names (Deutsche Bank, SocGen) and pull back, narrowing their pipes``25%`((s) => {
        const narrowed = rivalPipes(sheet, boxes.submobjects, 3, 0.5);
        s.play(
          names.animate.shift(m.mul(m.RIGHT, 0.5)).setOpacity(1),
          shifted(boxes, m.mul(m.RIGHT, 0.5)),
          m.Transform(lines, narrowed),
        );
      }),
      say`Funding that lenders do not renew`,
      show`the pipes close; both of their slabs leave the column``25%`((s) => {
        shut = rivalPipes(sheet, boxes.submobjects, 0.5, 0.5).setOpacity(0);
        [anims, leaving] = depart(sheet, ropes, gone, ["_f1", "_f2"], loansAnd(4), liab(["_r1", "_d1"], []));
        s.play(anims, m.Transform(lines, shut));
        tidy(s, leaving);
        s.remove(lines);
      }),
      say`drains cash from any bank, just like a departing customer.`,
      show`the cash slice drops by the same amount as the two slabs``25%`((s) => {
        s.play(rivals.animate.shift(m.mul(m.RIGHT, 1.6)).setOpacity(0));
        s.remove(rivals);
        s.remove(boxes);
        s.remove(names);
      }),

      paragraph`emergency liquidity refills cash and stops forced sales, but leaves the loss and does not stop funders leaving.`(
        { sources: [NOTES] },
      ),
      say`Emergency money can refill a bank's cash slice and`,
      show`the Credit Suisse tag from cue 4 fades (any bank again); a violet emergency pipe from above pours into the cash slice; a matching emergency slab joins the right column``25%`(
        (s) => {
          CENTRAL = kit.row("_cb", 14, kit.VIOLET);
          const liab5 = liab(["_r1", "_d1"], [CENTRAL]);
          const cashLo = sheet.base() + 30 * UNIT + 0.18; // just above the loans: the slice's left edge
          const bend = left - w - 0.7;
          const route: m.Point[] = [
            [-6.7, 1.5],
            [bend, 1.5],
            [bend, cashLo],
            [left - w, cashLo],
          ];
          feed = kit.flowPipe(route, kit.VIOLET, 14, 0.4);
          flow = kit.Stream(route, kit.CASH, { dots: 6, period: 1.2 });
          s.play(m.FadeOut(cs), m.FadeIn(feed), sheet.to({ assets: loansAnd(18), liabilities: liab5 }));
          s.add(flow);
        },
      ),
      say`stop the forced sales. But it`,
      show`the loan block halfway to the market slides back into the column``25%`((s) => {
        s.play(shifted(sheet.block("_l1"), m.mul(m.LEFT, 0.6)).setRateFunc(m.thereAndBack));
      }),
      say`cannot repair the loss already taken, or`,
      show`the cushion stays at its thinned height; a ruler shows the missing piece still missing``25%`((s) => {
        const [ey0, ey1] = sheet.span("equity");
        full = kit.ruler(ey0, ey1 + 6 * UNIT, right + w + 0.35, kit.EQUITY, 0.14);
        missing = m
          .Rectangle({ width: sheet.colW(), height: 6 * UNIT })
          .setStroke(kit.LOSS, { width: 2.5, opacity: 1 })
          .setFill(kit.LOSS, { opacity: kit.LOSS_FILL })
          .moveTo([right, ey1 + 3 * UNIT]);
        s.play(m.FadeOut(market), m.FadeIn(full), m.Create(missing));
      }),
      say`make customers and lenders stay.`,
      show`depositor figures keep walking off with their slabs while the pipe runs``25%`((s) => {
        walker = need(people, "_d1");
        const [blocks, withdrawAnims] = sheet.withdraw(
          ["_d1"],
          { assets: loansAnd(12), liabilities: liab(["_r1"], [CENTRAL]) },
          m.mul(m.RIGHT, 3),
          [],
        );
        gone.push(["_d1", blocks.submobjects[0]]);
        const walkerRope = need(ropes, "_d1");
        s.play(
          m.FadeOut(full),
          m.FadeOut(missing),
          withdrawAnims,
          shifted(walker, m.mul(m.RIGHT, 2.6)),
          walkerRope.animate.setOpacity(0),
        );
        s.remove(blocks);
        s.remove(walkerRope);
      }),

      paragraph`the host doubted that about $54 billion of emergency liquidity would be enough for Credit Suisse.`({
        sources: [NOTES],
      }),
      say`For Credit Suisse, the host doubted that about fifty-four billion dollars of emergency liquidity could overcome the collapse in confidence.`,
      show`the Credit Suisse tag returns; the emergency pipe is tagged with the amount; a "Host's view" tag sits beside the leaving figures``25%`(
        (s) => {
          const feedStart = feed.getStart();
          amount = m.Text("$54 billion", { fontSize: 20, color: kit.VIOLET }).nextTo(feedStart, m.UP, { buff: 0.15 });
          amount.shift([feedStart[0] - amount.left(), 0]);
          view = m.Text("Host's view", { fontSize: 19, color: kit.EQUITY }).nextTo(walker, m.UP, { buff: 0.2 });
          s.play(m.FadeIn(cs), m.FadeIn(amount), m.FadeIn(view));
        },
      ),

      paragraph`a capital ratio measures the cushion, not the cash today or tomorrow's funding.`({ sources: [NOTES] }),
      say`A strong capital figure does not settle this. In July twenty twenty-two, Credit Suisse reported a core capital ratio of`,
      show`a visible rewind: slabs, figures and cash fly back and the sheet returns to its starting shape; the rival boxes return without their names; the cushion is thick``25%`(
        (s) => {
          for (const [key, block] of gone) {
            sheet.attach(key, block);
          }
          sheet.attach("_l2", sold);
          sold.setOpacity(0);
          const returning: m.Animation[] = [];
          people.forEach(([key, f], i) => {
            if (key !== "_d1") {
              f.setOpacity(0);
              s.add(f);
            }
            const h = home[i];
            returning.push(f.animate.moveTo(h).setOpacity(1));
          });
          crowds.forEach(([key, item], i) => {
            if (key !== "_r1") {
              item.setOpacity(0);
              s.add(item);
            }
            const h = crowdHome[i];
            returning.push(item.animate.moveTo(h).setOpacity(1));
          });
          const oldRope = need(ropes, "_r1");
          s.play(
            m.FadeOut(feed),
            flow.rate.animate.setValue(0),
            flow.opacity.animate.setValue(0),
            m.FadeOut(amount),
            m.FadeOut(view),
            m.FadeOut(oldRope),
            sheet.to({ assets: START_ASSETS, liabilities: START_LIAB }),
            returning,
          );
          s.remove(flow);
          s.remove(oldRope);
          ropes = makeRopes(sheet);
          // The rival boxes return without their names: this paragraph does not name them, and the
          // ratio and its date need the room among the labels on screen.
          rivals = rivalsBoxes();
          frames = rivals.submobjects.map((r) => r.submobjects[0]);
          lines = rivalPipes(sheet, frames, 9, 0);
          s.play(
            ropes.map(([, r]) => m.Create(r)),
            m.FadeIn(m.VGroup(...frames)),
            m.FadeIn(lines),
          );
        },
      ),
      say`thirteen and a half percent.`,
      show`a 13.5% tag and a July 2022 date attach beside the cushion``25%`((s) => {
        [eb, et] = sheet.span("equity");
        ratio = m.Text("13.5%", { fontSize: 22, color: kit.EQUITY, weight: m.BOLD }).moveTo([right, et + 0.3]);
        const july = kit.dateTag("July 2022");
        s.play(m.FadeIn(ratio), m.FadeIn(july));
      }),
      say`A ratio measures the cushion. It does not show`,
      show`a ruler measures the cushion's thickness``25%`((s) => {
        const measure = kit.ruler(eb, et, right + w + 0.3, kit.EQUITY, 0.14);
        s.play(m.FadeIn(measure));
        tagged = m.VGroup(measure, ratio);
      }),
      say`today's cash, or`,
      show`depositor figures pull slabs and the cash slice drains toward zero; the cushion and its ruler do not move``25%`(
        (s) => {
          [anims, leaving] = depart(sheet, ropes, gone, SLABS, withCash(8), liab(["_r1", "_r2", "_f1", "_f2"], []));
          s.play(anims, shifted(tagged, m.mul(m.DOWN, 24 * UNIT)));
          tidy(s, leaving);
        },
      ),
      say`whether lenders will keep lending.`,
      show`the rival banks' pipes close and their slabs leave; the cushion still does not move``25%`((s) => {
        shut = rivalPipes(sheet, frames, 0.5, 0.5).setOpacity(0);
        [anims, leaving] = depart(sheet, ropes, gone, ["_f1", "_f2"], withCash(0), liab(["_r1", "_r2"], []));
        s.play(anims, m.Transform(lines, shut), shifted(tagged, m.mul(m.DOWN, 8 * UNIT)));
        tidy(s, leaving);
        s.remove(lines);
      }),
    ];
  },
});
