// Manim CE's banner: ManimBanner, the logo of Manim (a circle, a square, a triangle and the
// letter M), with its animations `create` and `expand`. The letters are Manim's own SVG paths.
import {
  type Animation,
  DOWN,
  LEFT,
  ORIGIN,
  RIGHT,
  TAU,
  UP,
  Mobject,
  polyline,
  VGroup,
  add,
  easeInOutCubic,
  mul,
  raw,
  smooth,
  sub,
  wrong,
} from "./engine.ts";
import type { Point } from "./generated/interfaces/aula-engine-types.js";
import { AnimationGroup, FadeIn, Succession, UpdateFromAlphaFunc } from "./animations.ts";
import { svgPathPoints } from "./curves.ts";
import { engine } from "./load.ts";
import { Circle, Square, Triangle } from "./geometry.ts";

/** Manim's `MANIM_SVG_PATHS`: the letters M, a, n, i and m. */
const PATHS: readonly string[] = [
  "M4.64259-2.092154L2.739726-6.625156C2.660025-6.824408 2.650062-6.824408 2.381071-6.824408H.52802C.348692-6.824408 .199253-6.824408 .199253-6.645081C.199253-6.475716 .37858-6.475716 .428394-6.475716C.547945-6.475716 .816936-6.455791 1.036115-6.37609V-1.05604C1.036115-.846824 1.036115-.408468 .358655-.348692C.169365-.328767 .169365-.18929 .169365-.179328C.169365 0 .328767 0 .508095 0H2.052304C2.231631 0 2.381071 0 2.381071-.179328C2.381071-.268991 2.30137-.33873 2.221669-.348692C1.454545-.408468 1.454545-.826899 1.454545-1.05604V-6.017435L1.464508-6.027397L3.895392-.209215C3.975093-.029888 4.044832 0 4.104608 0C4.224159 0 4.254047-.079701 4.303861-.199253L6.744707-6.027397L6.75467-6.017435V-1.05604C6.75467-.846824 6.75467-.408468 6.07721-.348692C5.88792-.328767 5.88792-.18929 5.88792-.179328C5.88792 0 6.047323 0 6.22665 0H8.886675C9.066002 0 9.215442 0 9.215442-.179328C9.215442-.268991 9.135741-.33873 9.05604-.348692C8.288917-.408468 8.288917-.826899 8.288917-1.05604V-5.768369C8.288917-5.977584 8.288917-6.41594 8.966376-6.475716C9.066002-6.485679 9.155666-6.535492 9.155666-6.645081C9.155666-6.824408 9.006227-6.824408 8.826899-6.824408H6.90411C6.645081-6.824408 6.625156-6.824408 6.535492-6.615193L4.64259-2.092154ZM4.343711-1.912827C4.423412-1.743462 4.433375-1.733499 4.552927-1.693649L4.11457-.637609H4.094645L1.823163-6.057285C1.77335-6.1868 1.693649-6.356164 1.554172-6.475716H2.420922L4.343711-1.912827ZM1.334994-.348692H1.165629C1.185554-.37858 1.205479-.408468 1.225405-.428394C1.235367-.438356 1.235367-.448319 1.24533-.458281L1.334994-.348692ZM7.103362-6.475716H8.159402C7.940224-6.22665 7.940224-5.967621 7.940224-5.788294V-1.036115C7.940224-.856787 7.940224-.597758 8.169365-.348692H6.884184C7.103362-.597758 7.103362-.856787 7.103362-1.036115V-6.475716Z",
  "M1.464508-4.024907C1.464508-4.234122 1.743462-4.393524 2.092154-4.393524C2.669988-4.393524 2.929016-4.124533 2.929016-3.516812V-2.789539C1.77335-2.440847 .249066-2.042341 .249066-.916563C.249066-.308842 .71731 .139477 1.354919 .139477C1.92279 .139477 2.381071-.059776 2.929016-.557908C3.038605-.049813 3.257783 .139477 3.745953 .139477C4.174346 .139477 4.483188-.019925 4.861768-.428394L4.712329-.637609L4.612702-.537983C4.582814-.508095 4.552927-.498132 4.503113-.498132C4.363636-.498132 4.293898-.587796 4.293898-.747198V-3.347447C4.293898-4.184309 3.536737-4.712329 2.321295-4.712329C1.195517-4.712329 .438356-4.204234 .438356-3.457036C.438356-3.048568 .67746-2.799502 1.085928-2.799502C1.484433-2.799502 1.763387-3.038605 1.763387-3.377335C1.763387-3.676214 1.464508-3.88543 1.464508-4.024907ZM2.919054-.996264C2.650062-.687422 2.450809-.56787 2.211706-.56787C1.912827-.56787 1.703611-.836862 1.703611-1.235367C1.703611-1.8132 2.122042-2.231631 2.919054-2.440847V-.996264Z",
  "M2.948941-4.044832C3.297634-4.044832 3.466999-3.775841 3.466999-3.217933V-.806974C3.466999-.438356 3.337484-.278954 2.998755-.239103V0H5.339975V-.239103C4.951432-.268991 4.851806-.388543 4.851806-.806974V-3.307597C4.851806-4.164384 4.323786-4.712329 3.506849-4.712329C2.909091-4.712329 2.450809-4.433375 2.082192-3.845579V-4.592777H.179328V-4.353674C.617684-4.283935 .707347-4.184309 .707347-3.765878V-.836862C.707347-.418431 .627646-.328767 .179328-.239103V0H2.580324V-.239103C2.211706-.288917 2.092154-.438356 2.092154-.806974V-3.466999C2.092154-3.576588 2.530511-4.044832 2.948941-4.044832Z",
  "M2.15193-4.592777H.239103V-4.353674C.67746-4.26401 .767123-4.174346 .767123-3.765878V-.836862C.767123-.428394 .697385-.348692 .239103-.239103V0H2.6401V-.239103C2.291407-.288917 2.15193-.428394 2.15193-.806974V-4.592777ZM1.454545-6.884184C1.026152-6.884184 .67746-6.535492 .67746-6.117061C.67746-5.668742 1.006227-5.339975 1.444583-5.339975S2.221669-5.668742 2.221669-6.107098C2.221669-6.535492 1.882939-6.884184 1.454545-6.884184Z",
  "M2.929016-4.044832C3.317559-4.044832 3.466999-3.815691 3.466999-3.217933V-.806974C3.466999-.398506 3.35741-.268991 2.988792-.239103V0H5.32005V-.239103C4.971357-.278954 4.851806-.428394 4.851806-.806974V-3.466999C4.851806-3.576588 5.310087-4.044832 5.69863-4.044832C6.07721-4.044832 6.22665-3.805729 6.22665-3.217933V-.806974C6.22665-.388543 6.117061-.268991 5.738481-.239103V0H8.109589V-.239103C7.721046-.259029 7.611457-.37858 7.611457-.806974V-3.307597C7.611457-4.164384 7.083437-4.712329 6.266501-4.712329C5.69863-4.712329 5.32005-4.483188 4.801993-3.845579C4.503113-4.473225 4.154421-4.712329 3.526775-4.712329S2.440847-4.443337 2.062267-3.845579V-4.592777H.179328V-4.353674C.617684-4.293898 .707347-4.174346 .707347-3.765878V-.836862C.707347-.428394 .617684-.318804 .179328-.239103V0H2.550436V-.239103C2.201743-.288917 2.092154-.428394 2.092154-.806974V-3.466999C2.092154-3.58655 2.530511-4.044832 2.929016-4.044832Z",
];

