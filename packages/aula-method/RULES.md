# Rules

These are the rules of the aula method for scripts, storyboards and pictures. [METHOD.md](METHOD.md) gives the steps that use them. [REVIEW.md](REVIEW.md) gives what blocks a review.

The narrator says every word. The picture has one job: it shows the **mechanism**. It shows what connects to what, what moves, what grows or drains, what blocks what, and what is bigger than what. A viewer with the sound off must be able to say what happens in each chapter. A video that puts the words of the narration on screen is a slideshow. It fails, also when its animation is good.

Each rule has a tag when a program finds it:

- **[check]**: the rules of `@beff/aula-method` (in the `rules` that the theme of the method gives, in the project's `theme.ts`) report it. The timing warnings are [check] too: the agent that makes the script or the animation fixes them (refer to [The warnings](METHOD.md#the-warnings)). The person, or the project skill, changes a rule of the method in the `rules` of the project theme (`m.mergeTheme(method, { rules: { ... } })`), and the agent does not change it to pass a step. [Editorial rules](reference/kits.md#editorial-rules) gives each rule and its defaults.
- **[core]**: aula reports it with no rule: an error of the engine.

`aula timeline` prints the finding of a [check] or [core] rule under its item, and `aula check` prints the same findings (refer to [The commands](METHOD.md#the-commands)). These rules passed when the count line has no warnings.
- **[project]**: the project adds its part, in its guide or in its kit.

A rule with no tag is for the agent that does the step and for the reviewer.

A project can add rules in its own guide. When a project rule replaces a rule of this file, the project guide names the rule that it replaces, for example "replaces Pictures 5". The project rule wins.

## Scripts

1. **One mechanism for each paragraph.** A paragraph is one narration cue and one visual idea. Its `mechanism` names, in one sentence, what the viewer must understand. [check: `method-no-mechanism`]
2. **Sourced.** Each claim, number, date and name comes from a source. `sources` is an array of strings: a book title, a URL, free text, or a file path from the project. `aula check` warns when a path is not a file. Remove a sentence that has no source. Do not add facts that are not in the sources, also when you know them. When the sources are not clear, flag it to the person. Do not guess. When the person gives no sources, the skill [aula-video-research](skills/aula-video-research/SKILL.md) finds them. [check: `method-missing-source`] [project: what a source is]
3. **Attributed.** When a source gives an opinion, an estimate or a forecast, the narration says whose it is, one time, in the sentence that states it ("the report estimates"). State an established fact plainly: do not name its source and do not qualify it. The attribution is spoken: do not draw it as a label. A comparison ("biggest", "most", "first") needs a source that makes the comparison. If the sources list items in no order, do not add an order of cause or size.
4. **Open questions stay open.** A doubt, a forecast, a proposal or a plan is not a fact. The script, the picture and the recap keep it open. Do not give a size that no source gives.
5. **Spoken.** Write for the ear: short, active, concrete sentences in plain words. The listener hears each sentence one time, and cannot read it again.
   - One idea in each sentence. Each sentence fits in one breath. [core: sentence-too-long]
   - Each sentence ends at the end of a `say`, and each short form is written in full: "for example", not "e.g." or "eg". Refer to [A sentence](reference/narration.md#a-sentence). [core: say-unclear]
   - Active: the subject does the action ("The pump pushes the water", not "The water is pushed").
   - The main word first: start with the thing on the screen, not with a frame ("It is important to note that", "In this case", "What happens is that").
   - No filler words ("actually", "basically", "simply", "of course"). Verbs, not nouns: "The tank fills", not "The filling of the tank happens".
   - Mix the lengths (Scripts 14). At the key point, put a short sentence after a long one.
   - Put a definition inside the first beat that uses the term. Write each number, symbol and formula as the words that the voice must say ("four square units", not "4 u²"). Use no lists, tables, quotes, Markdown or LaTeX in a `say`.

   Examples from the aula videos:

   | Before | After | Why |
   | --- | --- | --- |
   | "Only a chapter whose sound or picture changed is replaced, and the playhead keeps its place." | "The page replaces only a chapter whose sound or picture changed. The playhead keeps its place." | Passive, and two ideas in one sentence. |
   | "In a play, the longest animation fills the part." | "The longest animation of a play fills the part." | The main word first. |
   | "Drawing on the processor is the reference. The same file gives the same pixels on every run." | "The processor draws the reference. Every run of the same file gives the same pixels." | A verb, not a noun. |
6. **Written with the picture.** Write the script and the storyboard notes together, for a listener who watches at the same time. Write one visible change for each spoken idea. [check: `paragraph-no-move`, `held-picture-says`, `sparse-pictures`, `held-picture-speech`] Put the sentences in the order in which the picture changes. Refer to what is on screen ("this gap", "the left column"). Do not give a full picture to a line that only defines a word and shows no change. Do not read a source aloud and add pictures after it: text for readers is dense and never refers to a picture. The sources are the truth for content. The script is free in wording, order and emphasis.
7. **Spatial words agree with the layout.** If the script says "on the left" or "above", the picture has that layout. Change the layout, not the words.
8. **Paced.** One move for each spoken idea. Each `show` gives its timing; there is no default. Pick it for each move: `` `25%` `` for a quick change and then a hold, `` `100%` `` for a motion that fills the `say`, `` `Ns` `` for a fixed length only when a share does not fit. Do not copy `` `25%` `` onto every move. A `say` must be long enough for its move. To time a move to a word, split the `say` at that word. The method's `paragraph` starts each move 0.1 seconds before the first word of its `say` (a J-cut): you write nothing for it. Refer to [How long a move takes](reference/chapters.md#how-long-a-move-takes). [check: `narration-waits`] [check: `slow-move`]
   - **A paragraph is 2 to 4 sentences: one mechanism, then a pause.** The engine puts a pause between two sentences and a longer one after each paragraph, so the viewer can take in one mechanism before the next starts. Let the last move of a paragraph finish in the pause: the picture then stays on the screen after the narration names it. [check: `long-paragraph`] The last frame of a paragraph is its slide, so do not clear the picture in the last move of a paragraph. [core: slide-empty]
   - **One new term in each paragraph.** Name the new term in the first sentence of its paragraph. Put no second new term in the same paragraph: give it a paragraph of its own.
   - **Fewer words, not faster words.** The length target of a video is four to six minutes on the narrator's clock (a default, not a rule): the length that `aula timeline` prints for each chapter (its chapter line) and for the video (its `Length` line). One minute has about 135 spoken words, with the pauses and the intro, and about 120 in a video of less than two minutes. When a chapter is too fast or too long, cut words, not pauses. [check: `fast-chapter`]
9. **Frame.** A video has an intro at its start and a recap at its end. Each chapter between them has one idea.

   **The intro** is the title, and then the hook: one paragraph that makes the viewer want the explanation. Write it after the chapters. Then remove from chapter 1 each sentence that says the same. [check: `no-intro`]

   1. **It says a true thing that the viewer cannot explain yet.** Choose the opening from what the sources have:

      | The sources have | The hook opens with |
      | --- | --- |
      | A result that the viewer can see | The result, and then where it started |
      | Two true facts that seem not to agree | The two facts, one after the other |
      | A problem, and the subject is its answer | The problem, and the thing that has it |
      | A belief that a source calls common and wrong | The belief, and that it is wrong, in one sentence |
      | One case that the video follows to its end | The case at its start |
      | None of these | The object, and what it does |

      When more than one row is true, take the one whose picture is the central object of the video. Do not make a surprise that the sources do not have: a plain true hook is correct.
   2. **It has no fact of its own.** Each fact of the hook is also in a chapter, with the same source. No story, person, date or number that the chapters do not need.
   3. **It says the fact, and not that the fact is interesting.** Not "surprising", "secret", "in fact" or "simpler than you think". Name the thing: not "one thing" or "a simple reason".
   4. **It does not give the answer.** It says no cause. The chapters do that.
   5. **The picture is the central object of the video,** drawn as the chapters draw it. It has one change for each sentence. With the sound off, the viewer sees what the video is about.
   6. **The last sentence says what the video follows,** from where to where: "This video follows one file to the screen." It is the only sentence about the video. The hook lists no chapters, does not greet, and asks no question (Scripts 14.3).
   7. **It has 25 to 45 words,** and it does not say the title again.

   | | Hook | Why |
   | --- | --- | --- |
   | No | "In this video, we will look at how banks work, and then at what a bank run is." | A list of the chapters |
   | No | "Have you ever asked yourself how a bank can fail?" | A question |
   | No | "A bank can be rich and still close, because its loans come back in years." | It gives the answer |
   | No | "Surprisingly, a whole video is just one text file." | It says that the fact is interesting |
   | No | "In October 1907, a banker locked himself in his library." | A story that no chapter needs |
   | Yes | "A bank can own more than it owes. The same bank can have no money for its customers, and close in one day. This video follows one bank through that day." | Two facts that seem not to agree, and then the way |
   | Yes | "This key turns in this lock, and each other key stops. The difference is inside, in five small pins. This video follows the key into the lock." | No surprise: the object and what it does |

   **The first sentence of each chapter** must be clear to a person who does not look at the screen: the narrator does not read the headings. It names its subject, and it goes on from the chapter before. Chapter 1 is also clear to a person who did not hear the hook.

   **The recap** is the last paragraph of the last chapter (Scripts 10). It shows the object of the hook again, in its end state.
10. **The recap only repeats.** The recap brings back two or three core objects of the video, side by side or one above the other, at a size that you can read. It plays the key motion of each object again, one time, while its sentence is spoken. It adds no facts, no new pictures and no new labels: a name that is already on the screen can stay.
11. **Short names.** Give a name of three or more words a short label (an abbreviation) the first time that it is spoken. Long names break the label rules.
12. **Said right.** Write each word as the screen and the code show it. Listen to each word with the warning `sound-unclear`, and give it its sounds: in the video lexicon when it has one reading, with `pronounce` when the reading depends on the context. A reading is the sounds of the word in the International Phonetic Alphabet. Refer to [Pronunciation](reference/narration.md#pronunciation). [core: empty-title, title-no-spoken, heading-no-spoken, paragraph-no-spoken, cue-no-spoken, say-unclear, sound-unclear, pronounce-word, pronounce-ipa, lexicon-shape, lexicon-key, lexicon-ipa]
13. **Music.** Set `music` of the video in `aula.json` when you make the video: `"music": { "seed": "<the folder name>" }` gives the video aula's music bed. Any stable text that no other video uses is a correct seed. Change it only when the person chooses another mix ([The look](METHOD.md#the-look)). The theme gives the track (`music: { track }`): choose it in the same step. Use `"music": false` only when the request asks for no music. Refer to [The music bed](reference/narration.md#the-music-bed). A video with no `music`, `"music": {}` or an empty seed is an error. [core: bad-aula-json] [check: `music-same-seed`, `music-same-bed`]

14. **Rhythm and emphasis.** The voice has no emphasis control. It reads each sentence with its default melody: it stresses the last content word of a sentence or a clause, and it pauses at each comma, each full stop and each paragraph end. So the script makes the rhythm and the emphasis. Word order puts the stress on the key word. Sentence length and punctuation make the rhythm.

    These rules change the order of the words, the joins and the commas. They do not change the content. Keep each fact, number, name, date, attribution ("the host argued") and hedge ("about", "arrangements to"), and add no fact. A number that the picture shows stays in its sentence (Pictures 5). Write what a person says aloud: a sentence that no speaker would say is worse than a weak last word. These rules apply to any language.

    **Emphasis**

    1. **The key word last.** Start a sentence with what the viewer already knows or sees. End it with the new word. The picture tells you what is new: a thing that is on the screen is known. Do not end on a word that the viewer already has: a pronoun, a repeated term, or a place, a time or a qualifier that adds nothing new ("in this step", "too", "on every run"). A new place, date, number or verb can end the sentence. A "Here is" or "There is" sentence that ends on the new thing is correct. Do not twist a sentence to put a word last: no order that a speaker would not use ("A finding also comes from a text that an arrow crosses"), and no colon that holds back a name ("One package speaks the cues: aula narration"). When no natural order puts the new word last, keep the plain sentence. Why: the voice puts its strongest stress on the last content word, so the stress lands on the point of the sentence and not on filler.
    2. **The long part last.** Put the main clause first. Put a long phrase or clause after the main verb, not before it. A short condition can go into the subject: "A move longer than its say makes the narration wait", not "If the move is longer than its say, the narration waits". Why: the listener hears the subject and the verb at once, and the long part flows to the stressed end. A long clause before the main verb makes the voice read a long flat run with no point yet.
    3. **Contrast by word order, not by acted stress.** When two things differ, give each its own sentence or clause, with the different word last in each. Do not use a form that needs a human reader to act it: a stock contrast ("not X, but Y", "it is not just X"), a question that the narrator then answers, a colon that holds back the answer ("The result: X"), or a fragment for effect. A colon before a list or an explanation is correct. A negative fact is not a stock contrast: keep it, and say it plainly ("The clock does not count seconds. It counts whole frames."). Why: these forms need stress on an early word or a special melody. The voice cannot give either, so they sound flat and read as machine writing to adults.

    **Rhythm**

    4. **Mix the lengths. No run of short sentences.** Do not write three or more short sentences of the same shape in a row. Join two short sentences about the same thing into one sentence with a comma and "and" or "so". A join with "and" or "so" of two clauses about one subject, or of a cause and its effect, is one idea (Scripts 5). Two ideas that are not related stay in two sentences. Keep each sentence to one breath. A rewrite by these rules can make a chapter faster in words a minute, also with fewer words: a join removes the pause of a full stop, and short words take less time. Check the pace with `aula timeline`, and cut words when a chapter gets near the limit (Scripts 8). Why: the voice gives each sentence the same falling melody and the same pause. A run of short sentences sounds choppy and monotone. Mixed lengths give the narration a pace.
    5. **A comma only where the voice must pause.** Each comma is a pause in the speech. Do not cut one idea into pieces with commas. Put a pause before a word only to set that word off. Why: extra commas break the flow into small, equal pieces, and the key word gets no pause of its own.

    Examples from the aula videos. The last three rows are bad rewrites: keep the "Before".

    | Before | After | Why |
    | --- | --- | --- |
    | "Now the animators start. Each chapter gets its own animator. They all work at the same time." | "Now the animators start. Each chapter gets one, and they all work in parallel." | Three short sentences of the same shape become two of different lengths (14.4). The second sentence ends on its new word, "parallel" (14.1). |
    | "A blocking finding goes back to the animator. Then one polish round fixes small defects. It does not block." | "A blocking finding goes back to the animator. A small defect does not block, and waits for one polish round." | "It does not block" ends on "block", a word that the viewer already has, so the voice stresses an old word (14.1). The new sentence keeps the negative fact and ends on "polish round", the new term. The two kinds of finding contrast by word order, each in its own sentence (14.3). |
    | "The package aula narration speaks each cue." | "One package speaks the cues: aula narration." | A bad rewrite. The colon holds back the name, and no speaker says it so (14.1, 14.3). Keep the first sentence. |
    | "The engine's clock does not count seconds. It counts whole frames, fifteen each second." | "The engine's clock counts whole frames, fifteen each second." | A bad rewrite. The first version is a negative fact, not a stock contrast, and the rewrite lost it (14.3). Keep the first version. |
    | "Cash grows by fifteen, and so does what the bank owes." | "Cash grows, and what the bank owes grows to match." | A bad rewrite. It lost a number that the picture shows. Keep the number. |

## Storyboards

The storyboard is the `metaphor` and the `ambientMotion` of each chapter, and the note of each `show`.

1. **One metaphor for each chapter.** Choose a concrete picture: a reservoir, a stack of blocks, a pipe, a time line, a fence, a grid of tiles. Keep it while the idea develops, so that each sentence changes something that the viewer already understands. Use a new picture only for a new idea. [check: `no-metaphor`]
2. **One move for each change.** A note says what changes on screen: which object, and how. When a note adds an object, it says where the object comes from (Storyboards 6). A move is a change of state. A `say` has a maximum of one `show`: for two changes, split the `say`. To keep the picture still while a `say` is spoken, write no `show` under it. Write ``` show`note``25%` ``` with no function until the text review passes. Each `show` has its timing (Scripts 8). [check: `shared-object-play`, `embed-no-sentence`]
3. **A note is a picture, not a slide.** No captions, bullets, cards, quote boxes or text that appears.
4. **The sound-off test.** For each paragraph, ask: "With the sound off, what does a viewer understand from this picture?" If the answer is "they read the words", the paragraph fails. If the answer is "they see the square grow and its four tiles fill it", it passes.
5. **One symbol, one meaning. One word, one object.** The comments of `asset-examples.ts` define the recurring objects, symbols and colours one time, and each object has one function ([Objects](METHOD.md#objects)). A recurring device (a dashed outline, a cap line, a thread) has the same meaning each time, and other things look different. Do not use one narration word for two objects. Each colour keeps one meaning in the full video. A colour is never the only difference between two meanings. Two states of one object also differ in shape, fill, position or a mark: a pass is a filled lamp, a finding is a lamp with a cross. When the video uses the active colour (Storyboards 9), they name it, and no object has it as its own colour. It needs no second difference: the parts get it one after the other. [project: its colour meanings]
6. **The next picture comes from the picture on the screen.** The viewer must see what stayed, and where each new object comes from. For each object, the note says one of these:

   | The object | The note says | The code |
   | --- | --- | --- |
   | It is in both pictures. | It moves, or it changes its size or form. It does not leave and come back. | `object.animate`, or `m.Transform(object, newForm)` |
   | It is new, and it comes from an object on the screen. | It comes out of that object. | `m.FadeIn(object, { targetPosition: source })`. From a shape to a shape, also `m.TransformFromCopy(source, object)` |
   | It has no relation to the other picture. | It fades out, or it fades in. | `m.FadeOut(object)`, `m.FadeIn(object)` |

   Transform only a shape into a shape. The letters of a text are not readable during a transform, and an `m.Image` does not change its form.
   For example, when a chapter needs a time axis, lift one block out of the stack onto the axis.
7. **It can be built.** The kit or `m` can draw it, and a viewer can read it on a phone: each text is large enough to read. A picture that needs smaller text has too much text: show fewer words, or show a part of the object larger. [check: `layout-tiny`, `layout-glyph`, `picture-too-large`]
8. **An ambient motion for each chapter.** The `ambientMotion` of the chapter is a slow pulse of the whole picture. Choose it from the picture of the metaphor: `"breathe"` for one picture in the centre (the usual choice), `"drift"` for a wide picture or one that reads from left to right, `"off"` for a picture to read in detail (code, a table) or a chapter whose own motion runs all the time. Choose again for each chapter: do not copy one ambient motion onto every chapter. None of them moves content of the safe area (Pictures 11) out of the frame. The ambient motion continues during a camera move (Storyboards 9) and after it: write nothing for it. Refer to [Ambient motion](reference/chapters.md#ambient-motion). [core: chapter-no-ambient-motion, chapter-bad-ambient-motion]
9. **Show where to look.** Most moves need nothing: a part that moves, changes or is new shows where to look. If the viewer can miss it, give it its own `show`. When a `say` is about a part that does not change, or that is too small to see, first make the picture simpler: a part with no job leaves (Pictures 9). When the other parts must stay, show the full picture first. Then use one way of this table, and write its words in the note of the `show`. With the focus, the camera and the zoomed camera, the part can also move or be new.

   | The `say` is about | Way | The note says | The code |
   | --- | --- | --- | --- |
   | A cause that goes through two or more parts in order: the key pushes the lever, and the lever throws the hammer | **The active colour**: each part gets it at the moment that the cause reaches it. | "the active colour goes from the key to the lever to the hammer" | One play for each part: `part.animate.setColor(ACTIVE)` |
   | One or more parts that stand still, and are large enough to see. The viewer still needs the rest, to read it or to compare with it | **The light**: the rest of the picture gets darker, and stays readable. | "the light comes on the valve" | `s.camera.autoLight([valve, valveLabel])` |
   | A new thing in front of a picture that waits, or one of several parts with texts. The viewer needs nothing from the rest now, but the story comes back to it | **The focus**: the rest of the picture is blurred. This tells the viewer not to read it now. | "the focus comes on the valve" | `s.camera.autoFocus([valve])` |
   | A detail that is too small to see. The viewer needs only this detail now | **The camera goes close.** | "the camera goes close to the valve" | `s.camera.autoZoom([valve], { margin })` |
   | A detail that is too small to see, and the viewer must see its place in the full picture at the same time | **The zoomed camera** shows the detail a second time, larger. | "the zoomed display shows the valve larger" | `s.zoomedCamera`, `s.activateZooming()` |

   - **Decide on the picture.** After the first preview, look at each move with a way, on its still and on the motion sheet. Remove the way if the viewer finds the part with no help. With the camera close, look for an object that the edge cuts, and for the caption band (Pictures 12).
   - A way shows where to look, not what happens: it is not the only move of a paragraph (Storyboards 4).
   - A way stays for the words about its part. At the start of the next move it goes to the next part, or it goes back: `m.Restore` for the light, the focus and the camera, a fade-out for the small frame and the zoomed display, and its own colour for each part. At the end of a chapter, the light, the focus and the camera can stay.
   - Give the light or the focus to a part and its label. The narrator does not say a text that is dark or blurred. [check: `unlit-text`]
   - The camera does not repair a small text: each text is readable in the full picture (Storyboards 7).
   - Do not blur a thing that the narrator talks about, or a part of the same object. When the story does not come back to the rest, the rest leaves.

   Refer to [The camera](reference/chapters.md#the-camera) for the code. [core: camera-frame-shape, zoomed-display-fixed]

## Pictures

1. **Quantities move.** Levels rise and fall, blocks grow and shrink, dots flow. Show a comparison by size, position or count, not by a sentence.
2. **Cause, then effect, on screen and in order.** If A causes B, animate A, then B as it reacts. A loop loops: the thing that drains comes back and drains more. No state comes from nowhere. A reset is visible: the picture rewinds.
3. **An element appears on the `say` that names it,** and stays until a later move. [check: `layout-brief`]
4. **Labels name things.** A label is not a conclusion. A label is inside its object or directly next to it, nearer to it than to any other object. Do not use a legend, a key in a corner, or a label at the end of a long line. [check: `layout-overlap`, `layout-shape`, `layout-arrow`]
5. **The picture obeys its own arithmetic.** Sizes agree with the spoken numbers. Proportions stay the same from move to move. Countable groups match the stated counts. A part that the narration says does not change does not change in the geometry. [project: the invariants of its subject, in its kit]
6. **Every number on screen is data.** Show a number, a scale step or a ruler only when it is true and the narration speaks it. When the sizes of a picture are not data, show no numbers and no scale: let the shapes compare. Do not label a picture as schematic, illustrative or fictional.
7. **Actors act.** An actor (a person, an institution, a force) pushes, cuts, routes, moves or pays an object of the picture. It is not a stamp on the picture.
8. **Show a contrast as two pictures** that behave differently, side by side. Do not write "A ≠ B".
9. **No leftovers.** An object that has done its job leaves fully. It leaves in about 1 second or less. A run time is a share of the move, not seconds ([How long a move takes](reference/chapters.md#how-long-a-move-takes)). In a move of 3 seconds, a fade-out before one usual play takes 1.5 seconds, and with `{ runTime: 0.5 }` it takes 1 second. When the `say` is long, give the `show` a smaller share. Half-faded ghosts, stray bars, old labels, and frozen mid-transit dots from a stopped stream confuse the next picture.
10. **Banned:**
    - a box, card or pill that contains only a claim, a key point or a question;
    - a list of reasons as stacked labels with arrows into a title. Show each cause as it acts on the object;
    - motion that shows no change of state: flashes, circles around an object, decorative indications (`m.Indicate`, `m.Circumscribe`, `m.FocusOn`, `m.Flash`). To show where to look, refer to Storyboards 9. A frame that an actor moves from part to part, as a reader that goes down a list, is an actor (Pictures 7);
    - quote boxes, crossed-out claims, question marks as content;
    - a prop that has meaning only with the narration: knobs, gauges, levers, stamps, glowing highlights.
11. **Keep the content in the safe area.** The safe area is the frame less a small margin. The stills of `aula preview` draw its edge as a blue dashed line. Refer to [Safe area](reference/chapters.md#safe-area). [check: `layout-frame`, `notice-overlap`]
12. **Keep what the viewer must read above the caption band.** The caption band is the bottom quarter of the frame (y below −2). The captions show there: the web player draws them there, the exported MP4 has them as a subtitle track that players draw at the bottom, and the controls of a player cover the bottom edge when the viewer pauses. A caption hides what is under it. So put above the band each text, each number, and the object that the note of the move is about, also when the camera is close. The band can hold a shape that the viewer does not need to read at that moment: the lower part of a large shape, a ground line, an object that passes through or waits. Do not move a picture down to fill the frame: centre a small picture above the band, at about y 0.65. The stills of `aula preview` draw the top of the band as an amber dashed line. Refer to [Caption band](reference/chapters.md#caption-band). [check: `caption-overlap`]
13. **Dim with a colour, not with opacity.** To take the attention off a text, change its colour to the grey of the palette (`m.GRAY_C`, or the secondary text colour of the kit). Do not lower the opacity of the text. To dim a fill under a text, lower the fill opacity. A text that the viewer must not read leaves (Pictures 9). To make the rest of the picture less visible for a short time, use the light (Storyboards 9): do not lower the opacity of each other object. [check: `layout-contrast`]
14. **Prefer one SVG file for an icon.** An icon is a thing that the viewer recognizes by its outline: a person, a phone, a building, a logo. The SVG is one picture, so it fades, moves and scales as one object. In a group of shapes, each shape has its own opacity: when the group fades, the shapes show through each other where they overlap. Refer to [Objects](METHOD.md#objects) for when to use shapes.
15. **Keep the scene small.** A viewer downloads the scene of a chapter before the chapter plays. Move a shape with a declared animation (`m.Transform`, `curve.animate`), not with code that draws it again on each frame. Refer to [The size of a scene](reference/api.md#the-size-of-a-scene). [check: `heavy-object`]

## Files

1. **Each code file (`.ts`, `.js` and the like) has a name in `kebab-case`,** unless the theme gives another style. [check: `file-names`]

## Priorities

Teaching value is first: a faithful script, and pictures that make each mechanism clear. Polish is second: fix a polish defect when the fix is cheap, but it never blocks a video, and it is never more important than accuracy or understanding. Refer to [Blocking and polish](REVIEW.md#blocking-and-polish).
