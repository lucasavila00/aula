import { AulaChapter, m, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "sound-of-the-language",
  heading: say`El sonido del idioma`,
  metaphor: "la voz que lee cada palabra en su idioma.",
  camera: "push-in",
  timeline: () => {
    const voice = m.Text("la voz", { fontSize: 48 }).moveTo([-1.8, 0.8]);
    const tempo = m.Text("50 ms", { fontSize: 48 }).moveTo([1.8, 0.8]);
    const year = m.Text("2024", { fontSize: 48 }).moveTo([-1.8, -0.8]);
    const rain = m.Text("la lluvia", { fontSize: 48 }).moveTo([1.8, -0.8]);

    return [
      paragraph({}, {}),
      say`La narración lee cada palabra con la voz de su idioma.`,
      show`las palabras la voz aparecen``25%`((s) => {
        s.play(m.FadeIn(voice));
      }),
      say`¿Por qué el backend tarda 50 ms en responder?`,
      show`el rótulo 50 ms aparece al lado``25%`((s) => {
        s.play(m.FadeIn(tempo));
      }),

      paragraph({}, {}),
      say`En 2024, el corazón de la mañana guarda cada archivo con cariño.`,
      show`el rótulo 2024 aparece abajo``25%`((s) => {
        s.play(m.FadeIn(year));
      }),
      say`¡La lluvia cae sobre el cerro y el niño corre a la calle!`,
      show`el rótulo la lluvia aparece al lado``25%`((s) => {
        s.play(m.FadeIn(rain));
      }),
    ];
  },
});
