// The scene runner: imports a section's scene.ts, runs its text pass or its render pass on the
// engine (runScene in @beff/lonim), and turns every failure into a diagnostic at the scene
// line: an engine rule, a kit error, a JS error, an import or syntax error. Scenes run in this
// process, on the one engine instance; each run imports the scene module fresh.
import path from "node:path";
import { pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";

import * as Engine from "@beff/lonim";
import { EngineError } from "@beff/lonim/errors";
import type { Diagnostic, Frame, Location, SectionText, Theme } from "@beff/lonim/text";
import { near } from "@beff/lonim/text";
import type { FsCapability } from "./capabilities.ts";
import { error, isError, withSources } from "./problems.ts";
import { type Recipe, sceneFile } from "./recipe.ts";

/** What the runner needs of the project: its root (diagnostics name files from it) and the
 * theme of its chrome (the module named by the "theme" key of its "lonim" config). */
export interface RunnerProject {
  root: string;
  theme: Theme;
}

/** A runner result: `ok` is false when errors stopped the scene. */
export interface RunResult {
  ok: boolean;
  diagnostics: Diagnostic[];
}

/** Options of a render pass. */
export interface BuildOptions {
  /** Frames per second (default 15, the Lottie rate). */
  fps?: number | undefined;
  /** Run every check and draw no frames. */
  lint?: boolean | undefined;
  /** `"a-b"`: draw only local cues a to b. */
  cues?: string | null | undefined;
  /** The section's text pass; run here when not given. */
  text?: SectionText | null | undefined;
  /** Where to write the Lottie JSON (atomically); without it the result carries `lottie`. */
  lottiePath?: string | null | undefined;
}

/** A built section. */
export interface BuildResult extends RunResult {
  frames: number;
  windowStart?: number | undefined;
  sceneSeconds: number;
  lottie?: string | undefined;
  lottiePath?: string | undefined;
}

/** Frames per second of the Lottie files. */
export const FPS = 15;

/** The glue between a scene and the engine: its frames are never a scene place. */
const GLUE = [
  `${path.dirname(new URL(import.meta.resolve("@beff/lonim")).pathname)}/`,
  new URL(import.meta.url).pathname,
];

/** Names a "did you mean" may suggest: the names on `m` and the Mobject methods. */
const M_NAMES = Object.keys(Engine.m);
const NAMES = [
  ...Object.keys(Engine),
  ...M_NAMES,
  ...Object.getOwnPropertyNames(Engine.m.Mobject.prototype).filter((n) => n !== "constructor"),
].toSorted();

let imports = 0;

/** One frame of a V8 stack. */
interface StackFrame {
  function: string;
  file: string;
  line: number;
  col: number;
}

function framePath(at: string): string | undefined {
  if (at.startsWith("file:")) return decodeURIComponent(new URL(at).pathname);
  return at.startsWith("/") ? at : undefined;
}

/** The frames of a V8 stack in files (no `node:` or `wasm://` frames). */
function frames(stack: string): StackFrame[] {
  const out: StackFrame[] = [];
  for (const raw of stack.split("\n")) {
    const line = raw.trim();
    if (!line.startsWith("at ")) continue;
    const body = line.slice(3);
    const paren = /^(.*) \((.*)\)$/.exec(body);
    const fn = paren?.[1] ?? "";
    const at = paren?.[2] ?? body;
    const m = /^(.*):(\d+):(\d+)$/.exec(at);
    if (m?.[1] === undefined || m[2] === undefined || m[3] === undefined) continue;
    const file = framePath(m[1]);
    if (file === undefined) continue;
    out.push({ function: fn.replace(/^(async |new )/, ""), file, line: Number(m[2]), col: Number(m[3]) });
  }
  return out;
}

/** The location of a syntax error in an imported module: V8 starts the stack with `file:line`. */
function syntaxLocation(stack: string): { file: string; line: number } | undefined {
  const first = stack.split("\n")[0] ?? "";
  const m = /^(file:\S+?):(\d+)$/.exec(first);
  if (m?.[1] === undefined || m[2] === undefined) return undefined;
  const file = framePath(m[1]);
  return file === undefined ? undefined : { file, line: Number(m[2]) };
}

function propertyOf(e: unknown, key: string): unknown {
  return typeof e === "object" && e !== null ? Reflect.get(e, key) : undefined;
}

function stringOf(e: unknown, key: string): string | undefined {
  const v = propertyOf(e, key);
  return typeof v === "string" ? v : undefined;
}

/** The diagnostic of a thrown value: the first frame in the scene file is the location, the
 * kit frames before it are the stack. */
export function diagnosticOf(thrown: unknown, root: string, scene: string): Diagnostic {
  const rel = (file: string): string => path.relative(root, file);
  if (!(thrown instanceof Error)) {
    return error("E-JS-THROW", `threw ${typeof thrown === "string" ? thrown : String(thrown)}, not an Error`, {
      hint: "throw errors with fail(code, message) in kit code",
    });
  }
  const stack = thrown.stack ?? "";
  const all = frames(stack).filter((f) => !GLUE.some((g) => f.file.startsWith(g)));
  const primary = all.findIndex((f) => f.file === scene);
  const at = primary >= 0 ? all[primary] : thrown instanceof EngineError ? undefined : all[0];
  const kit: Frame[] = (primary >= 0 ? all.slice(0, primary) : all.slice(1)).map((f) => ({
    function: f.function,
    location: { file: rel(f.file), line: f.line, col: f.col },
  }));
  let location: Location | undefined =
    at === undefined ? undefined : { file: rel(at.file), line: at.line, col: at.col };
  let message = thrown.message;
  let code = stringOf(thrown, "code");
  let hint = stringOf(thrown, "hint");
  const related: { label: string; location: Location }[] = [];
  if (thrown instanceof EngineError) {
    const own = thrown.diagnostic.location;
    if (own !== undefined) {
      if (location !== undefined && (own.line !== location.line || own.file !== location.file)) {
        related.push({ label: "called at", location });
      }
      location = own;
    }
    related.push(...thrown.diagnostic.related);
  }
  if (code === undefined) {
    if (thrown.name === "SyntaxError") {
      const where = syntaxLocation(stack);
      if (where !== undefined) location = { file: rel(where.file), line: where.line, col: 0 };
      const missing = /does not provide an export named '([^']+)'/.exec(message);
      if (missing?.[1] !== undefined) {
        const n = near(missing[1], NAMES);
        code = "E-JS-IMPORT";
        if (n !== undefined) hint = `did you mean ${n}?`;
      } else {
        code = "E-JS-SYNTAX";
        message = `syntax error: ${message}`;
      }
    } else if (thrown.name === "ReferenceError") {
      code = "E-JS-REFERENCE";
      const bare = message.replace(/ is not defined$/, "");
      if (bare !== message) {
        const n = near(bare, M_NAMES);
        hint =
          n === bare
            ? `engine names are on m: m.${n}`
            : n === undefined
              ? "declare it with const before using it, or import it"
              : `did you mean m.${n}? engine names are on m: import { m } from "@beff/lonim"`;
      }
    } else if (thrown.name === "TypeError") {
      code = "E-JS-TYPE";
      const call = /^(.*) is not a function/.exec(message);
      if (call?.[1] !== undefined) {
        const last = call[1].split(".").at(-1) ?? call[1];
        const n = near(last, NAMES);
        const onM = call[1] === `m.${last}` && n !== undefined && M_NAMES.includes(n);
        if (n !== undefined && n !== last) hint = `did you mean ${onM ? "m." : ""}${n}?`;
      } else if (message.startsWith("Cannot read properties of")) {
        hint =
          "the value before the dot is undefined or null: check that it was made, or returned by the function that made it";
      }
    } else if (thrown.name === "RangeError") {
      code = "E-JS-RANGE";
      if (message.includes("call stack")) hint = "too much recursion or a loop that never ends";
    } else if (code === undefined && message.startsWith("unreachable")) {
      code = "E-ENGINE-PANIC";
      hint = "an engine bug, not a scene error: report it with the scene line";
    } else {
      code = "E-JS-ERROR";
    }
  }
  return {
    severity: "error",
    code,
    message,
    ...(location === undefined ? {} : { location }),
    stack: kit,
    ...(hint === undefined ? {} : { hint }),
    related,
  };
}

