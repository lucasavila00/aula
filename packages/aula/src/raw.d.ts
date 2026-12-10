// The type of an import with `?raw`: the text of the file (`import text from "./sample.ts?raw"`).
// `aula` and its bundler load it; a code panel shows a sample that `tsc` checks.
declare module "*?raw" {
  const text: string;
  export default text;
}
