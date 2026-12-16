// `m.Image`: what `probePicture` reads of each file, and what `aula check` says of a picture
// that cannot be drawn, at the line of the call.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, test } from "vitest";

import {
  fileAsset,
  MAX_PICTURE_BYTES,
  MAX_PICTURE_PIXELS,
  probePicture,
  type Picture,
  type Host,
  v8Frames,
} from "aula-engine";
import {
  checkChapter,
  AulaChapter,
  AulaVideo,
  m,
  paragraph,
  say,
  show,
  type TimelineItem,
  type Rule,
  AulaThumbnail,
} from "../src/index.ts";
import { resolvedVideo, lazy } from "./test-inputs.ts";

const FIXTURE = new URL("../../../fixtures/image-scene/pictures/", import.meta.url);
const example = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(name, FIXTURE)));

const source = (bytes: Uint8Array) => ({ size: bytes.length, read: () => bytes });
const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const probe = (bytes: Uint8Array) => probePicture(source(bytes));
const picture = (bytes: Uint8Array): Picture => {
  const found = probe(bytes);
  if (typeof found === "string") throw new Error(found);
  return found;
};

const join = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

const be32 = (n: number): Uint8Array => Uint8Array.of(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);

/** An APP1 segment of a JPEG file with the EXIF orientation `orientation`. */
const exif = (orientation: number): Uint8Array => {
  const tiff = Uint8Array.of(
    0x4d,
    0x4d,
    0,
    0x2a,
    0,
    0,
    0,
    8,
    0,
    1,
    0x01,
    0x12,
    0,
    3,
    0,
    0,
    0,
    1,
    0,
    orientation,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  );
  const data = join(text("Exif\0\0"), tiff);
  return join(Uint8Array.of(0xff, 0xe1, 0, data.length + 2), data);
};

/** An SVG file with `inside` in its root, which has the attributes `root`. */
const svg = (inside: string, root: string): Uint8Array =>
  text(`<svg xmlns="http://www.w3.org/2000/svg" ${root}>${inside}</svg>`);

describe("the formats", () => {
  test("a PNG, a JPEG and a WebP file are read as they are", () => {
    for (const [file, mime] of [
      ["photo.png", "image/png"],
      ["photo.jpg", "image/jpeg"],
      ["photo.webp", "image/webp"],
    ] as const) {
      const bytes = example(file);
      const found = picture(bytes);
      expect([found.mime, found.width, found.height]).toEqual([mime, 480, 300]);
      expect(found.bytes).toBe(bytes);
    }
  });

  test("a GIF is cut after its first frame, and the file keeps its size", () => {
    const bytes = example("badge.gif");
    const found = picture(bytes);
    expect([found.mime, found.width, found.height]).toEqual(["image/gif", 240, 240]);
    expect(found.bytes.length).toBeLessThan(bytes.length);
    expect(found.bytes.at(-1)).toBe(0x3b);
    expect([...found.bytes].filter((b, i) => b === 0x2c && i > 13).length).toBeGreaterThanOrEqual(1);
  });

  test("an SVG file has the size that it says", () => {
    const found = picture(example("diagram.svg"));
    expect([found.mime, found.width, found.height]).toEqual(["image/svg+xml", 360, 240]);
  });

  test("an SVG file with a viewBox and no size has the size of its viewBox", () => {
    const found = picture(
      text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><rect width="5" height="5"/></svg>'),
    );
    expect([found.width, found.height]).toEqual([120, 80]);
  });

  test("a PNG with animation chunks loses them", () => {
    const png = example("photo.png");
    const ihdrEnd = 8 + 8 + 13 + 4;
    const chunk = (type: string, data: Uint8Array): Uint8Array => join(be32(data.length), text(type), data, be32(0));
    const animated = join(
      png.subarray(0, ihdrEnd),
      chunk("acTL", new Uint8Array(8)),
      chunk("fcTL", new Uint8Array(26)),
      png.subarray(ihdrEnd, png.length - 12),
      chunk("fdAT", new Uint8Array(8)),
      png.subarray(png.length - 12),
    );
    const found = picture(animated);
    expect(found.bytes).toEqual(png);
  });
});

