# Review

The aula method has two reviews, and each one is the check of a step (refer to [The steps](METHOD.md#the-steps)). The text review is the check of the script and the storyboard, on the finished text, before any animation code. The picture review is the check of the animation of one chapter, on the preview stills. [RULES.md](RULES.md) has the rules that the reviews apply.

## The reviewer

- The reviewer reads in a context that did not do the work. An agent that did the work reads what it meant, not what is there (refer to [When a new agent pays off](METHOD.md#when-a-new-agent-pays-off)).
- The reviewer edits nothing. It reads, and it gives a verdict.
- The reviewer does not open the chapter modules: the text and the pictures must work as the commands print them.
- The reviewer reads only these: this file, RULES.md, the project guide and the extra rubric items of the project, the sources, `asset-examples.ts` and its picture, the count line of `aula timeline`, and the command output or the preview folder. When the check runs again after a fix, it also reads the earlier findings and the preview folder of the last review. Its brief does not tell it what to find.
- The rules that RULES.md tags [check] and [core] are the work of aula: `aula timeline` prints each of their findings under its item. These rules passed when the count line has no warnings. The reviewer does not check them again.

## Blocking and polish

A **blocking** finding stops the video until it is fixed:

- a claim that is wrong, that has no source, or that lost its attribution;
- a mechanism that is absent or misleading;
- key content that a viewer cannot read;
- an item that the project skill adds as blocking.

A **polish** finding does not block: a bad transition, a small overlap, a leftover, a label that almost does not fit. The picture reviewer lists each polish defect that is cheap to fix. No other check looks for polish findings. They are fixed with the blocking findings, unless the effort level is `quick` (refer to [Effort](METHOD.md#effort)). The warnings of `aula timeline` and `aula preview` are not polish findings: the agent that makes the script or the animation fixes them (refer to [The warnings](METHOD.md#the-warnings)).

A picture finding that adds an object, or changes what a move shows, is never polish, also when it is small. Mark it blocking. A finding about a way of Storyboards 9 is polish, unless the viewer then misses the mechanism.

When you do not know if a finding is blocking, ask: "Does the viewer learn something false, or not learn the mechanism?" If yes, it is blocking.

## Each finding

Each finding has:

1. the address `<chapter file>:<line>`, as the commands print it;
2. the rule, by its section and number in RULES.md (for example, "Pictures 4"), or the rubric item;
3. **blocking** or **polish** (the picture review), or only the change (the text review, where each finding blocks);
4. the change, in one sentence: what to write or draw in its place.

A finding that is a matter of taste, with no rule, is not a finding.

## The text review

The check of the script and the storyboard. Read the output of `aula timeline` and the sources. When the check runs again after a fix, or after a small change (refer to [Rewrites](METHOD.md#rewrites)), the brief names the paragraphs that changed. Review only the changed paragraphs, and say for each earlier finding if it is fixed. A new finding on a paragraph that did not change does not block: report it as a note.

1. **Script against the sources.** For each paragraph, read its sources. Is each claim, number, date and name in a source, with nothing added? Is the attribution kept (Scripts 3)? Do open questions stay open (Scripts 4)?
2. **Read each paragraph aloud,** at the pace of the narrator, one time. The listener hears it one time too (Scripts 5, 8 and 14). Mark:
   1. a passive sentence ("The file is read by the renderer");
   2. a sentence that starts with a frame, not with the main word ("It is important to note that", "In this case");
   3. a sentence with two ideas that are not related (a join of two clauses about one subject, or of a cause and its effect, is one idea);
   4. a paragraph with two mechanisms, or with two new terms, or with a new term that its first sentence does not name;
   5. a sentence whose last content word is not its new word, when a natural order can put it last (Scripts 14.1);
   6. a long phrase or clause before the main verb (Scripts 14.2);
   7. a contrast, a question or a fragment that needs acted stress (Scripts 14.3);
   8. three or more short sentences of the same shape in a row (Scripts 14.4);
   9. a comma that cuts one idea (Scripts 14.5);
   10. a sentence that no speaker would say: a twisted order, or a colon that holds back a name (Scripts 14.1);
   11. a fact, number, attribution or hedge that a rewrite lost, changed or added (Scripts 14). For a rewrite, compare each changed line with its earlier text (`git diff`), one line at a time.

   Give the rewrite with each finding: the new sentence, or where to split the paragraph. For example: "`text-first.ts:42`: Scripts 5, passive: write 'The renderer reads the file.'"
3. **Each paragraph:**
   1. Is the mechanism correct and faithful to the narration?
   2. Does the picture of the notes show the mechanism with no text (Storyboards 4)?
   3. Does it use the metaphor of the chapter?
   4. Does each note say what changes, where each new object comes from, and that an object of both pictures stays (Storyboards 2 and 6)? Does it name an object that comes back in the video and that `asset-examples.ts` does not have ([Objects](METHOD.md#objects))?
   5. Is a note a slide (Storyboards 3, Pictures 10)?
   6. Can the kit or `m` build it, and can a viewer read it at 480p?
   7. Does the `ambientMotion` of the chapter fit its metaphor (Storyboards 8)? `aula timeline` gives it in the `Ambient motion:` line of the chapter. `"breathe"` on a wide picture, or on one that reads from left to right, is a finding: it needs `"drift"`. Do not choose `"off"` because the content is near the edges: move the content into the safe area (Pictures 11).
   8. Is the light or the active colour (Storyboards 9) on a part that moves, changes or is new, or is a way the only move of its paragraph? Then it goes away. Does a note say that nothing changes, while the `say` is about some parts of the picture? Then the note needs a way.
4. **From chapter to chapter.** Read `aula timeline --words`, without the lines of the cards: the narrator does not read a heading. Read the last sentence of each chapter together with the first sentence of the next one. Does the first sentence name its subject, and does it continue from the chapter before (Scripts 9)? A sentence that needs the heading is a finding.
5. **The video:** Does the video in `aula.json` set `music` to a seed of its own, or to `false` only when the request asks for no music (Scripts 13)? The brief gives the `music` line of the video. Is the frame correct (Scripts 9): read the title, the hook, the first paragraph of chapter 1 and the recap together. These block the video: a fact of the hook that no chapter has, a hook that the video does not answer, a cause or a question in the hook. Does the recap only repeat (Scripts 10)? Does each symbol, word and colour keep one meaning (Storyboards 5)? Do two meanings differ only in colour (Storyboards 5)?
6. **Verdict:** `PASS`, or the list of findings.

## The picture review

The check of the animation of one chapter. Review the chapter as soon as its animation is finished. Read the folder of `aula preview <folder> <chapter>`. Each chapter folder has the stills (`stills/`, named by the line of each move), the frames every 0.5 seconds (`motion/t*.png`), and the contact sheets (`stills/sheet-*.png`, `motion/sheet-*.png`). Open each contact sheet with your image tool (in Claude Code: `Read` on the PNG). Open a single still or motion frame at full size when a sheet is too small to read. The file names are in [preview](reference/cli.md#preview).

1. **The recurring objects.** Draw the picture of [`asset-examples.ts`](METHOD.md#objects), and look at it first. A chapter that draws one of these objects in another way is a polish finding (Storyboards 5).
2. **The sheets, before the words.** Open each contact sheet of each chapter before you run `aula timeline <chapter>` and read the words of each move. Write, for each chapter, what it shows in three sentences or fewer: the sound-off test (Storyboards 4). These sentences are part of the result. On the motion sheets, does an object fade out when the next picture has it again (Storyboards 6), or take more than 1 second to leave (Pictures 9)?
3. **Compare.** Run `aula timeline <chapter>` (the line, second, words and note of each move, and the findings under it) and read RULES.md. For each move: Does the picture agree with its note? Is something crowded, unreadable, a slide, a leftover, or not the metaphor? Does the picture obey its own arithmetic (Pictures 5)? Is each label inside or next to the object that it names (Pictures 4)? Is the content inside the blue dashed line of the safe area (Pictures 11)? Is each text, and the object that the note of the move is about, above the amber dashed line of the caption band (Pictures 12)? On the motion sheets, does the ambient motion fit the picture (Storyboards 8)? A wrong one is polish: give the change of the `ambientMotion`. Does each recurring object, symbol and colour keep the look and the meaning that `asset-examples.ts` gives it (Storyboards 5)? This file makes the chapters agree, so no review of the whole video follows.
4. **Where to look (Storyboards 9).** For each move, on the motion sheets: does your eye go to the part that the words are about, and can you see it? When not, the other parts leave, or the note gets a way. For each way:
   - Does the viewer find the part with no help? Then remove the way.
   - Can the viewer read the part, and each text that the `say` needs?
   - Does the focus blur a thing that the `say` names, or that the viewer compares? Then use the light.
   - Does the zoomed display cover the part that it shows, or a text?
   - Does the active colour go in the order of the cause?
   - Does the way go back at the start of the next move, or stay to the end of the chapter? When not, it is a leftover (Pictures 9).
5. **Verdict:** `PASS` (no blocking finding) or `FAIL`, with the sound-off sentences and the findings, each blocking or polish.

When the check runs again after a fix, open all still sheets, and the motion sheets that changed since the last review ([What costs context](METHOD.md#what-costs-context)). Write the sound-off sentences again, and say for each earlier finding if it is fixed.

