import { m, AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

const { arrow, tag } = kit.aula;
const { EQUITY: CODE, FAINT, DIM: GREY, LIAB: HOST, INK, ASSET: TEXT } = kit;

/** The tray centres and their height: four trays in a row across the middle. */
const TX = [-4.9, -1.65, 1.65, 4.9];
const TY = 0.35;
const TRAY_W = 2.4;
const TRAY_H = 2.2;

/** One open tray: a grey outline with a rim line near its top. */
function tray(center: m.Point): m.Mobject {
  const [x, y] = center;
  const body = m
    .RoundedRectangle({ width: TRAY_W, height: TRAY_H, cornerRadius: 0.1 })
    .setStroke(GREY, { width: 2.5 })
    .setFill(FAINT, { opacity: 0.6 })
    .moveTo(center);
  const rim = m.Line([x - TRAY_W / 2, y + TRAY_H / 2 - 0.3], [x + TRAY_W / 2, y + TRAY_H / 2 - 0.3]).setStroke(GREY, {
    width: 2,
  });
  return m.VGroup(body, rim);
}

/** A grey source page at `center`. */
const page = (center: m.Point): m.Mobject => kit.document(GREY, 0.52, 0.66).moveTo(center);

/** A teal say tile with two word lines, centred at `center`. */
function sayTile(center: m.Point): m.Mobject {
  const [x, y] = center;
  const w = 1.7;
  const body = m
    .RoundedRectangle({ width: w, height: 0.36, cornerRadius: 0.06 })
    .setStroke(TEXT, { width: 2.5 })
    .setFill(TEXT, { opacity: 0.22 })
    .moveTo(center);
  const lines = [0.62, 0.42].map((f, i) =>
    m.Line([x - w / 2 + 0.18, y + 0.08 - i * 0.16], [x - w / 2 + 0.18 + f * w, y + 0.08 - i * 0.16]).setStroke(TEXT, {
      width: 3,
    }),
  );
  return m.VGroup(body, ...lines);
}

/** An amber note tile at `center`: its body and the empty socket at its right. */
function noteTile(center: m.Point, height: number): { group: m.Mobject; socket: m.Point } {
  const [x, y] = center;
  const body = m
    .RoundedRectangle({ width: 1.7, height, cornerRadius: 0.06 })
    .setStroke(CODE, { width: 2.5 })
    .setFill(CODE, { opacity: 0.18 })
    .moveTo(center);
  const socketC: m.Point = [x + TRAY_W / 2 - 0.45, y];
  const socket = m
    .RoundedRectangle({ width: 0.3, height: 0.28, cornerRadius: 0.04 })
    .setStroke(CODE, { width: 2 })
    .moveTo(socketC);
  return { group: m.VGroup(body, socket), socket: socketC };
}

/** An amber plug: a solid block that fits a socket. */
const plug = (center: m.Point): m.Mobject =>
  m
    .RoundedRectangle({ width: 0.3, height: 0.28, cornerRadius: 0.04 })
    .setStroke(CODE, { width: 0 })
    .setFill(CODE, { opacity: 1 })
    .moveTo(center);

/** A small framed picture inside a wide tile: a frame, a mountain triangle and a sun dot. */
function framedPicture(center: m.Point): m.Mobject {
  const [x, y] = center;
  const frame = m.Rectangle({ width: 1.5, height: 0.58 }).setStroke(INK, { width: 2 }).moveTo(center);
  const mountain = m
    .Polygon([x - 0.55, y - 0.24], [x - 0.2, y + 0.16], [x + 0.05, y - 0.24])
    .setStroke(INK, { width: 2 })
    .setFill(INK, { opacity: 0.35 });
  const sun = m.Dot([x + 0.45, y + 0.12], { radius: 0.06 }).setColor(INK);
  return m.VGroup(frame, mountain, sun);
}

export default AulaChapter({
  id: "four-assets-one-chain",
  heading: say`Four assets, one chain`,
  metaphor:
    "a chain of four open trays running left to right — source pages, teal text tiles, amber note tiles and amber plugs — linked tray to tray, with a wide frame around the whole chain standing apart from it.",
  camera: "drift",
  timeline: () => {
    const trays = TX.map((x) => tray([x, TY]));
    const arrows = [0, 1, 2].map((i) =>
      arrow([(TX[i] ?? 0) + TRAY_W / 2 + 0.05, TY + 1.35], [(TX[i + 1] ?? 0) - TRAY_W / 2 - 0.05, TY + 1.35], GREY),
    );
    const pulse = m.Dot([TX[0] ?? 0, TY + 1.35], { radius: 0.09 }).setColor(INK);

    const pages = m.VGroup(
      page([TX[0] ?? 0, TY + 0.25]),
      page([(TX[0] ?? 0) + 0.16, TY + 0.38]),
      page([(TX[0] ?? 0) + 0.32, TY + 0.51]),
    );
    const page4 = page([(TX[0] ?? 0) + 0.34, TY - 0.42]);
    const docInT4 = kit.document(GREY, 0.72, 0.34).moveTo([TX[3] ?? 0, TY - 0.9]);

    const barY = TY + 0.48;
    const bar = m
      .Rectangle({ width: 1.7, height: 0.09 })
      .setStroke(GREY, { width: 0 })
      .setFill(GREY, { opacity: 1 })
      .moveTo([TX[1] ?? 0, barY]);
    const tile1 = sayTile([TX[0] ?? 0, TY + 0.02]);
    const tile1Slot: m.Point = [TX[1] ?? 0, TY + 0.02];
    const tile2 = sayTile([TX[1] ?? 0, TY - 0.44]);
    const tile3 = sayTile([TX[1] ?? 0, TY - 0.9]);
    const mechTag = tag("mechanism", 16);
    const srcTag = tag("sources", 16);
    const tags = m.VGroup(mechTag, srcTag);
    mechTag.moveTo([TX[1] ?? 0, TY + 0.82]);
    srcTag.nextTo(mechTag, m.RIGHT, { buff: 0.12 });
    tags.shift([(TX[1] ?? 0) - tags.getCenter()[0], 0]);
    tags.shift([0, 1.15]);

    const nt1 = noteTile([TX[2] ?? 0, TY + 0.45], 0.75);
    const nt2 = noteTile([TX[2] ?? 0, TY - 0.45], 0.5);
    const picture = framedPicture(nt1.group.getCenter());
    const ring = m
      .Ellipse({ width: 3.1, height: 2.75 })
      .setStroke(HOST, { width: 2.5 })
      .moveTo([TX[2] ?? 0, TY])
      .scale(1.25, { aboutPoint: [TX[2] ?? 0, TY] });
    const pieC: m.Point = [(TX[2] ?? 0) + 0.82, TY - 0.92];
    const pie = m.Circle({ radius: 0.16 }).setStroke(CODE, { width: 2 }).moveTo(pieC);
    const wedge = m
      .Sector({ radius: 0.16, angle: m.PI / 2 })
      .setStroke(CODE, { width: 0 })
      .setFill(CODE, { opacity: 0.85 })
      .moveTo(pieC);

    const at1 = noteTile([TX[3] ?? 0, TY + 0.45], 0.75);
    const at2 = noteTile([TX[3] ?? 0, TY - 0.45], 0.5);
    const plugs = [at1.socket, at2.socket].map((c) => plug([c[0] + 0.85, c[1]]));

    const lookFrame = m
      .RoundedRectangle({ width: 11.6, height: 3.3, cornerRadius: 0.16 })
      .setStroke(GREY, { width: 3 })
      .moveTo([0, TY]);
    const flatFrame = m
      .RoundedRectangle({ width: 11.6, height: 0.9, cornerRadius: 0.16 })
      .setStroke(GREY, { width: 3 })
      .moveTo([0, TY - 1.7]);

    return [
      paragraph`a video is a chain of four assets, and each asset is made from the one before it.`({
        sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video/SKILL.md"],
      }),
      say`Four assets make one video, one from another.`,
      show`four open trays link left to right, holding source pages, teal text tiles, amber note tiles and amber plugs``40%`(
        (s) => {
          s.play(m.LaggedStart(...trays.map((t) => m.FadeIn(t)), { lagRatio: 0.3 }));
        },
      ),
      say`The sources come first, then the script, then the storyboard, and then the animation.`,
      show`arrows grow from each tray to the next, and a pulse runs along the chain``60%`((s) => {
        s.play(m.LaggedStart(...arrows.map((a) => m.Create(a)), { lagRatio: 0.3 }), m.FadeIn(pulse, { runTime: 0.3 }));
        s.play(
          m.UpdateFromAlphaFunc(
            pulse,
            (d, a) => d.moveTo([(TX[0] ?? 0) + a * ((TX[3] ?? 0) - (TX[0] ?? 0)), TY + 1.35]),
            { rateFunc: m.linear },
          ),
        );
        s.play(m.FadeOut(pulse));
      }),
      say`Every asset is made from the one before it, all along the chain.`,

      paragraph`the sources are word-for-word extracts in a notes folder for the video, and the script states only what they say.`(
        {
          sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video-research/SKILL.md"],
        },
      ),
      say`The first asset carries every source, and their extracts sit word for word in a notes folder for the video.`,
      show`a stack of grey source pages drops into the first tray``25%`((s) => {
        pages.shift([0, 1.5]);
        s.play(m.FadeIn(pages, { runTime: 0.4 }));
        s.play(pages.animate.moveTo([(TX[0] ?? 0) + 0.16, TY + 0.38]));
      }),
      say`The script says nothing beyond what the extracts say.`,
      show`a teal tile copies itself from the source pages into the next tray``25%`((s) => {
        s.play(m.FadeIn(tile1, { runTime: 0.4 }));
        s.play(tile1.animate.moveTo(tile1Slot));
      }),
      say`Every source opens on its own page, with its address at the top.`,

      paragraph`the script is the chapters, each paragraph with its mechanism and its sources, and each say item with the next spoken words.`(
        {
          sources: [
            "packages/aula-method/METHOD.md",
            "packages/aula-method/RULES.md",
            "packages/aula-method/skills/aula-video/SKILL.md",
          ],
        },
      ),
      say`The script carries all of the chapters and all of the spoken words. Each paragraph names its mechanism and its sources.`,
      show`teal say tiles with word lines stack up inside the second tray, under a thin grey paragraph bar``40%`(
        (s) => {
          s.play(m.LaggedStart(m.FadeIn(bar), m.FadeIn(tile2), m.FadeIn(tile3), { lagRatio: 0.3 }));
        },
      ),
      say`Each say item holds the next words of the narration.`,
      show`a small mechanism tag and a sources tag clip onto the paragraph bar``25%`((s) => {
        s.play(m.Succession(m.FadeIn(tags, { runTime: 0.3 }), tags.animate.shift([0, -1.15])));
      }),
      say`Every paragraph has one idea and one picture, in two to four sentences.`,

      paragraph`the storyboard is the visual idea in the header, each chapter metaphor and camera, and each show note with its timing.`(
        {
          sources: ["packages/aula-method/METHOD.md", "packages/aula-method/RULES.md"],
        },
      ),
      say`The storyboard holds the visual plan, in the header, with its own recurring objects, symbols and colours.`,
      show`amber note tiles with empty sockets stack inside the third tray``40%`((s) => {
        s.play(m.LaggedStart(m.FadeIn(nt1.group), m.FadeIn(nt2.group), { lagRatio: 0.3 }));
      }),
      say`Every chapter carries a metaphor and a camera of its own.`,
      show`a picture frame fills one note tile, and a thin ring settles around the tray``40%`((s) => {
        s.play(m.Create(picture));
        s.play(m.FadeIn(ring, { runTime: 0.4 }));
        s.play(ring.animate.scale(0.8, { aboutPoint: [TX[2] ?? 0, TY] }));
      }),
      say`Each show item keeps a note and a timing.`,
      show`a timing wedge grows in one note tile to a quarter of a small pie beside it``25%`((s) => {
        s.play(m.Create(pie), m.GrowFromCenter(wedge));
      }),

      paragraph`the animation is the function of each show item, and the kit functions behind recurring objects.`({
        sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video/SKILL.md"],
      }),
      say`The animation holds the code that draws each move. Each show item carries a function.`,
      show`amber plugs slide into the empty sockets of the note tiles in the fourth tray``40%`((s) => {
        s.play(m.LaggedStart(m.FadeIn(at1.group), m.FadeIn(at2.group), { lagRatio: 0.3 }));
        s.play(m.LaggedStart(...plugs.map((p) => p.animate.shift([-0.85, 0])), { lagRatio: 0.3 }));
      }),
      say`A kit function draws each recurring object, so the object looks the same in every chapter.`,
      show`the same grey document grows in two trays at once, identical in both``40%`((s) => {
        s.play(m.GrowFromCenter(page4), m.GrowFromCenter(docInT4));
      }),
      say`Every move draws on its note alone, and on nothing more.`,

      paragraph`the look sits outside the chain in the video module, and changing it rewrites no script and no note.`({
        sources: ["packages/aula-method/METHOD.md"],
      }),
      say`One asset stands apart from the chain: theme, voice, music and title sit in the video module, with all of their colours.`,
      show`a wide grey frame draws around all four trays, with no arrow touching the chain``40%`((s) => {
        s.play(m.Create(lookFrame, { runTime: 3 }));
      }),
      say`A change rewrites no script and no note, and every picture comes out again.`,
      show`the frame lifts clear of the chain and settles below it, still unlinked``40%`((s) => {
        s.play(m.Transform(lookFrame, flatFrame));
      }),
    ];
  },
});