describe("the files that aula refuses", () => {
  test("a file of no known format", () => {
    expect(probe(text("hello"))).toContain("has an unknown format: aula draws PNG, JPEG, WebP, GIF");
    const clip = new Uint8Array(readFileSync(new URL("../../embed-clip/clips/demo.mp4", FIXTURE)));
    expect(probe(clip)).toContain("unknown format");
  });

  test("a file that is cut short", () => {
    expect(probe(example("photo.png").subarray(0, 100))).toContain("cut short");
    expect(probe(example("photo.jpg").subarray(0, 100))).toContain("cut short");
    expect(probe(example("badge.gif").subarray(0, 40))).toContain("cut short");
  });

  test("a file that is too large or has too many pixels", () => {
    expect(probePicture({ size: MAX_PICTURE_BYTES + 1, read: () => new Uint8Array() })).toBe(
      "is 10.0 MB, and the limit is 10.0 MB",
    );
    const png = example("photo.png").slice();
    png.set(be32(8000), 16);
    png.set(be32(8000), 20);
    expect(probe(png)).toBe(`is 8000×8000 pixels, and the limit is ${String(MAX_PICTURE_PIXELS / 1_000_000)} million`);
  });

  test("an animated WebP", () => {
    const header = text("RIFF\0\0\0\0WEBPVP8X");
    const body = Uint8Array.of(10, 0, 0, 0, 0x02, 0, 0, 0, 7, 0, 0, 7, 0, 0);
    expect(probe(join(header, body))).toContain("animated WebP");
  });

  test("a JPEG with an EXIF orientation, and a JPEG that says upright", () => {
    const jpeg = example("photo.jpg");
    const withExif = (orientation: number): Uint8Array =>
      join(jpeg.subarray(0, 2), exif(orientation), jpeg.subarray(2));
    expect(probe(withExif(6))).toContain("has an EXIF orientation (6)");
    expect(picture(withExif(1)).width).toBe(480);
  });

  test("an SVG file whose picture depends on the viewer", () => {
    expect(probe(svg("<script>alert(1)</script>", 'width="10" height="10"'))).toContain("<script>");
    expect(probe(svg('<foreignObject width="1" height="1"/>', 'width="10" height="10"'))).toContain("<foreignObject>");
    expect(
      probe(svg('<rect width="1" height="1"><animate attributeName="x" to="2"/></rect>', 'width="10" height="10"')),
    ).toContain("animation");
    expect(probe(svg("<style>@keyframes a{}</style>", 'width="10" height="10"'))).toContain("@keyframes");
    expect(probe(svg('<image href="data:image/png;base64,AAAA"/>', 'width="10" height="10"'))).toContain("<image>");
    expect(probe(svg('<text x="1" y="1">hi</text>', 'width="10" height="10"'))).toContain("text");
    expect(probe(svg('<use href="other.svg#a"/>', 'width="10" height="10"'))).toContain("refers to another file");
    expect(probe(svg('<rect fill="url(http://a/b)" width="1" height="1"/>', 'width="10" height="10"'))).toContain(
      "refers to another file",
    );
    expect(
      probe(
        svg(
          '<defs><linearGradient id="g"/></defs><rect fill="url(#g)" width="1" height="1"/>',
          'width="10" height="10"',
        ),
      ),
    ).toMatchObject({
      width: 10,
    });
    expect(probe(svg("", 'width="50%" height="10"'))).toContain("not both a number of pixels");
    expect(probe(svg("", ""))).toContain("has no size");
  });
});

const theme: m.ThemePart = {
  picture: {
    background: "#000000",
    heading: "#FFFFFF",
    accent: "#FFFF00",
    docked: "#888888",
    headingSize: 52,
    kickerSize: 20,
    dockedSize: 24,
    numberSize: 16,
  },
};

/** The files of the host, by their names. */
const files = new Map<string, Uint8Array>([
  ["pictures/photo.png", example("photo.png")],
  ["pictures/diagram.svg", example("diagram.svg")],
  ["pictures/logo.svg", example("logo.svg")],
  ["broken.svg", text('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect')],
  ["empty.svg", text('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"></svg>')],
  ["notes.txt", text("not a picture")],
  ["huge.png", new Uint8Array(MAX_PICTURE_BYTES + 1)],
]);

const host: Host = {
  frames: v8Frames,
  // A frame's file is an absolute path; a file of `files` keeps its name.
  name: (file) => (file.startsWith("/") ? path.basename(file) : file),
  exists: () => true,
  media: (file) => {
    const found = [...files].find(([name]) => file === name || file.endsWith(`/${name}`));
    return found == null ? undefined : { size: found[1].length, read: () => found[1] };
  },
};

