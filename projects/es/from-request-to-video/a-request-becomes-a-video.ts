import { m, AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "../../../examples/example-kit/index.ts";

import { NAMES } from "./names.ts";

const { agent, browser, chain, finding, person, request } = kit.request;
const { arrow } = kit.aula;

const README = "../../README.md";
const START = "../../packages/aula-homepage/docs/index.html";
const METHOD = "../../packages/aula-method/METHOD.md";
const SKILL = "../../packages/aula-method/skills/aula-video/SKILL.md";

export default AulaChapter({
  id: "a-request-becomes-a-video",
  heading: say`Una petición se vuelve video`,
  metaphor:
    "la cadena: una persona a la izquierda, una ventana de navegador a la derecha, y entre ellas cuatro fichas de recursos en fila, cada una hecha a partir de la anterior y sujeta a una verificación.",
  camera: "push-in",
  timeline: () => {
    const Y = 0.65;
    const who = person([-6.2, Y]);
    const helper = agent([-2, Y]);
    const words = request([-4.9, Y]);
    const screen = browser([5.7, Y], 2.1);
    /** The left edge of the browser window, where the arrows end. */
    const SCREEN_X = 4.65;
    const c = chain({ names: NAMES, center: [-0.35, Y], scale: 0.66, lifted: 4, named: true });
    const [t0, t1, t2, t3] = c.tiles;
    if (t0 == null || t1 == null || t2 == null || t3 == null) throw new Error("four tiles");
    const toScreen = arrow([-1.5, Y], [SCREEN_X, Y], kit.aula.GREY);
    const fromCheck = arrow([(c.checks[3]?.bar.getCenter()[0] ?? 0) + 0.12, Y], [SCREEN_X, Y], kit.aula.GREY);
    const dot = finding([c.checks[1]?.bar.getCenter()[0] ?? 0, Y + 0.385]);
    // The checks start lifted and hidden: each is added and dropped by a move.
    for (const k of c.checks) k.bar.setOpacity(0);
    const helperX = -5.2;
    return [
      paragraph`una persona le pide un video a un agente de programación con palabras sencillas, y ve el resultado en un navegador.`(
        {
          sources: [README, START],
        },
      ),
      say`Una persona le pide un video a un agente de programación, con palabras sencillas.`,
      show`la figura blanca de la persona aparece a la izquierda y la figura blanca del agente en el centro; una línea corta verde azulada de palabras viaja de la persona al agente``40%`(
        (s) => {
          s.play(m.FadeIn(who.group), m.FadeIn(helper.group));
          s.add(words);
          s.play(words.animate.shift([1.6, 0]));
          s.play(m.FadeOut(words));
        },
      ),
      say`El agente hace el video con aula, y la persona lo mira en un navegador.`,
      show`una ventana azul de navegador con un marco de video vacío aparece a la derecha, y una flecha gris crece del agente hacia ella``60%`(
        (s) => {
          s.play(m.FadeIn(screen.group));
          s.play(m.GrowArrow(toScreen));
        },
      ),

      paragraph`entre la petición y la pantalla, el agente hace cuatro recursos en cadena, cada uno a partir del anterior.`(
        {
          sources: [METHOD, SKILL],
        },
      ),
      say`Este video sigue el trabajo entre la petición y la pantalla.`,
      show`la flecha gris se encoge hacia el agente, y el agente se mueve a la izquierda, así que el espacio entre él y el navegador se ensancha``70%`(
        (s) => {
          s.play(
            m.Transform(toScreen, arrow([-1.5, Y], [-1.3, Y], kit.aula.GREY), { runTime: 2.5, rateFunc: m.linear }),
          );
          s.play(m.FadeOut(toScreen, { runTime: 0.05 }));
          s.play(helper.group.animate.shift([helperX + 2, 0]), { runTime: 0.8 });
        },
      ),
      say`Ahí el agente hace cuatro recursos en cadena:`,
      say`las fuentes, el guion, el guion gráfico y la animación.`,
      show`cuatro fichas de contorno salen del agente y se deslizan a la derecha hasta formar una fila en el espacio, cada una con su nombre debajo cuando se dice, unidas por flechas grises``100%`(
        (s) => {
          // Each tile slides out of the agent in a lane over the row, then drops into place,
          // so it never crosses a tile or a name that is already there. Its name and arrow come when it stops.
          const lane = 1.1;
          const from: m.Point = [helperX, Y + lane];
          for (const t of c.tiles) t.group.shift([0, lane]);
          c.tiles.forEach((t, i) => {
            const arrowIn = c.arrows[i - 1];
            s.play(m.FadeIn(t.group, { targetPosition: from, scale: 0.1, runTime: 0.3 }));
            s.play(
              t.group.animate.shift([0, -lane]),
              m.FadeIn(t.name, { rateFunc: m.smooth }),
              ...(arrowIn == null ? [] : [m.GrowArrow(arrowIn)]),
              { runTime: 0.4 },
            );
          });
        },
      ),
      say`El agente hace cada uno a partir del anterior.`,
      show`las fichas se llenan una a la vez de izquierda a derecha, y cada relleno empieza cuando la ficha anterior ya está llena``60%`(
        (s) => {
          for (const t of c.tiles) s.play(...t.fill());
        },
      ),

      paragraph`cada recurso pasa una verificación antes de que se construya el siguiente sobre él, y un problema vuelve al recurso que lo contiene.`(
        {
          sources: [METHOD, START],
        },
      ),
      say`Cada recurso pasa una verificación antes de que el agente construya sobre él.`,
      show`una barra gris de verificación cae después de cada ficha: sobre cada una de las tres flechas, y una en el extremo derecho de la ficha Animación; las cuatro fichas vuelven a ser contornos y se llenan otra vez desde la izquierda, y cada barra de verificación se levanta cuando su ficha se llena``100%`(
        (s) => {
          for (const k of c.checks) s.add(k.bar);
          s.play(m.LaggedStart(...c.checks.map((k) => k.drop()), { lagRatio: 0.3 }));
          s.play(...c.tiles.flatMap((t) => t.empty()));
          c.tiles.forEach((t, i) => {
            const k = c.checks[i];
            s.play(...t.fill(), ...(k == null ? [] : [k.lift()]));
          });
        },
      ),
      say`Un problema vuelve al recurso que lo contiene, y ahí el agente lo corrige.`,
      show`un punto rojo aparece en la barra de verificación después de la ficha Guion y rueda de vuelta hacia la ficha Guion; la ficha se vacía a un contorno, se llena otra vez, y la barra se levanta``60%`(
        (s) => {
          const k = c.checks[1];
          if (k == null) throw new Error("check");
          s.add(dot);
          s.play(k.drop(), m.FadeIn(dot, { scale: 0.1 }));
          s.play(dot.animate.moveTo(t1.center));
          s.play(m.FadeOut(dot), ...t1.empty());
          s.play(...t1.fill(), k.lift());
        },
      ),
      say`El video llega a la persona solo después de la última verificación.`,
      show`una flecha gris crece de la última barra de verificación al navegador, y la barra de reproducción del marco de video se llena``50%`(
        (s) => {
          s.play(m.GrowArrow(fromCheck));
          s.play(m.Create(screen.played, { rateFunc: m.linear }), screen.progress(1));
        },
      ),
    ];
  },
});
