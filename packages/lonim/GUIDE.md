# Writing a visual script

This guide has the rules for scripts, pictures and reviews. The other pages have the format and the API:

- [Scenes](../../docs/scenes.md): the scene format and the timing rules.
- [API](../../docs/api.md): the `m` namespace and the differences from Manim CE.
- [Kits](../../docs/kits.md): components, options, themes and domain checks.
- [Errors](../../docs/errors.md): every diagnostic code, with a cause and a fix.

The narrator already says every word. The video has one job: it makes the *mechanism* visible. It shows what connects to what, what moves, what grows or drains, what blocks what, and what is bigger than what. A viewer with the sound off must be able to say what happens in each chapter. A video that puts the key phrases of the narration on screen is a slideshow. It fails, even if its animation is good.

## Script and pictures are written together

Each chapter of a video is one scene: the script, the storyboard and the animations (see [Scenes](../../docs/scenes.md)). These rules apply to its `say` text. Write the script together with its storyboard, for a listener who *watches at the same time*. Do not read the source article aloud and add pictures after: article text is dense, ordered for reading, and never refers to a picture. The article of the video sets the topic and scope. Build the script from the workspace's source documents, and use their concrete examples.

The sources are the truth for **content**. Flag ambiguities in them; do not guess. The script is free in **wording, order and emphasis**.

