import { m, AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";
import { kit } from "../../../examples/example-kit/index.ts";

const { agent, aulaBox, browser, finding } = kit.request;
const { arrow, label, timelineColumn } = kit.aula;
const { ENGINE, GREY, INK } = kit.aula;

const CHAPTERS = "../../packages/aula-method/reference/chapters.md";
const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const REVIEW = "../../packages/aula-method/REVIEW.md";

/** The items of every column: a paragraph, a say, a show, a say and a show. */
const KINDS = ["paragraph", "say", "show", "say", "show"] as const;
/** The top of the main column, and its x. */
const COLUMN_X = -3.0;
const COLUMN_TOP = 1.4;
/** The center of the video frame window. */
const FRAME_AT: m.Point = [1.4, 0.45];

/** The center of cell `i` of the grid of small frames. */
const gridAt = (i: number): m.Point => [3.7 + (i % 4) * 0.8, 1.0 - Math.floor(i / 4) * 0.55];

/** The kit's timeline column at x, with its tile parts (bodies, word lines, sockets) and its plugs. */
const columnAt = (x: number): { parts: m.Mobject[]; plugs: m.Mobject[] } => {
  const column = timelineColumn(KINDS, { width: 1.8, top: [x, COLUMN_TOP] });
  const parts = column.tiles.flatMap((t) => [t.body, t.words, t.socket].filter((p): p is m.Mobject => p != null));
  const plugs = column.tiles.flatMap((t) => (t.plug == null ? [] : [t.plug]));
  return { parts, plugs };
};

export default AulaChapter({
  id: "code-draws-each-note",
  heading: say`El código dibuja cada nota`,
  metaphor:
    "enchufes ámbar llenan las ranuras vacías de la columna de tiempo, y cada enchufe dibuja una imagen en un marco de video a su lado.",
  camera: "push-in",
  timeline: () => {
    const main = columnAt(COLUMN_X);
    const [plug0] = main.plugs;
    if (plug0 == null) throw new Error("the first show tile has a plug");
    const plugAt = plug0.getCenter();
    plug0.shift([0.8, 0]).setOpacity(0);
    const win = browser(FRAME_AT, 3.6);
    const toFrame = arrow([plugAt[0] + 0.3, plugAt[1]], [FRAME_AT[0] - 1.9, plugAt[1]], GREY);
    const [sx, sy] = win.screen.getCenter();
    const square = m
      .Square({ sideLength: 0.6 })
      .setStroke(GREY, { width: 3 })
      .setFill(GREY, { opacity: 0.35 })
      .moveTo([sx - 0.9, sy]);
    /** The dashed edge inside the video frame, and the label that drifts past it. */
    const edge = m.DashedVMobject(
      m
        .Rectangle({ width: 2.46, height: 1.08 })
        .setStroke(GREY, { width: 2 })
        .setFill(GREY, { opacity: 0 })
        .moveTo([sx, sy]),
      { numDashes: 48 },
    );
    const labelIn: m.Point = [sx + 0.4, sy + 0.15];
    const labelOut: m.Point = [sx + 0.4, sy + 0.68];
    const frameLabel = label("etiqueta", GREY).moveTo(labelIn);
    const dot = finding([plugAt[0] + 0.22, plugAt[1] + 0.2], 0.1);
    /** The first chapter, as one group that shrinks and grows back. */
    const chapter = m.VGroup(...main.parts, plug0, toFrame, win.group, square);
    const home = chapter.getCenter();
    /** Four more columns, each with an agent, in a row to the right of the shrunk first chapter. */
    const SLOTS = [-2.0, 0.1, 2.2, 4.3];
    const others = SLOTS.map((x) => {
      const col = columnAt(COLUMN_X);
      const group = m.VGroup(...col.parts, ...col.plugs);
      group.scale(0.55).moveTo([x, 0.5]);
      const who = agent([x, 1.85], 0.7);
      const plugGoals = col.plugs.map((p) => p.getCenter());
      col.plugs.forEach((p) => p.shift([0, 0.7]).setOpacity(0));
      return { ...col, who, plugGoals };
    });
    const aula = aulaBox([COLUMN_X, 2.3], 1.6, 0.6);
    const sweep = m.Line([COLUMN_X - 1.1, COLUMN_TOP], [COLUMN_X + 1.1, COLUMN_TOP]).setStroke(ENGINE, { width: 5 });
    /** A grid of small frame pictures, four across and three down, right of the video frame. */
    const minis = Array.from({ length: 12 }, (_, i) => {
      const [x, y] = gridAt(i);
      const still = m
        .Rectangle({ width: 0.7, height: 0.4 })
        .setStroke(INK, { width: 1.5 })
        .setFill(INK, { opacity: 0.12 })
        .moveTo([x, y]);
      const box = m
        .Square({ sideLength: 0.14 })
        .setStroke(GREY, { width: 1.5 })
        .setFill(GREY, { opacity: 0.35 })
        .moveTo([x - 0.17, y]);
      return m.VGroup(still, box);
    });
    const reviewer = agent([5.9, 2.2], 0.7);
    /** The note line the second agent holds: two short teal lines, as a say tile draws them. */
    const note = m
      .VGroup(
        ...[0.5, 0.32].map((w, i) =>
          m.Line([5.25, 2.1 - i * 0.13], [5.25 + w, 2.1 - i * 0.13]).setStroke(kit.aula.TEXT, { width: 4 }),
        ),
      )
      .moveTo([5.25 + 0.25, 2.04]);
    const failed = 5;
    const failedDot = finding(gridAt(failed), 0.1);
    const second = columnAt(COLUMN_X).plugs[0];
    if (second == null) throw new Error("the second column has a plug");
    second.shift([0, 0.8]).setOpacity(0);

    return [
      paragraph`la animación es una función por cada show, y dibuja la imagen que dice su nota.`({
        sources: [METHOD, CHAPTERS],
      }),
      say`La animación es código, con una función por cada show.`,
      show`la columna de tiempo está a la izquierda; un enchufe ámbar se desliza en la ranura de su primera ficha show``40%`(
        (s) => {
          s.play(m.LaggedStart(...main.parts.map((p) => m.FadeIn(p)), { lagRatio: 0.1 }));
          s.add(plug0);
          s.play(plug0.animate.shift([-0.8, 0]).setOpacity(1));
        },
      ),
      say`Cada función dibuja la imagen que dice su nota, y nada más.`,
      show`una flecha gris va del enchufe a un marco de video a la derecha, donde un cuadrado gris se dibuja solo``60%`(
        (s) => {
          s.play(m.FadeIn(win.group), m.GrowArrow(toFrame));
          s.play(m.Create(square));
        },
      ),

      paragraph`después del guion gráfico los capítulos son independientes, así que varios agentes pueden animarlos en paralelo.`(
        {
          sources: [METHOD],
        },
      ),
      say`Ahora los capítulos son independientes, así que varios agentes pueden animarlos en paralelo.`,
      show`la columna y el marco se encogen hacia la izquierda; cuatro columnas más aparecen a su lado, cada una con su propia figura blanca de agente, y enchufes caen en todas sus ranuras al mismo tiempo``100%`(
        (s) => {
          s.add(...others.flatMap((o) => o.plugs));
          s.play(chapter.animate.scale(0.4).moveTo([-4.9, 0.65]));
          s.play(
            m.LaggedStart(...others.flatMap((o) => [...o.parts.map((p) => m.FadeIn(p)), m.FadeIn(o.who.group)]), {
              lagRatio: 0.03,
            }),
          );
          s.play(
            ...others.flatMap((o) =>
              o.plugs.map((p, i) => p.animate.moveTo(o.plugGoals[i] ?? p.getCenter()).setOpacity(1)),
            ),
          );
        },
      ),
      say`Cada capítulo empieza en cuanto la revisión aprueba su texto.`,

      paragraph`aula lee cada capítulo y reporta los defectos que un programa puede encontrar, como un objeto fuera del área segura.`(
        {
          sources: [METHOD, RULES],
        },
      ),
      say`aula lee cada capítulo y reporta lo que un programa puede encontrar.`,
      show`las otras columnas se van, y la primera columna y su marco vuelven a crecer; una caja violeta de aula aparece sobre la columna, y una línea violeta recorre la columna hacia abajo desde arriba``60%`(
        (s) => {
          s.play(
            ...others.flatMap((o) => [...o.parts, o.who.group, ...o.plugs].map((p) => m.FadeOut(p, { shift: [3, 0] }))),
          );
          s.play(chapter.animate.scale(2.5).moveTo(home));
          s.play(m.FadeIn(aula.group));
          s.add(sweep);
          s.play(sweep.animate.shift([0, -2.4]), { runTime: 2 });
          s.play(m.FadeOut(sweep));
        },
      ),
      say`Aquí una etiqueta queda fuera del área segura, demasiado cerca del borde del cuadro.`,
      show`un borde gris de guiones aparece dentro del marco de video; una etiqueta gris del marco lo cruza a la deriva, y un punto rojo aparece en el enchufe que la dibujó``40%`(
        (s) => {
          s.play(m.Create(edge));
          s.add(frameLabel);
          s.play(frameLabel.animate.moveTo(labelOut));
          s.add(dot);
          s.play(m.FadeIn(dot));
        },
      ),
      say`El agente devuelve la etiqueta adentro, y el punto rojo desaparece.`,
      show`la etiqueta se desliza de vuelta dentro del borde de guiones, y el punto rojo sale del enchufe``40%`((s) => {
        s.play(frameLabel.animate.moveTo(labelIn), m.FadeOut(dot));
      }),

      paragraph`un segundo agente compara una imagen fija de cada movimiento con su nota, y devuelve al código un movimiento fallido.`(
        {
          sources: [METHOD, REVIEW],
        },
      ),
      say`aula preview dibuja una imagen fija de cada movimiento, y hojas de fotogramas cada medio segundo.`,
      show`la caja violeta y el borde de guiones se van; una cuadrícula de imágenes pequeñas de cuadros se abre en abanico desde el marco de video hacia la derecha``60%`(
        (s) => {
          s.play(m.FadeOut(aula.group), m.FadeOut(edge));
          s.play(
            m.LaggedStart(
              ...minis.map((f, i) => {
                const [x, y] = gridAt(i);
                return m.FadeIn(f, { shift: [x - (FRAME_AT[0] + 1.8), y - sy] });
              }),
              { lagRatio: 0.12 },
            ),
          );
        },
      ),
      say`Un segundo agente compara cada imagen fija con su nota, y devuelve al código un movimiento fallido.`,
      show`la figura del segundo agente aparece junto a la cuadrícula, levanta la línea de nota verde azulada de la ficha show de la columna y la sostiene contra un cuadro pequeño; un punto rojo rueda desde ese cuadro de vuelta al enchufe que lo dibujó, el enchufe sale de su ranura, y un enchufe nuevo cae desde arriba en la ranura vaciada``100%`(
        (s) => {
          note.moveTo([COLUMN_X - 0.3, plugAt[1]]);
          s.play(m.FadeIn(reviewer.group), m.FadeIn(note));
          s.play(reviewer.group.animate.moveTo([4.9, 1.95]), note.animate.moveTo([4.25, 1.85]));
          s.play(note.animate.moveTo(gridAt(failed)));
          s.add(failedDot);
          s.play(m.FadeIn(failedDot), m.FadeOut(note));
          s.play(failedDot.animate.moveTo(dot.getCenter()));
          s.play(plug0.animate.shift([0, 0.8]).setOpacity(0), m.FadeOut(failedDot));
          s.add(second);
          s.play(second.animate.shift([0, -0.8]).setOpacity(1));
        },
      ),
    ];
  },
});
