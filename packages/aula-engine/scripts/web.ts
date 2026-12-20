// The shared React Compiler plugin of the Vite builds of aula's React code (ADR 35): the player
// (aula-player/vite.ts), the aula-cloud web app (aula-cloud-client/vite.config.ts) and the
// Storybook (aula-storybook/vite.config.ts). The one Tailwind entry of the repository is
// packages/aula-ui/src/app.css (#2156).
import babel from "@rolldown/plugin-babel";
import reactCompilerPlugin from "babel-plugin-react-compiler";

/** The React Compiler plugin of a Vite build, for the React source whose file path matches
 * `include` (Babel's pattern). A Vite config passes a pattern for its own React source and aula-ui's,
 * so vendored code such as Kumo is not compiled. Babel runs before Vite's Oxc transform strips the
 * TypeScript types. */
export function reactCompiler(include: RegExp | string): ReturnType<typeof babel> {
  return babel({ include, plugins: [reactCompilerPlugin] });
}