type Loaded = { ok: true; scene: Engine.SceneDefinition; file: string } | { ok: false; diagnostics: Diagnostic[] };

/** Imports the scene of section `index` (from 1). */
async function load(
  capabilities: Capabilities<FsCapability>,
  root: string,
  recipe: Recipe,
  index: number,
): Promise<Loaded> {
  const folder = recipe.sections[index - 1];
  if (folder === undefined) {
    return {
      ok: false,
      diagnostics: [
        error(
          "E-RECIPE-SECTION",
          `${recipe.slug} has sections 1 to ${String(recipe.sections.length)}; there is no section ${String(index)}`,
        ),
      ],
    };
  }
  const file = sceneFile(folder);
  const rel = path.relative(root, file);
  try {
    await capabilities.fs.access(file);
  } catch {
    return {
      ok: false,
      diagnostics: [
        error("E-RECIPE-NO-SCENE", `${rel} does not exist`, {
          hint: "write the section's scene: export default defineScene({ heading, metaphor }, (s) => { … })",
        }),
      ],
    };
  }
  let module: unknown;
  try {
    imports += 1;
    module = await import(`${pathToFileURL(file).href}?run=${String(imports)}`);
  } catch (e) {
    return { ok: false, diagnostics: [diagnosticOf(e, root, file)] };
  }
  const scene: unknown = propertyOf(module, "default");
  if (!Engine.isSceneDefinition(scene)) {
    return {
      ok: false,
      diagnostics: [
        error("E-JS-NO-DEFAULT", `${rel} has no default export made by defineScene`, {
          location: { file: rel, line: 1, col: 0 },
          hint: "write `export default defineScene({ heading, metaphor }, (s) => { … })`",
        }),
      ],
    };
  }
  return { ok: true, scene, file };
}

