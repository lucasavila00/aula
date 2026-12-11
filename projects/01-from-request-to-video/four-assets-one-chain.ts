import { AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

export default AulaChapter({
  id: "four-assets-one-chain",
  heading: say`Four assets, one chain`,
  metaphor:
    "a chain of four open trays running left to right — source pages, teal text tiles, amber note tiles and amber plugs — linked tray to tray, with a wide frame around the whole chain standing apart from it.",
  camera: "drift",
  rows: () => [
    paragraph`a video is a chain of four assets, and each asset is made from the one before it.`({
      sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video/SKILL.md"],
    }),
    say`A video is a chain of four assets. Each asset comes from the asset before it.`,
    show`four open trays link left to right, holding source pages, teal text tiles, amber note tiles and amber plugs``40%`,
    say`Sources feed the script, the script feeds the storyboard, and the storyboard feeds the animation.`,
    show`arrows grow from each tray to the next, and a pulse runs along the chain``60%`,

    paragraph`the sources are word-for-word extracts in a notes folder for the video, and the script states only what they say.`(
      {
        sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video-research/SKILL.md"],
      },
    ),
    say`The first asset holds the sources. Extracts sit in a notes folder for the video, word for word.`,
    show`a stack of grey source pages drops into the first tray``25%`,
    say`The script states only what those extracts say.`,
    show`a teal tile copies itself from the source pages into the next tray``25%`,

    paragraph`the script is the chapters, each paragraph with its mechanism and its sources, and each say row with the next spoken words.`(
      {
        sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video/SKILL.md"],
      },
    ),
    say`The script holds every chapter and every spoken word. Each paragraph names its mechanism and its sources.`,
    show`teal say tiles with word lines stack up inside the second tray, under a thin grey paragraph bar``40%`,
    say`Each say row holds the next words of the narration.`,
    show`a small mechanism tag and a sources tag clip onto the paragraph bar``25%`,

    paragraph`the storyboard is the visual idea in the header, each chapter metaphor and camera, and each show note with its timing.`(
      {
        sources: ["packages/aula-method/METHOD.md", "packages/aula-method/RULES.md"],
      },
    ),
    say`The storyboard holds the visual idea for the video. The header defines the recurring objects, symbols and colours.`,
    show`amber note tiles with empty sockets stack inside the third tray``40%`,
    say`Each chapter adds a metaphor and a camera.`,
    show`a picture frame fills one note tile, and a thin ring settles around the tray``40%`,
    say`Each show row keeps a note and a timing.`,
    show`a timing wedge grows in one note tile to a quarter of a small pie beside it``25%`,

    paragraph`the animation is the function of each show row, and the kit functions behind recurring objects.`({
      sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video/SKILL.md"],
    }),
    say`The animation holds the code that draws each move. Each show row carries a function.`,
    show`amber plugs slide into the empty sockets of the note tiles in the fourth tray``40%`,
    say`A kit function draws each recurring object, so the object looks the same in every chapter.`,
    show`the same grey document grows in two trays at once, identical in both``40%`,

    paragraph`the look sits outside the chain in the video module, and changing it rewrites no script and no note.`({
      sources: ["packages/aula-method/METHOD.md"],
    }),
    say`One asset stands outside the chain. The look lives in the video module, in the theme, the voice, the music and the title.`,
    show`a wide grey frame draws around all four trays, with no arrow touching the chain``40%`,
    say`A change there rewrites no script and no note, and each picture draws again.`,
    show`the frame lifts clear of the chain and settles below it, still unlinked``40%`,
  ],
});
