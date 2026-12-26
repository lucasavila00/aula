import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

const CHAPTER = "../../crates/aula-stage/src/chapter.rs";
const CLOCK = "../../crates/aula-stage/src/clock.rs";
const ADR = "../../docs/adr/13-one-clock-and-one-timeline.md";
const VOICE = "../../crates/aula-voice-tts/src/engine.rs";

export default AulaChapter({
  id: "time-in-whole-pictures",
  heading: say`Time in whole pictures`,
  metaphor: "a row of small pictures under the bars of the voice: the time of the video.",
  camera: "drift",
  timeline: () => [
    paragraph`a video is a row of still pictures, the frames.`({ sources: [CHAPTER, CLOCK] }),
    say`A video is a row of still pictures.`,
    show`the panel fades in at the left, and more panels come out of it to the right, one after the other; the Moon goes on in each one``90%`,
    say`Each of these pictures is called a frame.`,
    show`a white frame goes around the first panel, and goes along the row to the last one``70%`,
    say`aula makes sixty of them for each second.`,
    show`the row becomes smaller, and many more small frames come in at the right until the row goes over the edge of the picture``80%`,

    paragraph`a word can start between two frames, and the engine takes the nearest frame.`({
      sources: [CLOCK, ADR, VOICE],
    }),
    say`The voice has much smaller steps, twenty-four thousand in a second.`,
    show`the row comes near, so that ten frames fill the width; the green bars of the voice come up above it, and thin white ticks, very near to each other, run along the bars``90%`,
    say`So a word often starts between two frames.`,
    show`the thin ticks fade out, and one long white mark comes down from the bars; it stops between two frames``60%`,
    say`The engine gives this word to the nearest frame.`,
    show`the white mark goes to the start of the nearest frame, and that frame becomes bright``50%`,

    paragraph`a movement gets whole frames, and two movements share the frames of their part of the sentence.`({
      sources: [CHAPTER],
    }),
    say`A movement also gets a whole number of frames.`,
    show`an amber bar grows above the frames, from the white mark to the end of the sixth frame, and stops exactly at the edge of that frame``80%`,
    say`Two movements in a row share these frames, and the longer one gets more.`,
    show`the amber bar opens at the edge of the fourth frame into two bars, four frames and two frames long; the Moon in the first four frames goes on, and the Sun in the last two becomes larger``80%`,
  ],
});
