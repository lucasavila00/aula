import { AulaChapter, m, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "numbers-on-screen",
  heading: say`Los números de la pantalla`,
  metaphor: "los números escritos como se leen.",
  camera: "push-in",
  timeline: () => {
    const files = m.Text("1.024", { fontSize: 48 }).moveTo([-2.6, 1.4]);
    const version = m.Text("3,5", { fontSize: 48 }).moveTo([2.6, 1.4]);
    const square = m.Square({ sideLength: 1 }).moveTo([-2.6, 0.2]);
    const price = m.Text("US$ 20", { fontSize: 48 }).moveTo([2.6, 0.2]);
    const pack = m.Text("package.json", { fontSize: 40 }).moveTo([-2.6, -1.2]);
    const whale = m.Text("Docker", { fontSize: 48 }).moveTo([2.6, -1.2]);

    return [
      paragraph({}, {}),
      say`Son 1.024 archivos y la versión 3,5 ocupa 8 GB en el disco.`,
      show`los rótulos 1.024 y 3,5 aparecen``25%`((s) => {
        s.play(m.FadeIn(files), m.FadeIn(version));
      }),
      say`El área crece con x² cuando el lado se duplica.`,
      show`un cuadrado crece abajo``25%`((s) => {
        s.play(m.Create(square));
      }),

      paragraph({}, {}),
      say`El paquete cuesta US$ 20 y el plan entero cuesta $ 3,5 millones.`,
      show`el rótulo US$ 20 aparece al lado``25%`((s) => {
        s.play(m.FadeIn(price));
      }),

      paragraph({}, {}),
      say`El archivo package.json lista cada dependencia del proyecto con su nombre y su versión exacta.`,
      show`el rótulo package.json aparece abajo``25%`((s) => {
        s.play(m.FadeIn(pack));
      }),
      say`El Docker guarda la imagen y el contenedor corre sin prisa.`,
      show`el rótulo Docker aparece al lado``25%`((s) => {
        s.play(m.FadeIn(whale));
      }),

      paragraph({}, {}),
      say`La mañana entera pasa despacio cuando esperamos que el corazón lata dos veces antes de abrir el nuevo archivo package.json.`,
      show`los rótulos quedan en la pantalla``25%`(() => {}),
    ];
  },
});
