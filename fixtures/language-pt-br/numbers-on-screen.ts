import { AulaChapter, m, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "numbers-on-screen",
  heading: say`Os números da tela`,
  metaphor: "os números escritos como se leem.",
  camera: "push-in",
  timeline: () => {
    const files = m.Text("1.024", { fontSize: 48 }).moveTo([-2.6, 1.4]);
    const version = m.Text("3,5", { fontSize: 48 }).moveTo([2.6, 1.4]);
    const square = m.Square({ sideLength: 1 }).moveTo([-2.6, 0.2]);
    const price = m.Text("R$ 20", { fontSize: 48 }).moveTo([2.6, 0.2]);
    const pack = m.Text("package.json", { fontSize: 40 }).moveTo([-2.6, -1.2]);
    const whale = m.Text("Docker", { fontSize: 48 }).moveTo([2.6, -1.2]);

    return [
      paragraph({}, {}),
      say`São 1.024 arquivos e a versão 3,5 ocupa 8 GB no disco.`,
      show`os rótulos 1.024 e 3,5 aparecem``25%`((s) => {
        s.play(m.FadeIn(files), m.FadeIn(version));
      }),
      say`A área cresce com x² quando o lado dobra.`,
      show`um quadrado cresce embaixo``25%`((s) => {
        s.play(m.Create(square));
      }),

      paragraph({}, {}),
      say`O pacote custa R$ 20 e o plano inteiro custa R$ 3,5 milhões.`,
      show`o rótulo R$ 20 aparece ao lado``25%`((s) => {
        s.play(m.FadeIn(price));
      }),

      paragraph({}, {}),
      say`O arquivo package.json lista cada dependência do projeto com o seu nome e a sua versão exata.`,
      show`o rótulo package.json aparece embaixo``25%`((s) => {
        s.play(m.FadeIn(pack));
      }),
      say`O Docker guarda a imagem e o contêiner roda sem pressa.`,
      show`o rótulo Docker aparece ao lado``25%`((s) => {
        s.play(m.FadeIn(whale));
      }),

      paragraph({}, {}),
      say`A manhã inteira passa devagar quando a gente espera o coração bater duas vezes antes de abrir o arquivo package.json.`,
      show`os rótulos ficam na tela``25%`(() => {}),
    ];
  },
});