/** A filled letter from SVG path data, upright (Manim `VMobjectFromSVGPath(...).flip(RIGHT)`). */
function letter(d: string): Mobject {
  const points = svgPathPoints(d).map(([x, y]): Point => [x, -y]);
  return polyline(ORIGIN, ORIGIN).setPoints(points).setStroke({ width: 0 }).center();
}

/** Moves the children of `parent` so that `first` is the first one (Manim `add_to_back`). */
function toBack(parent: Mobject, first: Mobject): void {
  const rest = parent.submobjects.filter((s) => s !== first);
  parent.remove(...parent.submobjects);
  parent.add(first, ...rest);
}

/** Manim's banner: `ManimBanner({ darkTheme })`. Its submobjects are `shapes` and `M`;
 * `expand` adds `anim`, the letters "anim". */
export class ManimBannerMobject extends Mobject {
  fontColor = "#ece6e2";
  scaleFactor = 1;
  /** The letter M. */
  M: Mobject = VGroup();
  circle: Mobject = VGroup();
  square: Mobject = VGroup();
  triangle: Mobject = VGroup();
  /** The triangle, the square and the circle. */
  shapes: Mobject = VGroup();
  /** The letters "anim", which `expand` shows. */
  anim: Mobject = VGroup();

  override copy(): ManimBannerMobject {
    const c = new ManimBannerMobject(raw(this).copy());
    const [from, to] = [this.getFamily(), c.getFamily()];
    const same = (m: Mobject): Mobject => to[from.indexOf(m)] ?? m.copy();
    c.fontColor = this.fontColor;
    c.scaleFactor = this.scaleFactor;
    c.M = same(this.M);
    c.circle = same(this.circle);
    c.square = same(this.square);
    c.triangle = same(this.triangle);
    c.shapes = same(this.shapes);
    c.anim = same(this.anim);
    return c;
  }
  /** Scales the banner, also the letters that are not shown yet (Manim `scale`). */
  override scale(
    scaleFactor: number,
    opts: {
      scaleStroke?: boolean | null | undefined;
      aboutPoint?: Point | null | undefined;
      aboutEdge?: Point | null | undefined;
    } = {},
  ): this {
    const { scaleStroke = false, ...about } = opts;
    this.scaleFactor *= scaleFactor;
    if (!this.submobjects.includes(this.anim)) this.anim.scale(scaleFactor, about);
    super.scale(scaleFactor, about);
    if (scaleStroke) {
      for (const m of this.getFamily()) {
        if (m.hasPoints() && m.getStrokeWidth() > 0) m.setStroke({ width: m.getStrokeWidth() * scaleFactor });
      }
    }
    return this;
  }
  /** The shapes spiral in and the M fades in (Manim `create`). */
  create(runTime = 2): Animation {
    return AnimationGroup(spiralIn(this.shapes, runTime), FadeIn(this.M, { runTime: runTime / 2 }), { lagRatio: 0.1 });
  }
  /** The shapes slide away and uncover the letters "anim" (Manim `expand`). `direction` is
   * `"left"`, `"right"` or `"center"`. After it, `anim` is a submobject of the banner. */
  expand(runTime = 1.5, direction: "left" | "right" | "center" = "center"): Animation {
    if (!["left", "right", "center"].includes(direction)) {
      wrong("expand", `direction must be "left", "right" or "center"; got ${JSON.stringify(direction)}`);
    }
    const offset = 6.25 * this.scaleFactor;
    const overshoot = this.scaleFactor * 0.8;
    this.anim.nextTo(this.M, RIGHT, { buff: 0.06 }).alignTo(this.M, DOWN);
    this.anim.setOpacity(0);
    this.shapes.saveState();
    const clone = (this.anim.submobjects.at(-1) ?? this.anim).copy();
    this.add(clone);
    clone.moveTo(this.shapes);
    const savedLeft = this.M.getLeft()[0];
    const left = [this.M, this.anim, clone];
    const shift = (vector: Point): void => {
      this.shapes.restore();
      const now = Math.min(...left.map((m) => m.getLeft()[0]));
      for (const m of left) m.shift([savedLeft - now, 0]);
      if (direction === "right") this.shapes.shift(vector);
      else if (direction === "center") {
        this.shapes.shift(mul(vector, 0.5));
        for (const m of left) m.shift(mul(vector, -0.5));
      } else for (const m of left) m.shift(mul(vector, -1));
    };
    const slide = UpdateFromAlphaFunc(
      this,
      (_mob, alpha) => {
        shift(mul(RIGHT, alpha * (offset + overshoot)));
        for (const l of this.anim.submobjects) {
          if (this.square.getCenter()[0] > l.getCenter()[0]) l.setOpacity(1);
        }
        if (alpha === 1) {
          if (!this.submobjects.includes(this.anim)) this.add(this.anim);
          toBack(this, this.anim);
          this.shapes.saveState();
        }
      },
      { runTime: (runTime * 2) / 3, rateFunc: easeInOutCubic },
    );
    const back = UpdateFromAlphaFunc(
      this,
      (_mob, alpha) => {
        if (alpha === 0) {
          clone.setOpacity(1);
          clone.moveTo(this.anim.submobjects.at(-1) ?? this.anim);
          this.anim.setOpacity(1);
        }
        shift(mul(LEFT, alpha * overshoot));
        if (alpha === 1) {
          this.remove(clone);
          toBack(this, this.shapes);
        }
      },
      { runTime: runTime / 3, rateFunc: smooth },
    );
    return Succession(slide, back);
  }
}

