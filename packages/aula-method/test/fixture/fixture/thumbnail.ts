// A one-chapter fixture for kit tests of the rules of the method (`aula check --json`). Its
// project theme is the method (this folder's theme.ts, #1433).
// One yellow square. The paragraph has no mechanism, so aula check warns.
import { AulaDrawing, m } from "@beff/aula";

export default AulaDrawing(() => m.Circle());
