import { m, AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "../../../examples/example-kit/index.ts";

import { NAMES } from "./names.ts";

const { agent, chain, person, sourceStack, thread } = kit.request;
const { TEXT, GREY } = kit.aula;

const ASK = "../../packages/aula-homepage/docs/ask.html";
const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const RESEARCH = "../../packages/aula-method/skills/aula-video-research/SKILL.md";

const frameOf = (p: m.Mobject): m.Mobject => p.submobjects[0] ?? p;
const rulesOf = (p: m.Mobject): m.Mobject[] => p.submobjects.slice(1);

export default AulaChapter({
  id: "sources-come-first",
  heading: say`Las fuentes van primero`,
  metaphor:
    "la pila de fuentes: un montón de páginas grises que alimenta la primera ficha de la cadena, y cada párrafo del guion cuelga de una página por un hilo gris fino.",
  camera: "drift",
  timeline: () => {
    const Y = 0.35;
    const PAGE_W = 0.75;
    const AGENT_Y = -0.85;
    const AGENT_X = 3.0;
    // The chain, as the first chapter leaves it: it shrinks into a small row at the top.
    const row = chain({ names: NAMES, center: [0, Y], made: 4 });
    const SMALL = 0.65;
    const TOP = 2.1;
    // The stack of all the pages of the chapter: three grow from the Sources tile, four come from the person
    // and two are short pages that the agent cuts.
    const stack = sourceStack([-1.0, Y], 9, PAGE_W);
    const pageAt = (i: number): m.Mobject => stack.pages[i] ?? stack.group;
    const grown = [0, 1, 2].map(pageAt);
    const given = [3, 4, 5, 6].map(pageAt);
    const shorts = [7, 8].map(pageAt);
    for (const p of shorts) p.scale(0.7);
    const finals = [...grown, ...given].map((p) => p.getCenter());

    const who = person([-5.5, Y]);
    const robot = agent([AGENT_X + 5.2, AGENT_Y], 0.9);
    // Two whole pages that the agent pulls in, with their lines apart so that the agent can cut them out.
    const wholes = [0, 1].map((i) => sourceStack([AGENT_X + 6.4 + i * 1.3, 0.2], 1, PAGE_W).group);
    const wholeFrames = wholes.map((w) => frameOf(w.submobjects[0] ?? w));
    const cutLines = wholes.map((w) => {
      const page = w.submobjects[0] ?? w;
      const lines = rulesOf(page);
      page.remove(...lines);
      return lines;
    });

    // The three paragraph bars, each with teal word lines, and the sentence with no source.
    const BAR_X = 5.1;
    const barYs = [1.3, 0.7, 0.1];
    const bars = barYs.map((y) =>
      m.VGroup(
        m.Line([BAR_X - 0.8, y], [BAR_X + 0.8, y]).setStroke(GREY, { width: 6 }),
        m.Line([BAR_X - 0.7, y - 0.22], [BAR_X - 0.1, y - 0.22]).setStroke(TEXT, { width: 4 }),
        m.Line([BAR_X - 0.7, y - 0.4], [BAR_X - 0.4, y - 0.4]).setStroke(TEXT, { width: 4 }),
      ),
    );
    const threads = [8, 5, 1].map((pi, i) => thread([BAR_X - 0.8, barYs[i] ?? 0], pageAt(pi)));
    const sentence = m.Line([BAR_X - 0.7, -0.7], [BAR_X + 0.5, -0.7]).setStroke(TEXT, { width: 4 });

    // The four hooks in a column right of the stack, each with a grey paragraph bar under it.
    const HOOK_X = 0.9;
    const hookYs = [0.9, 0.2, -0.5, -1.2];
    const hooks = hookYs.map((y) =>
      m.VGroup(
        m.Line([HOOK_X - 0.3, y], [HOOK_X - 0.1, y]).setStroke(GREY, { width: 3 }),
        m.Circle({ radius: 0.1 }).setStroke(GREY, { width: 3 }).moveTo([HOOK_X, y]),
      ),
    );
    const hookBars = hookYs.map((y) =>
      m.Line([HOOK_X - 0.4, y - 0.3], [HOOK_X + 1.0, y - 0.3]).setStroke(GREY, { width: 6 }),
    );
    const hung = hookYs.slice(0, 3).map(() => sourceStack(pageAt(8).getCenter(), 1, 0.4).group);

    return [
      paragraph`el guion afirma solo lo que dicen las fuentes, y las fuentes vienen de la persona o de un paso de investigación.`(
        {
          sources: [METHOD, ASK, RESEARCH],
        },
      ),
      say`El guion afirma solo lo que dicen las fuentes.`,
      show`la cadena se encoge en una fila pequeña arriba; la ficha Fuentes crece y se vuelve una pila de páginas grises a la izquierda``30%`(
        (s) => {
          s.add(row.group);
          s.wait();
          s.play(row.group.animate.scale(SMALL).moveTo([0, TOP]));
          const from = row.tiles[0]?.frame.getCenter() ?? [0, TOP];
          grown.forEach((p) => p.scale(0.4).moveTo(from));
          s.add(...grown);
          // The pages lift out of the tile and fan out below it, then settle into the stack.
          s.play(
            m.LaggedStart(
              ...grown.map((p, i) => p.animate.moveTo([from[0] + (i - 1) * 0.3, from[1] - 0.8]).scale(1.75)),
              { lagRatio: 0.3 },
            ),
          );
          s.play(
            m.LaggedStart(...grown.map((p, i) => p.animate.moveTo(finals[i] ?? from).scale(1 / 0.7)), {
              lagRatio: 0.3,
            }),
          );
        },
      ),
      say`La persona puede dar las fuentes: archivos, una carpeta, enlaces o un texto.`,
      show`la figura de la persona aparece en el extremo izquierdo, y cuatro páginas se deslizan desde ella hasta la pila``60%`(
        (s) => {
          s.play(m.FadeIn(who.group));
          given.forEach((p, i) => p.moveTo([-4.5, Y]).shift([0, 0.02 * i]));
          s.add(...given);
          s.play(m.LaggedStart(...given.map((p, i) => p.animate.moveTo(finals[3 + i] ?? [0, 0])), { lagRatio: 0.35 }));
        },
      ),
      say`El agente investiga primero si solo hay un tema, y guarda extractos textuales en la carpeta de notas.`,
      show`la figura del agente trae dos páginas desde el borde derecho, corta unas líneas grises de cada una y las deja en la pila como páginas nuevas y cortas; el resto de cada página sale del cuadro``100%`(
        (s) => {
          const left = m.mul(m.LEFT, 5.2);
          s.add(robot.group, ...wholes, ...cutLines.flat());
          s.play(
            robot.group.animate.shift(left),
            ...wholes.map((w) => w.animate.shift(left)),
            ...cutLines.flat().map((l) => l.animate.shift(left)),
          );
          // The short pages appear under the lines, the lines fly onto them.
          s.play(...shorts.map((p) => m.FadeIn(frameOf(p))));
          s.remove(...cutLines.flat());
          s.add(...cutLines.flat());
          s.play(
            m.LaggedStart(
              ...cutLines.map((lines, i) =>
                m.AnimationGroup(
                  ...lines.map((l, j) =>
                    l.animate.moveTo(rulesOf(shorts[i] ?? stack.group)[j]?.getCenter() ?? [0, 0]).scale(0.7),
                  ),
                ),
              ),
              { lagRatio: 0.5 },
            ),
          );
          s.remove(...cutLines.flat());
          s.add(...shorts.flatMap(rulesOf));
          s.play(...wholeFrames.map((f) => f.animate.shift(m.mul(m.RIGHT, 5))));
          s.remove(...wholes);
        },
      ),

      paragraph`cada párrafo nombra su fuente, y una oración sin fuente se elimina.`({
        sources: [METHOD, RULES],
      }),
      say`Cada párrafo del guion nombra los archivos de donde viene.`,
      show`tres barras grises finas de párrafo, cada una con líneas cortas verde azuladas de palabras, aparecen a la derecha, y un hilo gris fino va de cada barra a una página de la pila``60%`(
        (s) => {
          s.play(m.LaggedStart(...bars.map((b) => m.FadeIn(b, { shift: m.mul(m.LEFT, 0.5) })), { lagRatio: 0.3 }));
          s.play(m.LaggedStart(...threads.map((t) => m.Create(t)), { lagRatio: 0.3 }));
        },
      ),
      say`Una oración sin fuente no tiene hilo, y el agente la elimina.`,
      show`una línea corta verde azulada de oración, sin hilo, aparece bajo las tres barras, y el agente la empuja fuera del cuadro``40%`(
        (s) => {
          s.play(m.FadeIn(sentence));
          s.wait();
          s.play(robot.group.animate.shift(m.mul(m.RIGHT, 0.9)));
          s.play(robot.group.animate.shift(m.mul(m.RIGHT, 2.2)), sentence.animate.shift(m.mul(m.RIGHT, 2.2)));
          s.play(sentence.animate.shift(m.mul(m.RIGHT, 2.5)));
          s.remove(sentence);
          s.play(robot.group.animate.shift(m.mul(m.LEFT, 3.1)));
        },
      ),
      say`Un video solo es tan correcto como sus fuentes.`,

      paragraph`la investigación termina cuando cada pregunta tiene una fuente, y una pregunta sin fuente es un vacío que va a la persona.`(
        {
          sources: [RESEARCH, ASK],
        },
      ),
      say`La investigación termina cuando cada pregunta del video tiene una fuente.`,
      show`las barras y los hilos se van; cuatro ganchos grises crecen en una columna desde el borde de la pila, cada uno con una barra gris fina de párrafo debajo, y una página se desliza de la pila hasta tres de ellos``60%`(
        (s) => {
          s.play(m.FadeOut(m.VGroup(...bars, ...threads)));
          // The hooks grow out of the right edge of the stack.
          for (const h of hooks) h.shift([-0.9, 0]);
          s.play(
            m.LaggedStart(...hooks.map((h) => m.AnimationGroup(m.FadeIn(h), h.animate.shift([0.9, 0]))), {
              lagRatio: 0.25,
            }),
          );
          s.play(m.LaggedStart(...hookBars.map((b) => m.FadeIn(b)), { lagRatio: 0.25 }));
          s.add(...hung);
          s.play(
            m.LaggedStart(...hung.map((h, i) => h.animate.moveTo([HOOK_X + 0.2, hookYs[i] ?? 0])), { lagRatio: 0.4 }),
          );
        },
      ),
      say`Una pregunta sin fuente es un vacío, así que el guion la deja fuera.`,
      show`la barra bajo el gancho vacío se desvanece de la columna, y el gancho queda vacío``40%`((s) => {
        s.play(m.FadeOut(hookBars[3] ?? stack.group));
      }),
      say`El agente le indica a la persona cada vacío.`,
      show`el gancho vacío cruza el cuadro hasta la figura de la persona``40%`((s) => {
        const hook = hooks[3] ?? stack.group;
        // Under the stack, then across to the person.
        s.play(hook.animate.moveTo([-1.0, -1.3]), { runTime: 1.2 });
        s.play(hook.animate.moveTo([-3.4, 0.2]).scale(7).setStroke(kit.aula.GREY, { width: 9 }), { runTime: 1.2 });
      }),
    ];
  },
});
