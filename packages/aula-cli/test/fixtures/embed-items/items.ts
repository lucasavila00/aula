import { AulaChapter, embed, paragraph, say } from "@beff/aula";
import demoMp4 from "./clips/demo.mp4";
import demoWebm from "./clips/demo.webm";
import toneJpg from "./samples/tone.jpg";
import toneMp3 from "./samples/tone.mp3";
import tonePng from "./samples/tone.png";
import toneWav from "./samples/tone.wav";

export default AulaChapter({
  id: "embed-items",
  heading: say`Embed items`,
  metaphor: "clips between says",
  camera: "off",
  timeline: () => [
    paragraph({}, {}),
    say`An MP4 video.`,
    embed`a test pattern with a tone, in MP4`(demoMp4),
    say`A WebM video.`,
    embed`a test pattern with a tone, in WebM`(demoWebm),
    say`A WAV sound.`,
    embed`a green picture while a tone plays`(toneWav, { image: tonePng }),
    say`An MP3 sound.`,
    embed`a green picture while a tone plays`(toneMp3, { image: toneJpg }),
    say`A sound alone.`,
    embed`a tone plays alone`(toneWav),
    say`The end.`,
  ],
});
