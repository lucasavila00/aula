import { AulaVideo, say } from "@beff/aula";
import { theme } from "example-kit";

export default AulaVideo({
  id: "from-request-to-video",
  music: { seed: "from-request-to-video" },
  title: say`From Request to Video`,
  theme,
  storyboard: `How a request in plain words becomes a narrated video: the person, the agent, the five steps with their checks, the voice as the clock, and the watch. The viewer hears about aula for the first time. Every claim about aula comes from a file of this repository.

One small video goes through all steps: a person asks for a video about the Moon. Its facts come from one page of NASA (notes/from-request-to-video/nasa-moon-phases.md): the Moon orbits the Earth, and the Sun always lights one half of it.

The chapters, each with its idea and its central object:
1. A request becomes a video: a person asks, an agent works through five steps, and the person watches. The five steps in a row.
2. Sources come first: a video says only what its sources say. The page.
3. Objects before words: the plan lists what comes back in the video, and the agent draws it and compares it with the page. The Moon.
4. Words and pictures together: each sentence has its note, drawn here as a sketch, and a second agent reads both. The storyboard.
5. Code draws each note: code turns a sketch into a picture that moves, and the picture is checked. The panel.
6. The voice is the clock: a picture starts to move with its words. The voice.
7. Watch, then ask: the person asks for a change, and only a part is made again. The laptop. The last paragraph is the recap.

The objects (heights in units, largest to smallest; example-kit/request-video draws them, and its asset-examples.ts shows them):
- The person: a smiling person. 2.6 to 0.8.
- The agent: a robot with one antenna. The reviewer is a second one. 2.6 to 0.8.
- The magnifier: the check, and only that. It passes over the thing that an agent checks. 1.5 to 0.55.
- The mark: a white disc with a tick when a check passed, a red disc with a cross at a finding. 0.7 to 0.4.
- The bubble: what a person or an agent asks. The thing that it asks about is in it. 2 to 0.8.
- The page: a source, with a picture of the half-lit Moon and lines of text. 4.6 to 0.8.
- The plan: a clipboard with a sketch of the Sun, the Earth and the Moon. 4.4 to 0.9.
- The Sun, the Earth, the Moon: each as a white sketch (not made yet) and in its colours (finished). The Sun is at the left of the Moon, so the left half of the Moon is lit. A Moon with its right half lit is the mistake that a check finds. The Sun is also orange, the change that the person asks for in chapter 7. 2.4 to 0.5, smaller only inside a panel.
- The panel: one picture of the Moon video, in a 16:9 frame: a sketch (what the note describes), or finished. Widths 7 to 1.4.
- The storyboard: a sketch panel with its words under it. Widths 4.6 to 1.4.
- The words: teal dashes, or one real sentence in teal: The Moon goes around the Earth.
- The time: a thin white line that runs over the voice from left to right.
- The code: an amber tile with the sign </>. 1.4 to 0.5.
- The voice: a green speaker with a row of green bars (sound), or, for each sentence, a flat green line with two ends (the time that aula predicts, with no sound). Widths 9 to 1.6.
- The laptop: the video as the person watches it. Widths of its screen 6 to 1.6.
- The five steps: the page, the plan, the three finished things, the storyboard and the finished panel, joined by grey arrows. Their names are on the screen: Sources, Plan, Objects, Script, Animation.

Colours: white is an actor, a mark or a sketch; teal is the words of the script; amber is code; green is sound; red, always with a cross, is a finding; grey is structure. The Sun, the Earth and the Moon have their own colours.

The one spoken number is exact: five steps.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [
    () => import("./a-request-becomes-a-video.ts"),
    () => import("./sources-come-first.ts"),
    () => import("./objects-before-words.ts"),
    () => import("./words-and-pictures-together.ts"),
    () => import("./code-draws-each-note.ts"),
    () => import("./the-voice-is-the-clock.ts"),
    () => import("./watch-then-ask.ts"),
  ],
});
