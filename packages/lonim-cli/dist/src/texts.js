// The text of a recipe's sections (the scenes' text pass, in the runner) and what is made from
// it: the narration script, the review views, the narration or its estimate.
import path from "node:path";
import { parseNarration, readNarration } from "./narration.js";
import { Problems, error, withSources } from "./problems.js";
import { exists, header, relative, sceneFile, writeOutput } from "./recipe.js";
/** The problems of a section that cannot run before its scene is imported. */
export async function sectionProblems(capabilities, project, recipe, index) {
    const folder = recipe.sections[index - 1];
    if (folder === undefined) {
        return [
            error("E-RECIPE-SECTION", `${recipe.slug} has sections 1 to ${String(recipe.sections.length)}; there is no section ${String(index)}`),
        ];
    }
    const file = sceneFile(folder);
    if (await exists(capabilities, file))
        return [];
    return [
        error("E-RECIPE-NO-SCENE", `${relative(project, file)} does not exist`, {
            hint: 'write the section\'s scene: import { defineScene } from "@beff/lonim"; export default defineScene({ heading: "…", metaphor: "…" }, (s) => { … });',
        }),
    ];
}
/** The text of section `index` (from 1): its text pass. Throws Problems. */
export async function sectionText(capabilities, project, recipe, index) {
    const early = await sectionProblems(capabilities, project, recipe, index);
    if (early.length)
        throw new Problems(early);
    const result = await capabilities.runner.sectionText(recipe, index);
    if (!result.ok || !result.text)
        throw new Problems(await withSources(capabilities, project.root, result.diagnostics));
    return result.text;
}
/** The text of every section (section 1 first); throws the problems of all sections. */
export async function texts(capabilities, project, recipe) {
    const results = await Promise.allSettled(recipe.sections.map((_, i) => sectionText(capabilities, project, recipe, i + 1)));
    const problems = [];
    const out = [];
    for (const r of results) {
        if (r.status === "fulfilled")
            out.push(r.value);
        else if (r.reason instanceof Problems)
            problems.push(...r.reason.diagnostics);
        else
            throw r.reason;
    }
    if (problems.length)
        throw new Problems(problems);
    return out;
}
/** Writes the narration script that Kokoro reads into the output folder; returns its path. */
export async function writeScript(capabilities, project, recipe) {
    const markdown = capabilities.engine.scriptMarkdown(recipe.title, await texts(capabilities, project, recipe), false);
    return writeOutput(capabilities, recipe, "script.md", markdown);
}
/** The script for review, with the scene line of each heading and paragraph. */
export async function scriptView(capabilities, project, recipe) {
    return capabilities.engine.scriptMarkdown(recipe.title, await texts(capabilities, project, recipe), true);
}
/** The storyboard for review: the header, then each section's notes with their lines. */
export async function storyboardView(capabilities, project, recipe) {
    const all = await texts(capabilities, project, recipe);
    return capabilities.engine.storyboardView(await header(capabilities, recipe), all);
}
/** The Markdown of one section as in the script, with the scene line of its heading and paragraphs. */
export function sectionMarkdown(capabilities, title, text) {
    // The script is `# <title>`, a blank line, then each section's Markdown.
    return capabilities.engine.scriptMarkdown(title, [text], true).slice(`# ${title}\n\n`.length);
}
/** The section headings (section 1 first). */
export async function headings(capabilities, project, recipe) {
    return (await texts(capabilities, project, recipe)).map((t) => t.heading);
}
/** The narration timings estimated from a script file, as the narration would read it. */
export async function estimate(capabilities, script, readings) {
    const markdown = await capabilities.fs.readFile(script, "utf8");
    const readingsJson = readings !== null && (await exists(capabilities, readings))
        ? await capabilities.fs.readFile(readings, "utf8")
        : undefined;
    return parseNarration(capabilities.engine.estimateNarration(markdown, readingsJson));
}
/** Estimated seconds of each section of a script file. */
export async function estimateSeconds(capabilities, script, readings) {
    const n = await estimate(capabilities, script, readings);
    return n.sections.map((s) => (s.endFrame - s.startFrame) / n.sampleRate);
}
/** The narration's timings, or an estimate from the script when not narrated yet. */
export async function narrationOrEstimate(capabilities, project, recipe) {
    const file = path.join(recipe.output, "narration.meta.json");
    if (await exists(capabilities, file))
        return readNarration(capabilities, file);
    return estimate(capabilities, await writeScript(capabilities, project, recipe), recipe.readings);
}
/** The open `todo` moves of a section text. */
export function todos(text) {
    return text.paragraphs.flatMap((p) => p.moves).filter((m) => !m.done);
}
/** `file:line` of a place. */
export function placeText(place) {
    return `${place.file}:${String(place.line)}`;
}
