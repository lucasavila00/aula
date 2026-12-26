import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

const SITE = "../../packages/aula-method/reference/site.md";
const PLAYER = "../../packages/aula-player/README.md";
const CH = "../../packages/aula-method/reference/chapters.md";
const NARR = "../../packages/aula-method/reference/narration.md";

export default AulaChapter({
  id: "the-page-plays-the-scenes",
  heading: say`The page plays the scenes`,
  metaphor: "the site: a folder that takes the scenes in, and the laptop that plays them.",
  camera: "breathe",
  timeline: () => [
    paragraph`the site has the scenes and a player, and no code of the video.`({ sources: [SITE, PLAYER] }),
    say`aula puts the scene of each chapter into one folder.`,
    show`an open grey folder fades in at the centre; three violet scenes come in from the left, one after the other, and go into it``90%`,
    say`The folder is a website, and it has a player for the scenes.`,
    show`the folder goes to the left, and a laptop with a dark screen comes out of it to the right``60%`,
    say`The code of the video stays out of it.`,
    show`the chapter file comes in at the left edge below the folder, stops in front of it, and goes back out``80%`,

    paragraph`the page draws each scene in time with the voice.`({ sources: [SITE, PLAYER] }),
    say`The page speaks the words, or it plays a voice that aula saved.`,
    show`the folder fades out and the laptop goes to the centre; a green speaker comes out of it to the left, and green bars come out of the speaker``60%`,
    say`It draws each scene in time with that voice.`,
    show`a violet scene goes into the laptop, and the finished panel lights up on the screen; a white line runs over the bars, and the Moon goes around the Earth with it``100%`,

    paragraph`the recap: file, voice, engine and page.`({ sources: [CH, NARR, SITE] }),
    say`One file has the words and the code.`,
    show`the laptop, the speaker and the bars shrink and go to the right; the chapter file comes in at the left, and its rows and its tiles come forward``70%`,
    say`The voice gives each word its time, and the pictures follow.`,
    show`the bars with their white ticks grow in the centre, under an amber bar; the white line runs over them``90%`,
    say`The engine saves the scenes, and the page plays them.`,
    show`the bars fade out; the engine comes in at the centre, a scene comes out of it and goes into the laptop, and the Moon goes around the Earth on the screen``100%`,
  ],
});
