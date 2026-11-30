// Review stills: one at each move (named by its scene line), one every half second, and contact
// sheets (the native tool) that tile them with their names.
import path from "node:path";
import { ffmpeg } from "./media.js";
import { sectionCues, speechStart } from "./narration.js";
const PAUSE = { ",": 3, ";": 5, ":": 5, ".": 7, "?": 7, "!": 7 };
/** The audio sample of character `index` of `cue` (as the engine's clock reads it): the start
 * of the word that holds it or follows it, from the word timings, or a character estimate
 * weighted by punctuation. */
export function sampleAt(cue, index) {
    if (cue.words?.length) {
        for (const w of cue.words) {
            const length = Array.from(w.text).length;
            if ((w.char <= index && index < w.char + length) || w.char >= index)
                return w.start_frame;
        }
        return cue.end_frame;
    }
    const start = speechStart(cue);
    const weights = [0];
    let running = 0;
    for (const c of cue.text) {
        running += 1 + (PAUSE[c] ?? 0);
        weights.push(running);
    }
    const at = weights[Math.min(index, weights.length - 1)] ?? 0;
    return Math.trunc(start + (at / running) * (cue.end_frame - start));
}
// The character index where move `m` of paragraph `p` starts: after the says before it.
function moveStart(p, m) {
    if (m.say === undefined)
        return 0;
    return p.says.slice(0, m.say).reduce((sum, s) => sum + Array.from(s.text).length + 1, 0);
}
/** One still per move of every section (`texts`, section 1 first), just before the next move
 * starts (the move has stopped); the title card gets one at 60 % of its speech. */
export function stillTimes(narration, texts) {
    const rate = narration.sampleRate;
    const stills = [];
    const title = sectionCues(narration, 0)[0];
    if (title) {
        const start = speechStart(title) / rate;
        const end = title.end_frame / rate;
        stills.push({
            name: "s00",
            section: 0,
            cue: 0,
            place: null,
            note: "title card",
            seconds: start + 0.6 * (end - start),
        });
    }
    for (const [n, text] of texts.entries()) {
        const section = n + 1;
        const cues = sectionCues(narration, section);
        for (const [k, p] of text.paragraphs.entries()) {
            const cue = cues[k + 1];
            if (!cue)
                break;
            const end = cue.end_frame / rate;
            const at = p.moves.map((m) => sampleAt(cue, moveStart(p, m)) / rate);
            for (const [i, m] of p.moves.entries()) {
                const t = at[i] ?? end;
                const following = at[i + 1] ?? end;
                stills.push({
                    name: `s${String(section).padStart(2, "0")}-L${String(m.place.line).padStart(4, "0")}`,
                    section,
                    cue: k + 1,
                    place: m.place,
                    note: m.note,
                    seconds: Math.max(t + 0.2, Math.min(t + 1.5, following - 0.15)),
                });
            }
        }
    }
    return stills;
}
// Empties `folder` (creating it) of the files that `keep` does not keep.
async function clear(capabilities, folder, keep = () => false) {
    await capabilities.fs.mkdir(folder, { recursive: true });
    for (const entry of await capabilities.fs.readdir(folder, { withFileTypes: true })) {
        if (entry.isFile() && !keep(entry.name))
            await capabilities.fs.rm(path.join(folder, entry.name));
    }
}
/** The PNG files of `folder`, sorted. */
export async function pngs(capabilities, folder) {
    let names;
    try {
        names = await capabilities.fs.readdir(folder);
    }
    catch {
        return [];
    }
    return names
        .filter((n) => n.endsWith(".png"))
        .map((n) => path.join(folder, n))
        .toSorted();
}
/** Runs `task` on each item with at most `limit` at a time; `done(item, result)` runs as each
 * one finishes. Resolves when all ended; rejects with the first error. */
export async function parallel(items, limit, task, done = () => undefined) {
    let next = 0;
    const failures = [];
    const worker = async () => {
        for (let item = items[next++]; item !== undefined; item = items[next++]) {
            try {
                done(item, await task(item));
            }
            catch (e) {
                failures.push(e);
            }
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    if (failures.length)
        throw failures[0];
}
/** Saves one still per `{name, seconds}` of `video` into `folder` (emptied first), `limit` at a
 * time. Returns the still paths. */
export async function grab(capabilities, video, times, folder, limit) {
    await clear(capabilities, folder);
    await parallel(times, limit, ({ name, seconds }) => ffmpeg(capabilities, [
        "-ss",
        Math.max(seconds, 0).toFixed(3),
        "-i",
        video,
        "-frames:v",
        "1",
        path.join(folder, `${name}.png`),
    ]));
    return pngs(capabilities, folder);
}
/** Writes `sheet-NN.jpg` files that tile `frames` `cols`×`rows` with their names into `folder`
 * (old sheets removed); returns their paths. */
export async function tile(capabilities, frames, folder, cols, rows) {
    await clear(capabilities, folder, (name) => !(name.startsWith("sheet-") && name.endsWith(".jpg")));
    if (frames.length === 0)
        return [];
    return capabilities.native.sheets(frames, folder, cols, rows);
}
/** Stills every half second into `folder` (emptied first), named by section time `t<s>s.png`
 * from `offset`, with 4×4 sheets. `window` is `[start, length]` seconds of `video`. Move stills
 * miss defects mid-motion and the final state, so reviews also look at these. Returns the
 * sheet paths. */
export async function motion(capabilities, video, folder, offset, window = null) {
    await clear(capabilities, folder);
    const args = window ? ["-ss", window[0].toFixed(3), "-t", window[1].toFixed(3)] : [];
    await ffmpeg(capabilities, [...args, "-i", video, "-vf", "fps=2", path.join(folder, "%04d.png")]);
    for (const file of await pngs(capabilities, folder)) {
        const number = Number(path.basename(file, ".png")) || 1;
        const seconds = offset + (number - 1) / 2;
        await capabilities.fs.rename(file, path.join(folder, `t${seconds.toFixed(1).padStart(5, "0")}s.png`));
    }
    return tile(capabilities, await pngs(capabilities, folder), folder, 4, 4);
}