- **Faithful:** every claim, number, date, name and attribution comes from the sources. Add nothing. Keep a speaker's claims separate from external verification in the script ("the host argued…", "authorities announced…"). Each sentence that comes from external verification (a fact check, the IMF, the Fed) names its source in the narration. Then the listener does not hear it as the speaker's claim. Keep the distinctions of the article: who said what, what was established and what was not. If the picture cannot carry a detail, remove the detail; do not invent support for it. If the speaker lists items without an order, do not add a causal or escalation order to them.
- **Spoken:** use short sentences, one idea per paragraph and plain words. Define a term when the picture first shows it.
- **Paired with the picture:** each paragraph is one narration cue and one visual idea. Put the sentences in the order that the picture changes. Refer to what is on screen when it helps ("watch the cash slice", "the right-hand column", "this gap"); do not describe the abstraction again. Let the picture carry what it shows well. The voice adds the reason.
- **Paced for the picture:** make a paragraph long enough for its moves (about one move per 2 s of speech), and no longer. A new paragraph adds a short pause. A heading adds a chapter pause.
- **Sourced:** each paragraph names its sources. The example kit takes them in `kit.paragraph(s, { sources })`, and its check requires them (see [Paragraphs](../../docs/scenes.md#paragraphs)). Reviewers verify each claim against them. Remove a sentence that has no source.
- **Do not attach general mechanisms to named institutions.** If the sources explain a mechanism in general (fire sales, the loss loop), draw it on an unnamed bank. Put a name on the picture only for what the sources say happened to that institution. A summary can compress who did what. Before you draw such a sentence as a mechanism for everyone, read the fuller source and draw only the actors that it names. Also, do not draw outcomes that the sources do not state. For example, do not show shareholders wiped out when the sources say only that they were excluded from protection.
- **Open questions stay open.** The speaker can only ask, doubt, forecast or propose something, or a measure can be only scheduled. Then the picture must not settle it. Draw the uncertain part dashed or partial (an "expected" block, an uncertain end), and tag it with whose view it is. Do the same for magnitudes that nobody gave (no "nearly flat" nets, no "exactly matches").
- **Dashes mean uncertainty only.** Use a dashed outline only for what is claimed, forecast, proposed, scheduled or unknown. Always tag it with whose view it is. Draw measured gaps and real limits solid.
- **Recaps keep attribution.** A recap sentence that repeats the speaker's opinion still says that it is his opinion ("the host argued…"). A recap never changes a claim into a plain fact. Its wording never goes beyond the strongest sourced sentence that it restates.
- **Recaps keep open questions open.** A recap shows an open question again in its open state. It never settles it.
- **Size comparisons need a source.** "Biggest", "most", "largest share" and similar words need a source that makes the comparison. If there is no source, remove the comparison.
- **Spatial words match the layout.** If the script says "down the chain", "the step above" or "on the left", lay out the picture that way. Change the layout, not the words.
- **Abbreviate long names.** Give a name of three or more words a short label (BoE, SVB). Long names break the label rules.
- **Length:** aim for 4–6 minutes of narration. This is a target, not a rule.
- **Structure:** each chapter starts with its heading (the `heading` of `defineScene`; each heading becomes one scene), then paragraphs. The title is the title of the video. Do not use lists, tables or quotes. If Kokoro can read a number incorrectly, write it as it must be spoken.

Do not narrate while writing the script and storyboard: `lonim check` and `lonim timeline` estimate the timings from the text (see [Timing on spoken words](../../docs/scenes.md#timing-on-spoken-words)). Narrate only when the scene is built.

## Video structure

All videos have the same light frame, so viewers know how to watch them:

1. **Title**, then an **opening hook**. The first move shows the central object of the video (the bank's balance sheet, the cost chain) and the question that the video answers. Show the object; do not list an agenda.
2. **Chapters**: one `##` chapter per idea. Headings move into the corner and become the chapter label.
3. **Recap, always last**: one or two final paragraphs that only repeat earlier ones (`sources: ["recap"]` in the example kit, whose check requires the script to end with a recap). The recap:
   - brings back the two or three core objects of the video, not new pictures;
   - shows them side by side at readable size. Use the kit's `kit.recap(...)` for the layout: it scales each object to fill an equal panel (never miniatures). `columns: [2, 1]` stacks wide pictures, so that they fill the height;
   - plays the key motion of each object again, one time, while its sentence is spoken;
   - adds no new facts and no new labels.

## The test for every paragraph

Ask: *"With the sound off, what does a viewer understand from this picture?"* If the answer is "they read the words 'loss still there'", the paragraph fails. If the answer is "they see cash pour into the bank, payments flow out, and a hole in the assets stay exactly the same size", the paragraph passes.

## Required

1. **One metaphor per idea, for the full idea.** Choose a concrete picture: a reservoir, a balance-sheet stack, a pipe, a timeline with blocks or a fence. Keep it while the narration develops the idea, so each sentence changes something that the viewer already understands. Use a new picture only when the narration moves to a new idea.
2. **Quantities move.** Levels rise and fall, blocks grow and shrink, dots flow. Show comparison by size, position or count, never by a sentence.
3. **Cause → effect happens on screen, in order.** If A causes B, animate A, then B as it reacts to A. Feedback loops loop: the thing that drains comes back and drains more.
4. **Each element appears on the `say` row that names it.** It stays long enough to be read: the engine flags all objects shown for less than 1.5 s.
5. **Text names things in the picture.** Labels have a maximum of three words. Use nouns ("deposits", "Bank B", "insured"), numbers, axis names, dates and attributions ("Smith's view"). Labels never state a conclusion.
6. **Show a contrast as two pictures side by side that behave differently**, not as "A ≠ B".
7. **Pictures obey their own accounting on every object, not only on balance sheets.** A payment that includes repayment decreases the debt by exactly that part. Draw interest as a separate part of the payment. Piles that show amounts keep their proportions. Countable groups (figures, bars, slices) match the stated proportions. On a balance sheet, each cash outflow removes an equal liability (withdrawals decrease deposits) or an equal amount of equity (losses). Each inflow adds one. A fire sale or a pawn gives less cash than the value of the asset, and equity absorbs the difference. If cash drains and nothing else moves, the picture claims that equity decreased. If the narration says that equity does not change, the geometry must show no change.
8. **Cause before effect, and no state from nowhere.** Put the picture in the order of the story: causes occur first, then the result. Make resets explicit: the sheet visibly rewinds. Zero equity is a cap of zero height. A hole appears only below the liabilities line.
9. **One symbol, one meaning; one word, one object.** A recurring device (a thread, a cap line, a dashed outline) has the same meaning each time. Define it one time in the storyboard header, and draw all other things differently. Do not use a word of the narration for two objects: if "cash" is the tank, it is not also the running balance. The numbers in the picture agree with the spoken numbers. Each colour also keeps one meaning in the full video: violet is only for institutions and rules (not companies).
10. **New objects grow out of existing ones.** When a chapter needs a new view (a time axis, a claims ladder), derive it visibly from the recurring object. For example, lift the loan block out of the balance sheet onto the time axis, or split the right-hand column into the claims ladder. Actors (regulators, management, courts) are figures or boxes that *do* something to the picture: push, cut, route, pay. They are not stamps.
11. **Mark illustrative numbers** (`kit.note("schematic units")`). Never show invented figures as data. Never add facts that the narration does not state. Each size, step or ruler that a move draws must agree with one of these: the narration speaks it, it is marked schematic, or it is drawn dashed and tagged with whose view it is. A schematic quantity never has the same value as a guessed number that nobody verified.

## Banned

- Narration phrases or paraphrases on screen ("payments made", "rights unchanged", "one-off decision ≠ unlimited insurance"). The engine flags labels over three words and labels that repeat three consecutive narration words.
- Pills, cards or boxes that contain only a key point, question or claim ("Does the contract allow a write-down?", "cash for today? not shown"). A box must show a *thing* that takes part in the mechanism: a bank, a depositor, an instrument.
- Lists of reasons as stacked labels with arrows into a title ("concentrated deposits / interest-rate risk / liquidity risk → SVB failure"). Show each cause as it acts on the bank.
- Decorative motion: circumscribes, indications and flashes that do not show a change of state.
- Quote boxes, crossed-out claims, question marks as content.
- Symbolic props that have meaning only with the narration: knobs, gauges, stamps, levers, glowing highlights, traced wires. A regulator acts when it pushes, cuts or routes the objects in the picture.
- Leftovers. When an object has done its job, fade it out completely. Half-faded ghosts, stray bars and old labels from earlier moves confuse the next picture.
- Recaps or overviews that make earlier pictures too small to read. A recap uses the existing objects at readable size.
- Too much density to read: more than approximately one move per 2 seconds, or more than approximately 8 labels on screen at 480p.

## Examples from the Bank Funding and Solvency pilot

| Narration | Bad (what the first pilot did) | Good |
|---|---|---|
| "New financing can sustain payments without repairing losses" | Three pills: "new financing" → "payments made", "loss still there" | A bank reservoir with a cash level and a visible hole in its asset side. A financing pipe refills cash while payment streams drain it. The hole stays exactly the same size all the time. |
| "A new deposit adds cash and an equal repayment obligation, leaving equity unchanged" | (kept) Balance-sheet columns: cash block and deposits block both grow by 15; equity block does not move | Same: use this as the model. The mechanism is in the geometry. |
| "Illiquidity: cash is insufficient to meet payments when due, even if assets exceed liabilities" | Bars "cash now" / "due now" plus the sentence "assets 100 > owed 90, solvent on paper" | The balance sheet is solvent (the assets stack is taller than the liabilities), but its cash slice is thin. A queue of payments due arrives. The cash slice runs out while the loan blocks stay locked. |
| "Withdrawals can force sales that realize losses, weaken capital and reinforce repayment fears" | A ring of five red labels connected by arrows | The bank's balance sheet: depositors leave → cash drains → the bank sells loans at a discount (the sale price is visibly smaller than the block) → the equity cushion absorbs the gap → more depositors leave, faster. The loop *is* the animation. |
| "Reported capital ratios establish neither immediate cash availability nor continued private funding" | "14%" with the words "cash for today? not shown" | A healthy equity cushion beside the cash slice of the same bank, which withdrawals empty. The cushion stays thick while the cash goes to zero. |
| "Coverage depends on … other deposits already held in the same category at each destination" | (mostly kept) Balance split into capped slots; one slot already partly filled overflows in red | Same, without the explanatory sentences. The overflow is the point. |
| "Contractual provisions do not settle whether their application was lawful" | Two question boxes with "≠" | The written-down AT1 claim stays erased. A separate court track runs beside it. Appeals enter the court, and their outcome stays open (an empty, undecided slot). The write-down itself does not change. |

## Priorities

Teaching value is first: a very good, faithful script, and pictures that make each mechanism clear. Visual polish defects (a late motion, a bad transition, a small overlap) are also defects. Fix them when the fix is cheap, and do not accept them as part of the design. They are second priority: they never have priority over accuracy or understanding, and they do not block a video. Reviewers block a video for wrong or unsourced claims, a missing or misleading mechanism, or key content that is not readable. They report polish defects as lower-priority findings.

## Reviewer rubric

Script and storyboard review (before code), on `lonim script` and `lonim storyboard`:

1. Compare the script to its sources. Is each claim supported, with nothing added? Are distinctions and attributions kept? Is the script written for listening?
2. Then, for each paragraph, answer these questions:
   1. Is the mechanism correct and faithful to the narration?
   2. Does the picture show it without text?
   3. Does it use the chapter metaphor again?
   4. Is something a slide pattern?
   5. Can you build it with the kit at 480p, and is it readable?
3. Give a verdict: PASS, or a list of concrete changes. Each finding cites its `file:line`.

Render review (after code), on the contact sheets:

1. Do not read the narration first. Describe what each chapter shows.
2. Compare with the storyboard notes (`moves.md` in the review pack lists each still with its line and note) and the guide. Does each move agree with its note? Is something cluttered, unreadable, off-metaphor or a slide?
3. Give a verdict: PASS, or a list of concrete changes. Each finding cites its `file:line` and says if it is blocking or polish.
