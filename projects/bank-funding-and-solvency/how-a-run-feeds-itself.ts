import { m, defineChapter, say, show } from "@beff/aula";

import { kit } from "example-kit";
import { paragraph } from "./paragraph.ts";

const EPISODE_345 = "library/rompiendo-la-banca/2023-03-19-episodio-345-manana-no-abre/summary-en.md";
const EPISODE_345_TRANSCRIPT = "library/rompiendo-la-banca/2023-03-19-episodio-345-manana-no-abre/transcript.md";
const WIKI = "wiki/rompiendo/bank-funding-and-solvency.md";
const EPISODE_322 = "library/rompiendo-la-banca/2022-10-09-episodio-322-marge-no-voy-a-mentirte/summary-en.md";

// A run on one bank: every withdrawal takes cash and an equal deposit slab, a forced
// sale realizes a loss that comes out of the cushion, and emergency money refills cash
// without repairing the loss.

const UNIT = 0.06;
const SLABS = ["_d1", "_d2", "_d3", "_d4"];

/** A keyed list: `[key, mobject]` pairs. */
type Keyed = [string, m.Mobject][];

const get = (items: Keyed, key: string): m.Mobject | null => {
  const found = items.find(([name]) => name === key);
  return found === undefined ? null : found[1];
};

/** The mobject of `key`, which the chapter knows is in `items`. */
const need = (items: Keyed, key: string): m.Mobject => {
  const found = get(items, key);
  if (found === null) {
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
const tie = (sheet: kit.BalanceSheet, key: string, who: m.Mobject) => {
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

const rivalPipes = (sheet: kit.BalanceSheet, boxes: m.Mobject[], width: number, pull: number) =>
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

export default defineChapter({
  heading: "How a run feeds itself",
  metaphor:
    "a bank's two-column balance sheet with its funders tied on: large depositor figures roped to deposit slabs, rival banks piped into the right column, and a market box beside the loans where forced sales happen. Every funder who leaves detaches its slab and takes the same amount of cash. The sheet carries the Credit Suisse tag only where the narration speaks about Credit Suisse (cues 1, 4, 5, 6); the general mechanism (cues 2 and 3) plays on the same sheet untagged.",
  rows: () => {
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
    const liab = (keys: string[], extra: kit.Row[]) => START_LIAB.filter((r) => keys.includes(r.name)).concat(extra);

    /** The first three starting assets (loans and the sale slab) and `cash`. */
    const withCash = (cash: number) => START_ASSETS.slice(0, 3).concat([kit.row("cash", cash, kit.CASH)]);

    /** The loans and `cash` (after the sale). */
    const loansAnd = (cash: number) => LOANS.concat([kit.row("cash", cash, kit.CASH)]);

    const sheet = kit.BalanceSheet(START_ASSETS, START_LIAB, {
      unit: UNIT,
      center: [-2.4, -0.7],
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
    const makeRopes = (target: kit.BalanceSheet) =>
      people.concat(crowds).map(([key, f]): [string, m.Mobject] => [key, tie(target, key, f)]);

    // Slabs leave with whoever pulls them while cash drops: one coupled move. Returns
    // the animations and what to remove after the move.
    const depart = (
      target: kit.BalanceSheet,
      tied: Keyed,
      departed: Keyed,
      keys: string[],
      assets: kit.Row[],
      liabilities: kit.Row[],
    ): [m.Animation[], m.Mobject[]] => {
      const carriers = keys
        .flatMap((key) => [get(people, key), get(crowds, key), get(tied, key)])
        .filter((mob) => mob !== null);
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
    let CENTRAL: kit.Row;
    let feed: m.Mobject;
    let flow: kit.StreamComponent;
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
      paragraph({
        sources: [EPISODE_345, EPISODE_345_TRANSCRIPT],
        mechanism: "a few wealthy clients can drain a bank without any mass panic, and they bring others along.",
        labels: ["Credit Suisse", "March 2023", "cash", "loans", "equity", "wealthy clients", "schematic units"],
      }),
      say("In mid-March twenty twenty-three, discussing Credit Suisse, the host pointed out that"),
      show("the date tag and the bank name set; the balance sheet appears with a tall cash slice", (s) => {
        s.play(m.FadeIn(sheet), m.FadeIn(cs), m.FadeIn(date), m.FadeIn(schematic), { runTime: 0.9 });
      }),
      say("a bank serving wealthy clients does not need a mass panic."),
      show(
        "the deposits block splits into a dozen thick slabs, each roped to a large depositor figure; a thin strip at the bottom ropes to a still crowd of small figures",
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
            { runTime: 0.9 },
          );
        },
      ),
      say("A dozen worried clients can pull their own money, their companies' money, and"),
      show(
        "several large figures turn and walk right; their ropes pull taut, and their slabs begin to slide out but stay attached to the column",
        (s) => {
          step = (keys: string[]) => keys.map((key) => shifted(need(people, key), m.mul(m.RIGHT, 0.7)));
          s.play(step(["_d4", "_d3"]), { runTime: 0.9 });
        },
      ),
      say("tell their friends to follow."),
      show("more large figures turn and follow, their ropes taut too; the small crowd stays still", (s) => {
        s.play(step(["_d2", "_d1"]), { runTime: 0.8 });
      }),

      paragraph({
        sources: [WIKI],
        mechanism:
          "each withdrawal removes cash and an equal deposit; the cushion keeps its thickness; cash is what runs out.",
        labels: ["cash", "loans", "equity", "schematic units"],
      }),
      say("Every withdrawal takes cash from the left column and"),
      show(
        "the Credit Suisse and date tags fade; the pulled slabs leave with their figures and, in the same motion, the cash slice drops by their total",
        (s) => {
          [anims, leaving] = depart(
            sheet,
            ropes,
            gone,
            ["_d4"],
            withCash(26),
            liab(["_r1", "_r2", "_d1", "_d2", "_d3", "_f1", "_f2"], []),
          );
          s.play(anims, m.FadeOut(cs), m.FadeOut(date), m.FadeOut(clients), { runTime: 1.6 });
          tidy(s, leaving);
        },
      ),
      say("an equal deposit from the right."),
      show("the gaps in the right column close; both columns are now shorter by the same amount", () => {}),
      say("Watch the cushion: it rides down, but keeps its thickness."),
      show(
        "a ruler beside the cushion shows its old height; the cushion rides down and matches the ruler exactly",
        (s) => {
          bar = sheet.cushionRuler(0.35, kit.EQUITY);
          s.play(m.FadeIn(bar), { runTime: 0.3 });
          [anims, leaving] = depart(
            sheet,
            ropes,
            gone,
            ["_d3"],
            withCash(20),
            liab(["_r1", "_r2", "_d1", "_d2", "_f1", "_f2"], []),
          );
          s.play(anims, shifted(bar, m.mul(m.DOWN, 6 * UNIT)), { runTime: 1 });
          tidy(s, leaving);
        },
      ),
      say("What runs out first is cash."),
      show("one more slab leaves with its figure and the cash slice thins to a sliver", (s) => {
        [anims, leaving] = depart(
          sheet,
          ropes,
          gone,
          ["_d2"],
          withCash(14),
          liab(["_r1", "_r2", "_d1", "_f1", "_f2"], []),
        );
        s.play(anims, bar.animate.shift(m.mul(m.DOWN, 6 * UNIT)).setOpacity(0), { runTime: 1.2 });
        tidy(s, leaving);
        s.remove(bar);
      }),

      paragraph({
        sources: [WIKI],
        mechanism:
          "forced sales below value realize a loss that comes out of the cushion, and the thinner cushion itself drives more departures: a loop.",
        labels: ["cash", "loans", "equity", "market", "loss", "schematic units"],
      }),
      say("Short of cash, a bank may have to"),
      say("sell loans quickly, below their value."),
      show("a loan block is pushed out to the market box; a smaller cash block comes back into the cash slice", (s) => {
        market = kit.actor("market", kit.DIM, null, 19).moveTo([-6.1, -1.6]);
        const liab3 = liab(["_r1", "_r2", "_d1", "_f1", "_f2"], []);
        const atMarket = m.add(market.getTop(), m.mul(m.UP, 0.15 + 5 * UNIT));
        sold = sheet.detach("_l2");
        s.add(sold);
        const selling = LOANS.concat([kit.rowStyled("_sale", 10, kit.ASSET, "outline"), kit.row("cash", 14, kit.CASH)]);
        s.play(
          m.FadeIn(market),
          sold.animate.stretchToFitWidth(1.1, { aboutEdge: m.ORIGIN }).moveTo(atMarket),
          sheet.to({ assets: selling, liabilities: liab3 }),
          { runTime: 1 },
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
        s.play(price.animate.moveTo(cashPoint).setOpacity(0), sheet.to({ assets: soldAtLoss }), {
          runTime: 1,
        });
        s.remove(price);
      }),
      say("That difference is a real loss, and"),
      show("the missing part of the loan block stays at the market as a red piece", (s) => {
        lossLabel = m.Text("loss", { fontSize: 19, color: kit.LOSS }).nextTo(red, m.UP, { buff: 0.1 });
        s.play(m.FadeIn(lossLabel), { runTime: 0.6 });
      }),
      say("it comes straight out of the cushion. A thinner cushion frightens more depositors, and"),
      show("the red piece flies to the cushion, which thins by exactly that amount", (s) => {
        const [, e1] = sheet.span("equity");
        const sliceTop: m.Point = [right, e1 - 3 * UNIT];
        // Over the top of both columns, then down into the cap: never across the cash.
        const above = e1 + 0.45;
        const start = red.getCenter();
        s.play(kit.travel(red, [start, [start[0], above], [right, above]]), m.FadeOut(lossLabel), { runTime: 0.7 });
        const colW = sheet.colW();
        s.play(
          red.animate.stretchToFitWidth(colW, { aboutEdge: m.ORIGIN }).moveTo(sliceTop).setOpacity(0),
          sheet.to({ assets: loansAnd(18) }),
          { runTime: 0.6 },
        );
        s.remove(red);
      }),
      say("the loop turns faster."),
      show(
        "as the cushion thins, the figures nearest it turn and leave at once with their slabs, faster than before; the cash slice drops with them and the next loan block heads to the market",
        (s) => {
          [anims, leaving] = depart(sheet, ropes, gone, ["_r2"], loansAnd(12), liab(["_r1", "_d1", "_f1", "_f2"], []));
          s.play(anims, { runTime: 0.8 });
          tidy(s, leaving);
        },
      ),

      paragraph({
        sources: [EPISODE_345, EPISODE_345_TRANSCRIPT, WIKI],
        mechanism:
          "isolation: rivals limit their dealings, and for any bank, funding that is not renewed drains cash like a withdrawal.",
        labels: ["Credit Suisse", "Deutsche Bank", "SocGen", "cash", "loans", "equity", "schematic units", "market"],
      }),
      say("The host's second point was isolation. He reported that rivals, among them"),
      show(
        "the Credit Suisse tag returns; two violet bank boxes stand to the right, each with a pipe into its own slab of the right column",
        (s) => {
          rivals = rivalsBoxes();
          boxes = m.VGroup(...rivals.submobjects.map((r) => r.submobjects[0]));
          names = m.VGroup(...rivals.submobjects.map((r) => r.submobjects[1]));
          names.setOpacity(0);
          lines = rivalPipes(sheet, boxes.submobjects, 9, 0);
          s.play(m.FadeIn(cs), m.FadeIn(boxes), m.FadeIn(lines), { runTime: 0.9 });
        },
      ),
      say("Deutsche Bank and Société Générale, were limiting their dealings with Credit Suisse. For any bank,"),
      show("the boxes take their names (Deutsche Bank, SocGen) and pull back, narrowing their pipes", (s) => {
        const narrowed = rivalPipes(sheet, boxes.submobjects, 3, 0.5);
        s.play(
          names.animate.shift(m.mul(m.RIGHT, 0.5)).setOpacity(1),
          shifted(boxes, m.mul(m.RIGHT, 0.5)),
          m.Transform(lines, narrowed),
          { runTime: 1.2 },
        );
      }),
      say("funding that is not renewed drains cash"),
      show("the pipes close; both of their slabs leave the column", (s) => {
        shut = rivalPipes(sheet, boxes.submobjects, 0.5, 0.5).setOpacity(0);
        [anims, leaving] = depart(sheet, ropes, gone, ["_f1", "_f2"], loansAnd(4), liab(["_r1", "_d1"], []));
        s.play(anims, m.Transform(lines, shut), { runTime: 1.4 });
        tidy(s, leaving);
        s.remove(lines);
      }),
      say("just like a departing customer."),
      show("the cash slice drops by the same amount as the two slabs", (s) => {
        s.play(rivals.animate.shift(m.mul(m.RIGHT, 1.6)).setOpacity(0), { runTime: 0.9 });
        s.remove(rivals);
        s.remove(boxes);
        s.remove(names);
      }),

      paragraph({
        sources: [WIKI, EPISODE_345, EPISODE_345_TRANSCRIPT],
        mechanism:
          "emergency liquidity refills cash and stops forced sales, but leaves the loss and does not stop funders leaving; the host doubted it would be enough for Credit Suisse.",
        labels: ["Credit Suisse", "cash", "equity", "$54 billion", "Host's view", "schematic units", "loans", "market"],
      }),
      say("Emergency money can refill a bank's cash slice and"),
      show(
        "the Credit Suisse tag from cue 4 fades (any bank again); a violet emergency pipe from above pours into the cash slice; a matching emergency slab joins the right column",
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
          s.play(m.FadeOut(cs), m.FadeIn(feed), sheet.to({ assets: loansAnd(18), liabilities: liab5 }), { runTime: 1 });
          s.add(flow);
        },
      ),
      say("stop the forced sales. But it"),
      show("the loan block halfway to the market slides back into the column", (s) => {
        s.play(shifted(sheet.block("_l1"), m.mul(m.LEFT, 0.6)).setRateFunc(m.thereAndBack), { runTime: 1.1 });
      }),
      say("cannot repair the loss already taken, or"),
      show("the cushion stays at its thinned height; a ruler shows the missing piece still missing", (s) => {
        const [ey0, ey1] = sheet.span("equity");
        full = kit.ruler(ey0, ey1 + 6 * UNIT, right + w + 0.35, kit.EQUITY, 0.14);
        missing = m.DashedVMobject(
          m
            .Rectangle({ width: sheet.colW(), height: 6 * UNIT })
            .setStroke(kit.LOSS, { width: 2.5, opacity: 1 })
            .moveTo([right, ey1 + 3 * UNIT]),
          { numDashes: 12 },
        );
        s.play(m.FadeOut(market), m.FadeIn(full), m.Create(missing), { runTime: 1 });
      }),
      say("make customers and lenders stay. For Credit Suisse, the host doubted that"),
      show("depositor figures keep walking off with their slabs while the pipe runs", (s) => {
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
          { runTime: 1.4 },
        );
        s.remove(blocks);
        s.remove(walkerRope);
      }),
      say("about fifty-four billion dollars of emergency liquidity could overcome the collapse in confidence."),
      show(
        'the Credit Suisse tag returns; the emergency pipe is tagged with the amount; a "Host\'s view" tag sits beside the leaving figures',
        (s) => {
          const feedStart = feed.getStart();
          amount = m.Text("$54 billion", { fontSize: 20, color: kit.VIOLET }).nextTo(feedStart, m.UP, { buff: 0.15 });
          amount.shift([feedStart[0] - amount.left(), 0]);
          view = m.Text("Host's view", { fontSize: 19, color: kit.EQUITY }).nextTo(walker, m.UP, { buff: 0.2 });
          s.play(m.FadeIn(cs), m.FadeIn(amount), m.FadeIn(view), { runTime: 0.8 });
        },
      ),

      paragraph({
        sources: [EPISODE_322, WIKI],
        mechanism: "a capital ratio measures the cushion, not the cash today or tomorrow's funding.",
        labels: [
          "Credit Suisse",
          "cash",
          "equity",
          "13.5%",
          "July 2022",
          "schematic units",
          "loans",
          "Deutsche Bank",
          "SocGen",
        ],
      }),
      say(
        "A strong capital figure does not settle this either. In July twenty twenty-two, Credit Suisse reported a core capital ratio of",
      ),
      show(
        "a visible rewind: slabs, figures and cash fly back and the sheet returns to its starting shape; the cushion is thick",
        (s) => {
          flow.hide();
          s.remove(flow);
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
            m.FadeOut(amount),
            m.FadeOut(view),
            m.FadeOut(oldRope),
            sheet.to({ assets: START_ASSETS, liabilities: START_LIAB }),
            returning,
            { runTime: 1.4 },
          );
          s.remove(oldRope);
          ropes = makeRopes(sheet);
          rivals = rivalsBoxes();
          frames = rivals.submobjects.map((r) => r.submobjects[0]);
          lines = rivalPipes(sheet, frames, 9, 0);
          s.play(
            ropes.map(([, r]) => m.Create(r)),
            m.FadeIn(rivals),
            m.FadeIn(lines),
            { runTime: 0.8 },
          );
        },
      ),
      say("thirteen and a half percent."),
      show("a 13.5% tag and a July 2022 date attach beside the cushion", (s) => {
        [eb, et] = sheet.span("equity");
        ratio = m.Text("13.5%", { fontSize: 22, color: kit.EQUITY, weight: m.BOLD }).moveTo([right, et + 0.3]);
        const july = kit.dateTag("July 2022");
        s.play(m.FadeIn(ratio), m.FadeIn(july), { runTime: 0.8 });
      }),
      say("A ratio measures the cushion. It does not show"),
      show("a ruler measures the cushion's thickness", (s) => {
        const measure = kit.ruler(eb, et, right + w + 0.3, kit.EQUITY, 0.14);
        s.play(m.FadeIn(measure), { runTime: 0.6 });
        tagged = m.VGroup(measure, ratio);
      }),
      say("the cash on hand today, or"),
      show(
        "depositor figures pull slabs and the cash slice drains toward zero; the cushion and its ruler do not move",
        (s) => {
          [anims, leaving] = depart(sheet, ropes, gone, SLABS, withCash(8), liab(["_r1", "_r2", "_f1", "_f2"], []));
          s.play(anims, shifted(tagged, m.mul(m.DOWN, 24 * UNIT)), { runTime: 1.4 });
          tidy(s, leaving);
        },
      ),
      say("whether lenders will keep lending."),
      show("the rival banks' pipes close and their slabs leave; the cushion still does not move", (s) => {
        shut = rivalPipes(sheet, frames, 0.5, 0.5).setOpacity(0);
        [anims, leaving] = depart(sheet, ropes, gone, ["_f1", "_f2"], withCash(0), liab(["_r1", "_r2"], []));
        s.play(anims, m.Transform(lines, shut), shifted(tagged, m.mul(m.DOWN, 8 * UNIT)), { runTime: 1.2 });
        tidy(s, leaving);
        s.remove(lines);
      }),
    ];
  },
});
