// The shared React Compiler plugin of the Vite builds of aula's React code (ADR 35): the player
// (aula-player/vite.ts), the aula-cloud web app (aula-cloud-client/vite.config.ts) and the
// Storybook (aula-storybook/vite.config.ts). The one Tailwind entry of the repository is
// packages/aula-ui/src/app.css (#2156).
import babel from "@rolldown/plugin-babel";
import reactCompilerPlugin from "babel-plugin-react-compiler";

/** The React Compiler plugin of a Vite build: it compiles every `.ts` and `.tsx` file under
 * `packages/`, so a new React file or package needs no change here. It skips `node_modules` and
 * the vendored Kumo block (aula-cloud-client/src/kumo/), which the React lint does not check.
 * The compiler changes only components (they return JSX) and hooks (`use` and a capital letter),
 * so a file with no JSX tag end (`</`, `/>`) and no hook name skips Babel: a cheap check of its
 * text. Babel runs before Vite's Oxc transform strips the TypeScript types. */
export function reactCompiler(): ReturnType<typeof babel> {
  return babel({
    include: /\/packages\/[^?]*\.tsx?$/,
    exclude: [/\/node_modules\//, /\/packages\/aula-cloud-client\/src\/kumo\//],
    presets: [
      {
        preset: () => ({ plugins: [reactCompilerPlugin] }),
        rolldown: { filter: { code: /\buse[A-Z]|<\/|\/>/ } },
      },
    ],
  });
}
