import { AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

export default AulaChapter({
  id: "one-check-for-each-asset",
  heading: say`One check for each finished asset`,
  metaphor:
    "a gate standing just after each tray of the chain; a red finding mark stops at the gate while amber plugs wait behind it.",
  camera: "push-in",
  rows: () => [
    paragraph`each finished asset has one check, and the check runs before the next asset is built on it.`({
      sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video/SKILL.md"],
    }),
    say`Each finished asset has one check. The check runs before anyone builds the next asset on it.`,
    show`small gates rise between the trays, one gate after each tray``40%`,
    say`A defect found late deletes each asset built on the faulty one.`,
    show`the trays after a red mark empty one by one``60%`,

    paragraph`the sources check reads a URL or a path and word-for-word extracts in each file.`({
      sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video-research/SKILL.md"],
    }),
    say`The sources check reads each file for a URL or a path.`,
    show`the first gate lamp turns green while its source pages slide under it``40%`,
    say`It reads the extracts as well, word for word, with nothing added.`,
    show`the pages pass under the lamp one by one, their lines unchanged``40%`,

    paragraph`the script check is a clean aula check plus one text review against the sources and the rules.`({
      sources: ["packages/aula-method/METHOD.md", "packages/aula-method/REVIEW.md", "packages/aula-method/RULES.md"],
    }),
    say`The script and storyboard share one check. aula check must run clean, with no script warning.`,
    show`the text trays pass through their gate, and its lamp turns green``40%`,
    say`One text review reads the finished words against the sources and the rules.`,
    show`word lines on the text tiles align against the source pages beside them``40%`,

    paragraph`the text check runs before the animation because a finding on animated words deletes their functions.`({
      sources: ["packages/aula-method/METHOD.md"],
    }),
    say`This check comes before any animation. A finding on animated words deletes the functions built on them.`,
    show`amber plugs wait behind the gate while the text tiles pass through it``40%`,
    say`The words settle first, and then the pictures follow them.`,
    show`a red mark hits one tile, its plug crumbles, and a fresh teal tile takes the slot``60%`,

    paragraph`the animation check is a clean TypeScript check and timeline, then one picture review of each chapter.`({
      sources: ["packages/aula-method/METHOD.md", "packages/aula-method/REVIEW.md"],
    }),
    say`The animation check starts with a TypeScript check on the chapter code.`,
    show`a code panel slides under the last gate and its lamp turns green``40%`,
    say`The timeline must show no open move and no finding.`,
    show`a row of empty sockets fills with plugs, one after another``40%`,
    say`One picture review reads each finished chapter picture against its notes.`,
    show`three framed stills grow side by side under the final gate``40%`,

    paragraph`the look check is a clean aula check, a preview after colour or font changes, and listening in the browser.`(
      { sources: ["packages/aula-method/METHOD.md"] },
    ),
    say`The look has its own check too. aula check must pass there as well.`,
    show`the wide look frame passes its own gate, separate from the chain gates``40%`,
    say`A colour or font change previews each chapter, and the person listens for the voice and the music in the browser.`,
    show`a blue browser window opens beside the frame and a green block fills in its play bar``40%`,
  ],
});