/** Manim's `SpiralIn`: each shape flies in on a spiral from 8 times its distance to the
 * centre, and fades in during the first 0.3 of the time. */
function spiralIn(shapes: Mobject, runTime: number): Animation {
  const centre = shapes.getCenter();
  const originals = shapes.submobjects.map((s) => s.copy());
  const finals = shapes.submobjects.map((s) => s.getCenter());
  const starts = finals.map((f) => add(f, mul(sub(f, centre), 8)));
  return UpdateFromAlphaFunc(
    shapes,
    (mob, alpha) => {
      mob.submobjects.forEach((shape, i) => {
        const original = originals[i];
        const [start, final] = [starts[i] ?? ORIGIN, finals[i] ?? ORIGIN];
        if (original == null) return;
        shape.become(original).moveTo(start);
        shape.shift(mul(sub(final, start), alpha));
        shape.rotate(TAU * alpha, { aboutPoint: centre });
        shape.rotate(-TAU * alpha, { aboutPoint: shape.getCenter() });
        shape.setFill({ opacity: Math.min(original.getFillOpacity(), (alpha * original.getFillOpacity()) / 0.3) });
        shape.setStroke({
          opacity: Math.min(original.getStrokeOpacity(), (alpha * original.getStrokeOpacity()) / 0.3),
        });
      });
    },
    { runTime },
  );
}

