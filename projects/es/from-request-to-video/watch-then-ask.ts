import { AulaChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

import { NAMES } from "./names.ts";

const { agent, browser, chain, chapterTimeLine, person, request } = kit.request;
const { GREY, TEXT } = kit.aula;

const SITE = "../../packages/aula-method/reference/site.md";
const SHARE = "../../packages/aula-homepage/docs/share.html";
const START = "../../packages/aula-homepage/docs/index.html";
const METHOD = "../../packages/aula-method/METHOD.md";
const SKILL = "../../packages/aula-method/skills/aula-video/SKILL.md";
const NARRATION = "../../packages/aula-method/reference/narration.md";

/** The lane under the chain, above the browser, where the agent and the request travel. */
const LANE_Y = 1.02;
/** The height of the chain at the top: its lifted checks stay under the docked heading. */
const TOP_Y = 1.9;
/** The height of the person and the agent. */
const ACTORS_Y = -0.5;
const PERSON_X = -6.0;
const AGENT_X = -3.9;
/** The height of the request while it rests between the person and the agent. */
const REQUEST_Y = 0.2;
/** The x of the end of the chain, where the file starts. */
const END_X = 5.4;

export default AulaChapter({
  id: "watch-then-ask",
  heading: say`Mirar y luego pedir`,
  metaphor:
    "la cadena de cuatro fichas arriba y la ventana de navegador debajo: una petición de cambio viaja de vuelta por la cadena hasta la ficha que rechaza, y las fichas siguientes se llenan otra vez.",
  camera: "breathe",
  timeline: () => {
    const top = chain({ names: NAMES, center: [0, TOP_Y], scale: 0.65, made: 4, lifted: 4 });
    const [, , storyboard, animation] = top.tiles;
    const [, , check2, check3] = top.checks;
    if (storyboard == null || animation == null || check2 == null || check3 == null) throw new Error("four tiles");
    const user = person([PERSON_X, ACTORS_Y], 1.2);
    const helper = agent([AGENT_X, ACTORS_Y], 0.6);
    const link = m.Line([AGENT_X - 0.55, ACTORS_Y], [AGENT_X - 0.95, ACTORS_Y]).setStroke(GREY, { width: 5 });
    const win = browser([1.2, -0.65], 3.2);
    const [wx0, wy] = win.bar.getStart();
    const [wx1] = win.bar.getEnd();
    /** The play bar from fraction `a` to fraction `b`, in a color. */
    const part = (a: number, b: number, color: m.Color): m.Mobject =>
      m.Line([wx0 + a * (wx1 - wx0), wy], [wx0 + b * (wx1 - wx0), wy]).setStroke(color, { width: 4 });
    const watched = part(0, 0.4, kit.aula.INK);
    const through = part(0, 0.85, kit.aula.INK);
    const rest = part(0.85, 1, kit.aula.INK);
    /** The new section: a short teal line at the Animation tile, then a thick section of the play bar. */
    const newSection = part(0.5, 0.8, TEXT).setStroke(TEXT, { width: 14 });
    const rebuilt = m
      .Line([animation.center[0] - 0.35, TOP_Y], [animation.center[0] + 0.35, TOP_Y])
      .setStroke(TEXT, { width: 8 });
    const words = request([-5.1, REQUEST_Y], 0.8);
    const file = m
      .RoundedRectangle({ width: 0.45, height: 0.58, cornerRadius: 0.06 })
      .setStroke(GREY, { width: 3 })
      .setFill(GREY, { opacity: 0.3 })
      .moveTo([END_X, TOP_Y]);
    // The recap: the chain on the left half, the time line on the right half.
    const left = chain({ names: NAMES, center: [-2.75, 0.9], scale: 0.65 });
    const clock = chapterTimeLine(2.4, 6.4, 0.9, {
      spoken: [
        [2.5, 4.2],
        [4.5, 6.2],
      ],
      ticks: [2.5, 3.0, 3.5, 3.9, 4.5, 5.0, 5.5, 5.9],
      moves: [
        [2.4, 3.2],
        [4.4, 5.2],
      ],
    });
    const request2 = request([-5.1, REQUEST_Y], 0.8);

    return [
      paragraph`cuando todo pasa las verificaciones, el agente construye un sitio con aula build, y la persona lo mira y pide cambios con palabras sencillas.`(
        {
          sources: [METHOD],
        },
      ),
      say`Cuando todo pasa las verificaciones, el agente construye un sitio web con aula build y le da a la persona el enlace.`,
      show`la cadena está arriba con todas las barras de verificación levantadas; la figura de la persona a la izquierda y el agente a su lado; el agente le entrega a la persona una línea gris corta de enlace``40%`(
        (s) => {
          s.play(m.FadeIn(top.group, ...top.checks.map((k) => k.bar), user.group, helper.group));
          s.add(link);
          s.play(helper.group.animate.shift([-0.9, 0]), link.animate.shift([-0.9, 0]), { rateFunc: m.linear });
          s.play(helper.group.animate.shift([0.9, 0]), { rateFunc: m.linear });
        },
      ),
      say`La persona mira el video ahí, y pide cambios con palabras sencillas.`,
      show`la ventana azul de navegador crece en el centro y su cabezal corre; luego una línea verde azulada de palabras viaja de la persona al agente``60%`(
        (s) => {
          s.play(m.FadeOut(link));
          s.play(m.GrowFromCenter(win.group, { runTime: 0.5 }));
          s.add(words);
          s.play(
            win.progress(0.4),
            m.Create(watched, { rateFunc: m.linear }),
            words.animate.moveTo([AGENT_X, REQUEST_Y]),
            { rateFunc: m.linear, runTime: 3 },
          );
        },
      ),

      paragraph`un cambio vuelve al último recurso de la cadena que está mal, y el agente rehace ese recurso y los siguientes.`(
        {
          sources: [SKILL, METHOD],
        },
      ),
      say`Una petición de cambio vuelve al último recurso de la cadena que está mal.`,
      show`la línea verde azulada de palabras sale del agente y recorre la cadena desde la derecha, y se detiene en la ficha Guion gráfico``60%`(
        (s) => {
          const path: m.Point[] = [[AGENT_X, LANE_Y], [END_X, LANE_Y], [END_X, TOP_Y], storyboard.center];
          for (const p of path) s.play(words.animate.moveTo(p), { rateFunc: m.linear });
          s.play(m.FadeOut(words));
        },
      ),
      say`Para imágenes nuevas, el agente rehace el guion gráfico y la animación, y conserva el guion.`,
      show`el agente se coloca bajo la ficha Guion gráfico; las fichas Guion gráfico y Animación se vacían a contornos, y el agente las llena otra vez una a la vez; las fichas Fuentes y Guion siguen llenas``100%`(
        (s) => {
          s.play(helper.group.animate.moveTo([AGENT_X, LANE_Y]), { rateFunc: m.linear });
          s.play(helper.group.animate.moveTo([storyboard.center[0], LANE_Y]), { rateFunc: m.linear });
          s.play(...storyboard.empty(), ...animation.empty(), check2.drop(), check3.drop());
          s.play(...storyboard.fill(), check2.lift());
          s.play(helper.group.animate.moveTo([animation.center[0], LANE_Y]), { rateFunc: m.linear });
          s.play(...animation.fill(), check3.lift());
        },
      ),

      paragraph`el sitio cambia solo cuando el agente lo construye otra vez, y entonces la persona recarga la página.`({
        sources: [METHOD, SITE],
      }),
      say`Luego el agente construye el sitio otra vez.`,
      show`una línea corta verde azulada sale de la ficha Animación, baja junto al agente hasta el navegador y se vuelve una sección de la barra de reproducción``60%`(
        (s) => {
          s.play(m.Create(rebuilt));
          s.play(rebuilt.animate.moveTo([animation.center[0] - 0.8, LANE_Y]), { rateFunc: m.linear });
          s.play(m.Transform(rebuilt, newSection));
        },
      ),
      say`La persona recarga la página y ve el cambio.`,
      show`la barra de reproducción se vacía y el cabezal salta al comienzo; luego el cabezal corre a través de la sección nueva``80%`(
        (s) => {
          s.play(m.FadeOut(watched), win.progress(0), { runTime: 0.4 });
          s.add(through);
          s.play(m.Create(through, { rateFunc: m.linear }), win.progress(0.85), { rateFunc: m.linear });
        },
      ),

      paragraph`cuando a la persona le gusta el video el trabajo termina, y el agente exporta un archivo MP4 para enviarlo.`(
        {
          sources: [SHARE, METHOD],
        },
      ),
      say`Cuando a la persona le gusta el video, el trabajo termina.`,
      show`el cabezal corre hasta el final de la barra de reproducción``40%`((s) => {
        s.add(rest);
        s.play(m.Create(rest, { rateFunc: m.linear }), win.progress(1), { rateFunc: m.linear });
      }),
      say`Para enviarlo a otras personas, el agente exporta un solo archivo MP4.`,
      show`el agente lleva una ficha gris pequeña de archivo desde el final de la cadena hasta la persona``40%`((s) => {
        s.play(m.FadeIn(file));
        s.play(helper.group.animate.moveTo([END_X, LANE_Y]), { rateFunc: m.linear });
        s.play(file.animate.moveTo([END_X - 0.55, LANE_Y]));
        s.play(helper.group.animate.moveTo([AGENT_X, LANE_Y]), file.animate.moveTo([AGENT_X - 0.55, LANE_Y]), {
          rateFunc: m.linear,
        });
        s.play(helper.group.animate.moveTo([AGENT_X, ACTORS_Y]), file.animate.moveTo([PERSON_X + 0.9, ACTORS_Y]));
      }),

      paragraph`resumen: una petición se vuelve cuatro recursos verificados en cadena, la voz es el reloj, y un cambio vuelve solo hasta donde debe.`(
        {
          sources: [METHOD, START, NARRATION],
        },
      ),
      say`Una petición se vuelve cuatro recursos en cadena, y cada uno pasa su verificación.`,
      show`el navegador y el archivo se van; la cadena pasa a la mitad izquierda y se llena otra vez ficha por ficha, y cada barra de verificación se levanta``100%`(
        (s) => {
          s.play(
            m.FadeOut(win.group, through, rest, rebuilt, file, helper.group),
            ...top.tiles.flatMap((t) => t.empty()),
            ...top.checks.map((k) => k.drop()),
          );
          s.play(
            m.ReplacementTransform(top.group, left.group),
            m.ReplacementTransform(
              m.VGroup(...top.checks.map((k) => k.bar)),
              m.VGroup(...left.checks.map((k) => k.bar)),
            ),
          );
          for (const [i, t] of left.tiles.entries()) {
            s.play(...t.fill(), left.checks[i]?.lift() ?? m.Wait());
          }
        },
      ),
      say`La voz es el reloj, así que cada imagen se mueve con sus palabras.`,
      show`en la mitad derecha, vuelve una línea de tiempo pequeña con sus barras verdes y sus marcas blancas, y sus barras ámbar caen bajo sus primeras marcas``60%`(
        (s) => {
          s.play(m.FadeIn(clock.line, ...clock.bars, ...clock.ticks));
          s.play(m.LaggedStart(...clock.moves.map((x) => m.FadeIn(x, { shift: [0, 0.3] })), { lagRatio: 0.5 }));
        },
      ),
      say`La persona mira, y un cambio vuelve solo hasta donde debe.`,
      show`una línea verde azulada va de la persona de vuelta por la cadena hasta la ficha Guion gráfico, y las dos últimas fichas se vacían y se llenan otra vez``60%`(
        (s) => {
          s.add(request2);
          const path: m.Point[] = [[1.85, REQUEST_Y], [1.85, 0.9], left.tiles[2]?.center ?? [0, 0]];
          for (const p of path) s.play(request2.animate.moveTo(p), { rateFunc: m.linear });
          s.play(m.FadeOut(request2));
          const [, , storyboard2, animation2] = left.tiles;
          const [, , c2, c3] = left.checks;
          if (storyboard2 == null || animation2 == null || c2 == null || c3 == null) throw new Error("four tiles");
          s.play(...storyboard2.empty(), ...animation2.empty(), c2.drop(), c3.drop());
          s.play(...storyboard2.fill(), c2.lift());
          s.play(...animation2.fill(), c3.lift());
        },
      ),
    ];
  },
});
