import { AulaChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

import { NAMES } from "./names.ts";

const { agent, browser, chain, sourceStack } = kit.request;
const { timelineColumn } = kit.aula;
const { TEXT, GREY, INK, AUDIO } = kit.aula;

const CHAPTERS = "../../packages/aula-method/reference/chapters.md";
const PAUSES = "../../docs/adr/59-speech-is-one-sentence.md";
const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const REVIEW = "../../packages/aula-method/REVIEW.md";

export default AulaChapter({
  id: "words-and-pictures-together",
  heading: say`Palabras e imágenes juntas`,
  metaphor:
    "la columna de tiempo: un capítulo como una pila de fichas, fichas say verde azuladas para las palabras y fichas show ámbar para las notas, y cada ficha show con una ranura vacía que espera su imagen.",
  camera: "drift",
  timeline: () => {
    // The small chain at the top: the text assets are made, the animation is not.
    const top = chain({ names: NAMES, center: [0, 1.9], scale: 0.64, made: 3, lifted: 2 });
    const scriptTile = top.tiles[1];
    if (scriptTile == null) throw new Error("the chain has a Script tile");

    const dropTile = scriptTile?.frame.copy() ?? m.VGroup();

    // The folder of six chapter tiles, at the center.
    const FOLDER_Y = 0.0;
    const folder = m
      .RoundedRectangle({ width: 7.6, height: 1.4, cornerRadius: 0.14 })
      .setStroke(GREY, { width: 3 })
      .setFill(GREY, { opacity: 0.12 })
      .moveTo([0, FOLDER_Y]);
    const folderTab = m
      .RoundedRectangle({ width: 1.6, height: 0.3, cornerRadius: 0.08 })
      .setStroke(GREY, { width: 3 })
      .setFill(GREY, { opacity: 0.12 })
      .moveTo([-3.0, FOLDER_Y + 0.85]);
    const chapterTiles = [-3.0, -1.8, -0.6, 0.6, 1.8, 3.0].map((x) =>
      m
        .RoundedRectangle({ width: 0.95, height: 0.8, cornerRadius: 0.08 })
        .setStroke(TEXT, { width: 2.5 })
        .setFill(TEXT, { opacity: 0.22 })
        .moveTo([x, FOLDER_Y]),
    );
    const [firstChapter, ...otherChapters] = chapterTiles;
    if (firstChapter == null) throw new Error("six chapter tiles");

    // The timeline column, small enough to hold five says with their shows. Tiles by index:
    // 0 paragraph, 1 say, 2 show, 3 say, 4 show, 5 say, 6 show, 7 paragraph, 8 say, 9 show.
    const COL_X = -3.0;
    const COL_W = 3.6;
    const COL_TOP = 1.3;
    const COL_SCALE = 0.66;
    const column = timelineColumn(
      ["paragraph", "say", "show", "say", "show", "say", "show", "paragraph", "say", "show"],
      { width: COL_W, top: [COL_X, COL_TOP], moves: [false, false, false, false] },
    );
    const tile = (i: number) => {
      const t = column.tiles[i];
      if (t == null) throw new Error(`no column tile ${i}`);
      return t;
    };
    m.VGroup(
      ...column.tiles.flatMap((t) => [t.body, t.words, t.socket].filter((x): x is m.Mobject => x != null)),
    ).scale(COL_SCALE, { aboutPoint: [COL_X, COL_TOP] });
    // The paragraph bars: thicker and lighter than the kit's, so that they read as bars.
    const bars = [0, 7].map((i) => {
      const b = tile(i).body;
      return m
        .Rectangle({ width: COL_W * COL_SCALE, height: 0.09 })
        .setStroke(INK, { width: 0 })
        .setFill(INK, { opacity: 0.55 })
        .moveTo(b.getCenter());
    });
    const kept = (i: number): m.Mobject[] => {
      const t = tile(i);
      if (i === 0 || i === 7) return [bars[i === 0 ? 0 : 1] ?? t.body];
      return [t.body, t.words].filter((x): x is m.Mobject => x != null);
    };
    const showTile = (i: number) => {
      const t = tile(i);
      return [t.body, t.socket].filter((x): x is m.Mobject => x != null);
    };
    const bracket = m
      .Brace(m.VGroup(...[0, 1, 2, 3, 4, 5, 6].map((i) => tile(i).body)), m.LEFT, { buff: 0.12 })
      .setColor(GREY);
    const firstSay = tile(1);
    const firstBody = firstSay.body;
    // The note line that fills the first show tile.
    const noteBody = tile(2).body;
    const noteLine = m
      .Line(
        [noteBody.getLeft()[0] + 0.12, noteBody.getCenter()[1]],
        [noteBody.getLeft()[0] + 0.8, noteBody.getCenter()[1]],
      )
      .setStroke(TEXT, { width: 3 });
    // The grey lines that join each say tile to the show tile under it, at the left of the column.
    const joins = [
      [1, 2],
      [3, 4],
      [5, 6],
      [8, 9],
    ].map(([a, b]) => {
      const ya = tile(a ?? 0).body.getCenter()[1];
      const yb = tile(b ?? 0).body.getCenter()[1];
      const x = tile(a ?? 0).body.getLeft()[0] + 0.12;
      // A bright straight line from the say tile to the show tile under it, with a dot at each end.
      const dot = (y: number) =>
        m.Circle({ radius: 0.045 }).setStroke(INK, { width: 0 }).setFill(INK, { opacity: 1 }).moveTo([x, y]);
      return m.VGroup(m.Line([x, ya], [x, yb]).setStroke(INK, { width: 3.5 }), dot(ya), dot(yb));
    });

    // The small video frame at the right, with a grey square that grows and four tiles that fill it.
    const video = browser([3.2, -0.2], 3.4);
    // The frame starts tiny at the socket of the last show tile and grows to its place.
    const socketAt = tile(9).socket?.getCenter() ?? [0, 0];
    const screenCenter = video.screen.getCenter();
    const square = m
      .Square({ sideLength: 1.1 })
      .setStroke(GREY, { width: 3 })
      .setFill(GREY, { opacity: 0.25 })
      .moveTo(screenCenter);
    const squareTiles = [
      [-1, 1],
      [1, 1],
      [-1, -1],
      [1, -1],
    ].map(([dx, dy]) =>
      m
        .Square({ sideLength: 0.46 })
        .setStroke(INK, { width: 1.5 })
        .setFill(INK, { opacity: 0.35 })
        .moveTo([screenCenter[0] + (dx ?? 0) * 0.26, screenCenter[1] + (dy ?? 0) * 0.26]),
    );

    // The reviewer and the source pages.
    const reviewer = agent([1.2, -0.3], 1.0);
    reviewer.group.shift([6.0, 0]);
    const pages = sourceStack([5.0, -0.3], 3, 1.0);
    const columnEdge = COL_X + (COL_W / 2) * COL_SCALE + 0.35;
    const readY = tile(3).body.getCenter()[1];
    const reads = [tile(3).body.getCenter()[1], tile(8).body.getCenter()[1]].map((y) =>
      m.Line([0.7, -0.3], [columnEdge, y]).setStroke(GREY, { width: 1.5 }),
    );
    const toPages = m.Line([1.7, -0.3], [4.4, -0.3]).setStroke(GREY, { width: 1.5 });
    // The grey pulse that runs from the column to the agent and on to the pages.
    const pulse = m
      .Circle({ radius: 0.07 })
      .setStroke(INK, { width: 0 })
      .setFill(INK, { opacity: 1 })
      .moveTo([columnEdge, readY]);
    // The green audio bars that grow down beside the three says of the first paragraph, one for each say.
    const runs = [1, 3, 5].map((i) => {
      const top = tile(i).body.getTop()[1];
      const bottom = tile(i + 1).body.getBottom()[1] + 0.08;
      return m
        .Rectangle({ width: 0.16, height: top - bottom })
        .setStroke(AUDIO, { width: 0 })
        .setFill(AUDIO, { opacity: 0.9 })
        .moveTo([tile(1).body.getLeft()[0] + COL_W * COL_SCALE * 1.5 + 0.2, (top + bottom) / 2]);
    });

    return [
      paragraph`el guion es un conjunto de capítulos, cada uno un archivo de elementos en orden de tiempo, y un párrafo guarda un mecanismo.`(
        {
          sources: [METHOD, RULES, CHAPTERS],
        },
      ),
      say`Luego el agente escribe el guion, en capítulos de una idea cada uno.`,
      show`la ficha Guion de la cadena pequeña de arriba baja y se abre en una carpeta gris con una fila de seis fichas de capítulo``40%`(
        (s) => {
          s.add(top.group, ...top.checks.map((c) => c.bar));
          s.add(dropTile);
          s.play(m.Transform(dropTile, folder));
          s.play(m.FadeIn(folderTab), m.LaggedStart(...chapterTiles.map((t) => m.FadeIn(t)), { lagRatio: 0.25 }));
        },
      ),
      say`Cada capítulo es un archivo TypeScript que enumera sus elementos en orden de tiempo.`,
      show`las otras fichas de capítulo se van; la que queda se abre en una columna vertical de barras grises de párrafo, cada una seguida de fichas say verde azuladas``90%`(
        (s) => {
          s.play(m.FadeOut(m.VGroup(...otherChapters, dropTile, folderTab)));
          s.play(
            m.FadeOut(firstChapter, { targetPosition: [COL_X, COL_TOP - 0.2], scale: 0.3 }),
            m.LaggedStart(...[0, 1, 3, 5, 7, 8].map((i) => m.FadeIn(...kept(i))), { lagRatio: 0.15 }),
          );
        },
      ),
      say`Un párrafo guarda un mecanismo y tiene de dos a cuatro oraciones.`,
      show`una llave gris se cierra alrededor de la primera barra de párrafo y sus tres fichas say``40%`((s) => {
        s.play(m.GrowFromEdge(bracket, m.UP));
      }),

      paragraph`un elemento say guarda las próximas palabras habladas, y el narrador dice una oración a la vez, con una pausa corta entre dos oraciones.`(
        {
          sources: [CHAPTERS, PAUSES],
        },
      ),
      say`Un elemento say guarda las próximas palabras de la narración.`,
      show`la llave se va; la primera ficha say verde azulada se ensancha, y líneas cortas verde azuladas de palabras la llenan desde la izquierda``40%`(
        (s) => {
          const left = firstBody.getLeft()[0];
          const y = firstBody.getCenter()[1];
          const rows: [number, number][][] = [
            [
              [1.7, 2.3],
              [2.45, 3.0],
            ],
            [
              [1.25, 2.0],
              [2.15, 2.8],
            ],
          ];
          const dashes = rows.flatMap((row, r) =>
            row.map(([a, b]) =>
              m
                .Line(
                  [left + (a ?? 0), y + (r === 0 ? 0.046 : -0.046)],
                  [left + (b ?? 0), y + (r === 0 ? 0.046 : -0.046)],
                )
                .setStroke(TEXT, { width: 3 }),
            ),
          );
          s.play(m.FadeOut(bracket), firstBody.animate.stretch(1.5, 0, { aboutEdge: m.LEFT }));
          s.play(m.LaggedStart(...dashes.map((d) => m.Create(d)), { lagRatio: 0.3 }));
        },
      ),
      say`El narrador dice una oración a la vez, con una pausa corta entre dos oraciones.`,
      show`barras verdes de audio crecen hacia abajo junto a las tres fichas say del primer párrafo, una barra por ficha, una tras otra, con un espacio entre ellas``100%`(
        (s) => {
          for (const bar of runs) s.play(m.GrowFromEdge(bar, m.UP), { rateFunc: m.linear });
        },
      ),

      paragraph`un elemento show bajo un say guarda una nota de lo que hace la imagen.`({
        sources: [CHAPTERS, METHOD],
      }),
      say`Bajo un say, un elemento show guarda el guion gráfico: una nota de lo que hace la imagen.`,
      show`una ficha show ámbar con una ranura vacía a su derecha se desliza bajo la ficha say, y una línea de nota verde azulada la llena``50%`(
        (s) => {
          s.play(...runs.map((bar) => m.FadeOut(bar)));
          s.play(m.FadeIn(...showTile(2), { shift: [-0.8, 0] }));
          s.play(m.Create(noteLine));
        },
      ),
      say`Su ranura queda vacía hasta la animación.`,
      show`una ficha show ámbar con una ranura vacía se desliza bajo cada una de las otras fichas say de la columna``40%`(
        (s) => {
          s.play(
            m.LaggedStart(...[4, 6, 9].map((i) => m.FadeIn(...showTile(i), { shift: [-0.8, 0] })), { lagRatio: 0.2 }),
          );
        },
      ),

      paragraph`el agente escribe las palabras y las notas juntas, así que cada idea hablada tiene un cambio visible, y la imagen funciona sin sonido.`(
        {
          sources: [RULES],
        },
      ),
      say`El agente escribe las palabras y las notas juntas, con un cambio en pantalla por cada idea hablada.`,
      show`una línea gris une cada ficha say con la ficha show de debajo, desde la parte alta de la columna hasta la baja``100%`(
        (s) => {
          s.play(m.LaggedStart(...joins.map((j) => m.Create(j)), { lagRatio: 0.6 }));
        },
      ),
      say`La imagen muestra el mecanismo, así que quien mira sin sonido igual ve lo que pasa.`,
      show`un marco de video pequeño aparece a la derecha de la columna; dentro de él crece un cuadrado gris, y cuatro fichas pequeñas lo llenan, sin texto``60%`(
        (s) => {
          // The frame grows out of the empty socket of the last show tile.
          video.group.scale(0.05, { aboutPoint: socketAt });
          s.add(video.group);
          s.play(video.group.animate.scale(20, { aboutPoint: socketAt }));
          s.play(m.GrowFromCenter(square));
          s.play(m.LaggedStart(...squareTiles.map((t) => m.FadeIn(t)), { lagRatio: 0.3 }));
        },
      ),

      paragraph`un segundo agente sin memoria de la escritura revisa el texto contra las fuentes, antes de cualquier animación.`(
        {
          sources: [METHOD, REVIEW],
        },
      ),
      say`Después un segundo agente revisa el texto, sin recordar haberlo escrito.`,
      show`el marco pequeño se va; una segunda figura blanca de agente aparece a la derecha, y líneas grises finas van de ella a la columna y a una pila pequeña de páginas de fuentes``60%`(
        (s) => {
          s.play(m.FadeOut(video.group, square, ...squareTiles));
          s.add(reviewer.group);
          s.play(reviewer.group.animate.shift([-6.0, 0]));
          s.play(m.FadeIn(pages.group));
          s.play(...reads.map((l) => m.Create(l)), m.Create(toPages));
          s.add(pulse);
          s.play(pulse.animate.moveTo([0.7, -0.3]), { rateFunc: m.linear });
          s.play(pulse.animate.moveTo([4.4, -0.3]), { rateFunc: m.linear });
          s.play(m.FadeOut(pulse));
        },
      ),
      say`Comprueba cada afirmación con las fuentes, y la animación espera su aprobación.`,
      show`en la cadena pequeña de arriba, la barra de verificación después de la ficha Guion gráfico se levanta``40%`(
        (s) => {
          s.play(top.checks[2]?.lift() ?? m.Wait());
        },
      ),
    ];
  },
});