/** What `aula check` says of a one-chapter project whose move makes the picture `given`, as
 * `severity line: message`. */
async function check(given: string): Promise<string[]> {
  const timeline = (): TimelineItem[] => [
    paragraph({}, {}),
    say`A picture shows.`,
    show`the picture fades in``25%`((s) => {
      s.play(m.FadeIn(m.Image(fileAsset(given))));
    }),
  ];
  const chapter = AulaChapter({ id: "pictures", heading: say`Pictures`, metaphor: "a frame", camera: "off", timeline });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "pictures",
      music: false,
      title: say`Pictures`,
      theme,
      chapters: [lazy(chapter)],
    }),
  );
  return checkChapter(project, 1, { host }).diagnostics.map(
    (d) => `${d.severity} ${String(d.location?.line)}: ${d.message}`,
  );
}

/** The pixels of each side in the export of the pictures of the stage that a rule sees, after
 * each play of a chapter whose move scales the SVG logo by `scale`. */
async function sized(scale: number): Promise<string[]> {
  const seen: string[] = [];
  const pixels: Rule = {
    id: "pixels",
    options: {},
    create: () => ({
      play(stage) {
        for (const p of stage.pictures)
          seen.push(`${p.file}: ${p.exportPixels.map((side) => side.toFixed(0)).join("×")}`);
      },
    }),
  };
  const timeline = (): TimelineItem[] => [
    paragraph({}, {}),
    say`A picture grows.`,
    show`the picture grows``25%`((s) => {
      const logo = m.Image(fileAsset("pictures/logo.svg"));
      s.add(logo);
      s.play(logo.animate.scale(scale));
    }),
  ];
  const chapter = AulaChapter({
    id: "pictures",
    heading: say`Pictures`,
    metaphor: "a frame",
    camera: "push-in",
    timeline,
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "pictures",
      music: false,
      title: say`Pictures`,
      theme: { ...theme, ruleSet: [pixels] },
      chapters: [lazy(chapter)],
    }),
  );
  checkChapter(project, 1, { host });
  return seen;
}

describe("aula check", () => {
  test("a picture of the video folder is checked with no problem", async () => {
    expect(await check("pictures/photo.png")).toEqual([]);
    expect(await check("pictures/diagram.svg")).toEqual([]);
  });

  test("an SVG with a linear gradient is a picture", async () => {
    expect(await check("pictures/logo.svg")).toEqual([]);
  });

  test("an SVG that resvg cannot read, or that draws nothing, is an error at the call", async () => {
    const [broken] = await check("broken.svg");
    expect(broken).toMatch(
      /^error 254: video pictures, chapter pictures: Image: "broken\.svg" does not parse as SVG: /,
    );
    const [empty] = await check("empty.svg");
    expect(empty).toMatch(/^error 254: video pictures, chapter pictures: Image: "empty\.svg" draws nothing: /);
  });

  test("a missing file, a file that is not a picture and a file that is too large are errors at the call", async () => {
    expect(await check("pictures/missing.png")).toMatchInlineSnapshot(`
      [
        "error 254: video pictures, chapter pictures: m.Image: no file "pictures/missing.png"",
      ]
    `);
    expect(await check("notes.txt")).toMatchInlineSnapshot(`
      [
        "error 254: video pictures, chapter pictures: m.Image: "notes.txt" is not a picture: PNG, JPEG, WebP, GIF or SVG",
      ]
    `);
    expect(await check("huge.png")).toMatchInlineSnapshot(`
      [
        "error 254: video pictures, chapter pictures: m.Image: "huge.png" is 10.0 MB, and the limit is 10.0 MB",
      ]
    `);
  });

  test("the facts of a picture give the pixels of each side in the export, with the most zoom of the camera", async () => {
    // 2 units high and 4 wide: 360 pixels across in the 720p export (60.05 a unit), times 1.04 for
    // the most zoom of the camera. The rule picture-too-large of @beff/aula-method reads them.
    expect(await sized(30)).toEqual(["pictures/logo.svg: 11241×5620"]);
  });

  test("a picture made where no chapter runs is an error", () => {
    expect(() => m.Image(fileAsset("pictures/photo.png"))).toThrow("called outside a chapter");
  });
});