/** Runs `f` (a scene pass); a throw is a diagnostic at the scene line. */
function attempt<T>(
  root: string,
  file: string,
  f: () => T,
): { ok: true; value: T } | { ok: false; diagnostic: Diagnostic } {
  try {
    return { ok: true, value: f() };
  } catch (e) {
    return { ok: false, diagnostic: diagnosticOf(e, root, file) };
  }
}

/** The text pass of section `index` (from 1): what its scene writes. */
export async function sectionText(
  capabilities: Capabilities<FsCapability>,
  project: RunnerProject,
  recipe: Recipe,
  index: number,
): Promise<RunResult & { text?: SectionText | undefined }> {
  const { root, theme } = project;
  const loaded = await load(capabilities, root, recipe, index);
  if (!loaded.ok) return { ok: false, diagnostics: await withSources(capabilities, root, loaded.diagnostics) };
  const rel = path.relative(root, loaded.file);
  const pass: Engine.Pass = { kind: "text", theme, section: index, count: recipe.sections.length + 1 };
  const run = attempt(root, loaded.file, () => Engine.runScene(loaded.scene, pass, rel));
  if (!run.ok) return { ok: false, diagnostics: await withSources(capabilities, root, [run.diagnostic]) };
  const diagnostics = await withSources(capabilities, root, run.value.diagnostics);
  const ok = !diagnostics.some(isError);
  return ok ? { ok, diagnostics, text: run.value.text } : { ok, diagnostics };
}

/** The render pass of section `index` (0 is the title card) against the narration meta JSON:
 * its Lottie, its length in frames and the lint findings. Only that section must be narrated. */
export async function buildSection(
  capabilities: Capabilities<FsCapability>,
  project: RunnerProject,
  recipe: Recipe,
  index: number,
  metaJson: string,
  options: BuildOptions = {},
): Promise<BuildResult> {
  const { root, theme } = project;
  const fps = options.fps ?? FPS;
  const lint = options.lint ?? false;
  const name = recipe.names[index] ?? "";
  const failed = async (diagnostics: Diagnostic[]): Promise<BuildResult> => ({
    ok: false,
    diagnostics: await withSources(capabilities, root, diagnostics),
    frames: 0,
    sceneSeconds: 0,
  });
  let run: Engine.SceneRun;
  if (index === 0) {
    const title = attempt(root, "", () => Engine.runTitle(metaJson, theme, name, fps, lint));
    if (!title.ok) return failed([title.diagnostic]);
    run = title.value;
  } else {
    let text = options.text ?? undefined;
    if (text === undefined) {
      const t = await sectionText(capabilities, project, recipe, index);
      if (t.text === undefined) return { ...t, frames: 0, sceneSeconds: 0 };
      text = t.text;
    }
    const loaded = await load(capabilities, root, recipe, index);
    if (!loaded.ok) return failed(loaded.diagnostics);
    const rel = path.relative(root, loaded.file);
    const pass: Engine.Pass = {
      kind: "render",
      theme,
      metaJson,
      section: index,
      name,
      fps,
      lint,
      cues: options.cues ?? undefined,
      text,
    };
    const scene = loaded.scene;
    const rendered = attempt(root, loaded.file, () => Engine.runScene(scene, pass, rel));
    if (!rendered.ok) return failed([rendered.diagnostic]);
    run = rendered.value;
  }
  const diagnostics = await withSources(capabilities, root, run.diagnostics);
  const result: BuildResult = {
    ok: !diagnostics.some(isError),
    diagnostics,
    frames: run.frames,
    windowStart: run.windowStart,
    sceneSeconds: run.sceneSeconds,
  };
  const lottiePath = options.lottiePath ?? undefined;
  if (lottiePath === undefined) return { ...result, lottie: run.lottie };
  const temporary = `${lottiePath}.${String(imports)}.tmp`;
  await capabilities.fs.writeFile(temporary, run.lottie, "utf8");
  await capabilities.fs.rename(temporary, lottiePath);
  return { ...result, lottiePath };
}
