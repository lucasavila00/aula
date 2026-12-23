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
  heading: say`O código desenha cada nota`,
  metaphor:
    "plugues âmbar preenchem os encaixes vazios da coluna da linha do tempo, e cada plugue desenha uma imagem num quadro de vídeo ao lado.",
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
    const frameLabel = label("rótulo", GREY).moveTo(labelIn);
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
      paragraph`a animação é uma função para cada show, e ela desenha a imagem que a sua nota descreve.`({
        sources: [METHOD, CHAPTERS],
      }),
      say`A animação é código, com uma função para cada show.`,
      show`a coluna da linha do tempo fica à esquerda; um plugue âmbar desliza para o encaixe do seu primeiro bloco show``40%`(
        (s) => {
          s.play(m.LaggedStart(...main.parts.map((p) => m.FadeIn(p)), { lagRatio: 0.1 }));
          s.add(plug0);
          s.play(plug0.animate.shift([-0.8, 0]).setOpacity(1));
        },
      ),
      say`Cada função desenha a imagem que sua nota descreve, e nada além.`,
      show`uma seta cinza vai do plugue até um quadro de vídeo à direita, onde um quadrado cinza se desenha``60%`(
        (s) => {
          s.play(m.FadeIn(win.group), m.GrowArrow(toFrame));
          s.play(m.Create(square));
        },
      ),

      paragraph`depois do storyboard os capítulos são independentes, então vários agentes podem animá-los em paralelo.`(
        {
          sources: [METHOD],
        },
      ),
      say`Agora os capítulos são independentes, então vários agentes podem animá-los em paralelo.`,
      show`a coluna e o quadro encolhem para a esquerda; quatro colunas a mais aparecem ao lado, cada uma com sua própria figura branca de agente, e plugues caem em todos os encaixes ao mesmo tempo``100%`(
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
      say`Cada capítulo começa assim que a revisão aprova o seu texto.`,

      paragraph`o aula lê cada capítulo e aponta os defeitos que um programa consegue achar, como um objeto fora da área segura.`(
        {
          sources: [METHOD, RULES],
        },
      ),
      say`O aula lê cada capítulo e aponta o que um programa consegue achar.`,
      show`as outras colunas saem, e a primeira coluna e seu quadro voltam a crescer; uma caixa violeta do aula aparece acima da coluna, e uma linha violeta desce pela coluna, do alto para baixo``60%`(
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
      say`Aqui um rótulo está fora da área segura, perto demais da borda do quadro.`,
      show`uma borda cinza tracejada aparece dentro do quadro de vídeo; um rótulo cinza no quadro ultrapassa essa borda, e um ponto vermelho aparece no plugue que o desenhou``40%`(
        (s) => {
          s.play(m.Create(edge));
          s.add(frameLabel);
          s.play(frameLabel.animate.moveTo(labelOut));
          s.add(dot);
          s.play(m.FadeIn(dot));
        },
      ),
      say`O agente move o rótulo para dentro, e a marca vermelha some.`,
      show`o rótulo desliza de volta para dentro da borda tracejada, e o ponto vermelho sai do plugue``40%`((s) => {
        s.play(frameLabel.animate.moveTo(labelIn), m.FadeOut(dot));
      }),

      paragraph`um segundo agente compara uma imagem parada de cada movimento com a sua nota e devolve ao código um movimento reprovado.`(
        {
          sources: [METHOD, REVIEW],
        },
      ),
      say`O aula preview desenha uma imagem parada de cada movimento e folhas de quadros a cada meio segundo.`,
      show`a caixa violeta e a borda tracejada saem; uma grade de quadros pequenos se abre a partir do quadro de vídeo, para a direita``60%`(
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
      say`Um segundo agente compara cada imagem com a sua nota e devolve ao código um movimento reprovado.`,
      show`a figura do segundo agente aparece ao lado da grade, tira do bloco show da coluna a linha de nota em verde-azulado e a segura junto de um quadro pequeno; um ponto vermelho rola desse quadro de volta ao plugue que o desenhou, o plugue sai do encaixe, e um plugue novo cai de cima no encaixe vazio``100%`(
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