function banner(darkTheme: boolean): ManimBannerMobject {
  const b = new ManimBannerMobject(engine.vGroup([]));
  b.fontColor = darkTheme ? "#ece6e2" : "#343434";
  const [mPath = "", ...letters] = PATHS;
  b.M = letter(mPath).scale((7 * 48) / 960);
  b.M.setFill(b.fontColor, { opacity: 1 }).shift(add(mul(LEFT, 2.25), mul(UP, 1.5)));
  b.circle = Circle({ color: "#81b29a", fillOpacity: 1 }).shift(LEFT);
  b.square = Square({ color: "#454866", fillOpacity: 1 }).shift(UP);
  b.triangle = Triangle({ color: "#e07a5f", fillOpacity: 1 }).shift(RIGHT);
  b.shapes = VGroup(b.triangle, b.square, b.circle);
  b.add(b.shapes, b.M);
  b.moveTo(ORIGIN);
  const anim = VGroup();
  letters.forEach((d, i) => {
    const l = letter(d).scale(48 / 960);
    if (i > 0) l.nextTo(anim, RIGHT, { buff: 0.01 });
    l.alignTo(b.M, DOWN);
    anim.add(l);
  });
  anim.setFill(b.fontColor, { opacity: 1 });
  anim.height = 0.75748 * b.M.height;
  b.anim = anim;
  return b;
}

/** Manim's banner (Manim `ManimBanner`): `ManimBanner({ darkTheme })`, light letters by default. */
export function ManimBanner(darkTheme = true): ManimBannerMobject {
  return banner(darkTheme);
}
