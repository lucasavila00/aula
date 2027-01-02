// The crates and the workspace packages, each with all that it can use. The boundary test (test/boundary.test.ts) fails on
// every other use, on a name here that nothing uses, and on a crate or a package with no line. A name is a folder:
// `aula-cli`, `aula-contract`, `aula-engine` and `aula-inertia` are each a crate and a package. Add a name to a line only when the use
// belongs to the job of that crate or package. Each line needs its reason (`why`), and a line whose reason nobody can
// write does not go in.

/** What one crate or package uses. */
type Line = {
  /** Why these imports are right: the job of the crate or package, and why the job needs each name, or no name. */
  why: string;
  /** A crate: `[dependencies]` and `[build-dependencies]`. A package: the import lines outside its `test/` folder.
   * `"all"` is a tool: it can use each package, and no line names it. */
  imports: readonly string[] | "all";
  /** What only the tests use. A crate: `[dev-dependencies]`, and `fixtures` for `env!("AULA_FIXTURES")`. A package: the import lines in its `test/` folder. */
  tests?: readonly string[] | null | undefined;
};

/** The lines of the crates and the packages. */
export const IMPORTS: Readonly<Record<string, Line>> = {
  "crates/aula-bench": {
    why: "It measures each step from the objects of a chapter to its drawn frames, so it calls the crate of each step: the objects (aula-mobject), the chapter run (aula-stage), the recorded scene (aula-scene) and the drawing (aula-render). It writes the chapters itself: aula-timing has the narration that a run needs, and aula-diagnostic the place of each call. It counts the memory of these steps with the allocator that aula-kernels has for tests. No crate uses it, and aula does not ship it.",
    imports: [
      "crates/aula-diagnostic",
      "crates/aula-kernels",
      "crates/aula-mobject",
      "crates/aula-render",
      "crates/aula-scene",
      "crates/aula-stage",
      "crates/aula-timing",
    ],
  },
  "crates/aula-browser-voice": {
    why: "It is the voice in the browser: the model of aula-voice-tts as a WebAssembly module for the page. The page has the times of the video before the voice speaks, so each sentence must have exactly the samples of its place: aula-script cuts the sound of the model as the build does, and aula-sound changes it to the rate of the video, which aula-timing has. It gets the phonemes from the build, so it needs no text model. Its errors have counts, in the form of aula-diagnostic.",
    imports: [
      "crates/aula-diagnostic",
      "crates/aula-script",
      "crates/aula-sound",
      "crates/aula-timing",
      "crates/aula-voice-tts",
    ],
  },
  "crates/aula-caption": {
    why: "It makes the captions of a video and draws them. The text of a chapter and the time of each word are in aula-timing. A caption ends where a sentence ends, and the voice pauses there too: the text of a paragraph in aula-timing has the start of each sentence, so the text and the sound change together. A line ends best after a comma or a colon, also when a quote closes after it, and aula-text-to-words has the one list of these marks. A line also depends on the language of the video, because each language has its own small words that must not end a line. aula-contract has the languages, and the sizes and the colours that the viewer chooses in the player. A caption is letters in a rounded box, so it takes the font and the outlines from aula-mobject, and writes the draw commands of aula-scene: the code that paints a frame then paints the caption too.",
    imports: [
      "crates/aula-contract",
      "crates/aula-mobject",
      "crates/aula-scene",
      "crates/aula-text-to-words",
      "crates/aula-timing",
    ],
  },
  "crates/aula-cdn": {
    why: "It is the list of the files on aula's host, with the URL of each file and the tool that uploads and checks them. A file is only a key, a size and a hash here. The crates that know what a voice or a stem is look up their files in this list, so the list must not know them. It needs no name: it gives the URL and the place of a file as text, and each user writes them in its own form. Two programs can need the same file at the same moment: cached-dag gives one of them the lock of its place in the asset cache, and the others wait. The tool prints counts of bytes, in the form of aula-diagnostic.",
    imports: ["crates/aula-diagnostic", "crates/cached-dag"],
  },
  "crates/aula-check": {
    why: "It is the model of a check: each item of a video, with its times, its pace and the problems on it. Every command that checks a video prints this model. aula-narration reads the text of the chapters, finds the words with an unclear reading, and puts the predicted times of a chapter together. aula-script says which text is a heading, and aula-timing has the times and the pace. A word at the start of a sentence and the same word inside one get one warning, and aula-text-to-words makes its first letter small. A problem is a report of aula-diagnostic, and it names a file from the folder of the command. So it also has the paths of a project, with the other rules of one: the modules that its `aula.json` declares, and the files that its code can import. aula-contract has the form of `aula.json`, because a host reads it too, and aula-media knows a picture, a clip or a font by its name. A build also keeps the model as a snapshot, so that a person can see what changed between two builds. The snapshot has the form of aula-contract, because a host of the videos reads it. It has a hash of the picture of each chapter, and aula-scene makes the hash of a scene. The rules and the steps in JavaScript get and give parts of the model, so it writes their types as a TypeScript file, which aula-contract starts: the file imports the types of aula-contract.",
    imports: [
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-media",
      "crates/aula-narration",
      "crates/aula-scene",
      "crates/aula-script",
      "crates/aula-text-to-words",
      "crates/aula-timing",
    ],
  },
  "crates/aula-cli": {
    why: "It is the `aula` program: it gives aula-runtime the environment, the outputs and the files of its release, and aula-runtime reads the command line. A command that runs the code of a video goes to a daemon, so that each command runs in the same way. The same program is that daemon too: aula-runtime has the daemon, the messages to it, its limits and the settings of the computer. `aula install` gets a folder from the command line, and the environment has paths too: aula-check makes them absolute. aula-cdn says where the asset cache is, because the tool of aula's host uses the same folder. A step that fails is a report of aula-diagnostic, as each other problem that aula prints.",
    imports: ["crates/aula-cdn", "crates/aula-check", "crates/aula-diagnostic", "crates/aula-runtime"],
  },
  "crates/aula-cloud-bff": {
    why: "It is the one server of aula-cloud that a browser, git and an agent reach: it checks who asks, and answers. aula-cloud-contract has its pages, its actions and their paths, and sends them to the browser. aula-inertia finds the page of a request, and gives the forms of a handler and of its answer. The rows and the files are those of aula-cloud-store, which the other server uses too. A right, a role or a state is a value of aula-cloud-rules, and a commit is one too. Only the other server has the repositories and makes speech, and aula-cloud-rules has the calls to it too. A video starts with the record that its build wrote, and a request for speech has the form of any speech server: aula-contract has these forms. The server also serves the files of a built site, and aula-site knows which video and which view a path shows, and the media type of each file. It is a mirror of aula's host: aula-cdn says which files the host has, and which files never change. An agent asks which voices it can use, and a voice of aula costs nothing: aula-voices knows these voices. It also asks how long a build took and how large a file is, and aula-diagnostic writes these numbers as the commands of aula do. A failed request goes to the log with its causes, as aula-diagnostic writes them. The tests start the real other server (aula-cloud-git-build), because most pages show what it did, and compare an error with its text. They push as git does (aula-cloud-git). Its tests build a video with the clips of a fixture video.",
    imports: [
      "crates/aula-cdn",
      "crates/aula-cloud-contract",
      "crates/aula-cloud-rules",
      "crates/aula-cloud-store",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-inertia",
      "crates/aula-site",
      "crates/aula-voices",
    ],
    tests: ["crates/aula-cloud-git", "crates/aula-cloud-git-build", "fixtures"],
  },
  "crates/aula-cloud-contract": {
    why: "It declares each page and each action of the web app of aula-cloud, for the server and for the browser. aula-inertia gives the form of a route, and makes the router of the server from the table of the routes. The pages show results of a build and start the player, and aula-contract has the types of these: a second form here could differ from what aula writes. aula-inertia also writes the declaration for the browser. The pages of the drafts and of the code show the commits and the changed files of a project, and aula-cloud-rules has the types of these. A page also shows the state of a run or the role of a person, and a route names the right that it needs. The servers decide with the same values, so they are in aula-cloud-rules too. The reason of a refusal has a count, in the form of aula-diagnostic.",
    imports: ["crates/aula-cloud-rules", "crates/aula-contract", "crates/aula-diagnostic", "crates/aula-inertia"],
  },
  "crates/aula-cloud-git": {
    why: "It keeps the repositories of aula-cloud: it answers git clients, checks each push, publishes a draft, and reads the commits and the files. What it reads and writes are the values of git in aula-cloud-rules: the store and the pages use the same ones. aula-cloud-rules also says what a draft is, when it does not have the newest version, and which paths a git client asks for. The texts of a refused publish come from there too. It must not know the store, the web pages or the value of a setting: the server that uses it gives it the person, the limit of a file and the commits of the earlier pushes. The refusal of a large file has its limit, in the form of aula-diagnostic.",
    imports: ["crates/aula-cloud-rules", "crates/aula-diagnostic"],
  },
  "crates/aula-cloud-git-build": {
    why: "It is the server that keeps the repositories of aula-cloud and makes the builds. aula-cloud-git answers git. To make a site, this crate installs the packages of the project, runs the `aula` program of the version that the project pins, and reads what the program wrote. Two builds can need the same package at the same moment, and cached-dag makes a kept file one time for the two. Only the frontend server reaches it, and aula-cloud-rules has the calls. The two servers share the rows and the bucket of aula-cloud-store: the values in a row and the commits are those of aula-cloud-rules. After a push, git shows the link of the page where a person reviews the draft. The paths of the pages are only in aula-cloud-contract, so the link stays correct when a path changes. A build leaves a report, a site and play files, and aula-contract has their forms. A video with the link id of another project is an error with a new link id to write, and aula-contract makes that text too. It is also the speech server of the builds. aula-voices says which voices are of aula and which ones a paid server has. For a voice of aula, aula-narration makes the sentence from the text of the request and speaks it, and aula-cdn has the form of the model files that this server downloads first. The sentences run beside the builds on one computer: cached-dag says how many cores and how much memory it has, gives each sentence its turn, and keeps its file. The person who installs it sets the limits of the kept files, and aula-contract has their form. An error in the log has its causes, which aula-diagnostic writes.",
    imports: [
      "crates/aula-cdn",
      "crates/aula-cloud-contract",
      "crates/aula-cloud-git",
      "crates/aula-cloud-rules",
      "crates/aula-cloud-store",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-narration",
      "crates/aula-voices",
      "crates/cached-dag",
    ],
  },
  "crates/aula-cloud-rules": {
    why: "It has the data and the decisions that the programs of aula-cloud share: the states, the roles with their rights, the names of the settings, the rules of a draft and of its publish, and what a site changes from another one. The videos and the playlists of a site are those of the record that a build wrote, which aula-contract has, and aula-diagnostic writes a count as text. It also has the values of git: the ids, the commits, and the files with their changes. The store writes these values, the two servers decide with them, the git server reads and writes the commits, and the web pages show them. So it is below all of these and can use none of them, and a role or a commit has one meaning in the database, in a check and on a page. It does not run git. It also has the calls between the two servers. Most calls ask what a repository has, so their data are these values. The other call asks for speech, and aula-contract has the contract of a speech server: the words, the cost and its header come from there.",
    imports: ["crates/aula-contract", "crates/aula-diagnostic"],
  },
  "crates/aula-cloud-store": {
    why: "It has the tables and the bucket of aula-cloud, for its two servers. A row has a state, a role or a visibility, and aula-cloud-rules has these closed lists. A row also names a commit, and the same crate has the ids that are valid. The files in the bucket are what a build wrote, so their forms are those of aula-contract. The two config files have comments, which the reader of aula-contract permits. A download has a title for a person, with the name of its voice, and the activity keeps this title: aula-voices has the names. A server waits for the database and writes in its log why, and aula-diagnostic writes an error with its causes. It must not know the web pages or their paths: a page can then change, and the database does not.",
    imports: ["crates/aula-cloud-rules", "crates/aula-contract", "crates/aula-diagnostic", "crates/aula-voices"],
  },
  "crates/aula-contract": {
    why: "It has the data that aula gives to a program that it does not call: the records for a host of its videos, and the sounds in the page that a person opens after `aula speak`. It also has the form of `aula.json` and of a link id in it, which a host reads too. The build server cleans the folders where aula keeps its results, so their names and limits are here. A build record has the problems that the build found, and a wrong `aula.json` is such a problem, so it needs the one form of a problem (aula-diagnostic). The player and the web pages read the records in TypeScript, so its program writes its types as a TypeScript file with aula-typescript. The file of another crate imports these types and does not declare them again, so such a file starts here too.",
    imports: ["crates/aula-diagnostic", "crates/aula-typescript"],
  },
  "crates/aula-diagnostic": {
    why: "It is the one form in which aula reports a problem, and in which a person reads a number. Each part of aula can find a problem, so each part must be able to use this crate, and it can use none of them.",
    imports: [],
  },
  "crates/aula-engine": {
    why: "It is the one door between the code of a chapter, which is JavaScript, and the Rust of aula: each call of the API comes here, and goes to the crate that does the work. aula-mobject has the shapes and the animations, aula-stage runs the chapter, and aula-scene records it and reads an SVG file. aula-text-to-words says if a text ends its sentence. aula-script gives the tests a narration with no voice, in a language of aula-contract, and aula-timing has the text and the times. aula-caption breaks the texts of the slides and the title of a chapter card into lines, as those of a caption. aula-media says if a picture file is good at the call that names it, and aula-diagnostic reports each problem at its line.",
    imports: [
      "crates/aula-caption",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-media",
      "crates/aula-mobject",
      "crates/aula-scene",
      "crates/aula-script",
      "crates/aula-stage",
      "crates/aula-text-to-words",
      "crates/aula-timing",
    ],
  },
  "crates/aula-inertia": {
    why: "It is a web framework for a server: from a table of paths, it finds the page or the action of a request, calls the guard and the handler of the app, and speaks the protocol of Inertia. It is for any web app, so the pages and the people come from the app that uses it, and it can use no crate that knows aula. It also writes the pages and the actions for the browser as TypeScript, and aula-typescript writes the types in this file.",
    imports: ["crates/aula-typescript"],
  },
  "crates/aula-kernels": {
    why: "It has the number loops that the voice model, the text-to-phonemes model and the music share. It works on slices of numbers. If it knew one of its users, the others would load that user too. The error of its full memory has counts, in the form of aula-diagnostic.",
    imports: ["crates/aula-diagnostic"],
  },
  "crates/aula-media": {
    why: "It says what a file is from its first bytes, and reads and writes WAV. The engine asks for pictures, and the `aula` program asks for clips. It gives a problem as plain text, because only the caller knows the path and the line of the chapter. The text has the size of a file, in the form of aula-diagnostic. Its tests read the clips and the pictures of the fixture videos.",
    imports: ["crates/aula-diagnostic"],
    tests: ["fixtures"],
  },
  "crates/aula-mobject": {
    why: "It has the shapes, the text, the colours and the animations as plain geometry. A shape has no place in a chapter, no narration and no file format. The crates that add these things use it, so it can use none of them. Its limits are in its errors, with the counts in the form of aula-diagnostic. Its tests draw text with the fonts of a fixture video.",
    imports: ["crates/aula-diagnostic"],
    tests: ["fixtures"],
  },
  "crates/aula-narration": {
    why: "It has all that is between the text of a chapter and its speech: how each word sounds, what a voice gets for a sentence, and when each word starts in the speech. It also speaks a sentence, for the `aula` program, for the build server and for a web page, so that all of them say a text in the same way. aula-timing has the text and the form of these times. aula-script cuts the text into sentences and the sound at its silence, and gives the pauses. aula-text-to-words writes a number as words. aula-voice-g2p and aula-voice-tts are the two models: this crate makes their input, runs them and reads their answer. aula-voice-g2p also reads the IPA of an author. aula-voices says which files the voice of a language has, and has the version in the name of a stored speech. aula-cdn gives the URL of each file and its place in the asset cache. A finished speech is a file that aula cleans: aula-contract names its folder, and cached-dag makes the name of the file from all that the sound depends on. The program limits the files that its code can reach, and cached-dag also has the interface for this, so the models are read through it too. A speech server gives a WAV file, and aula-media reads it. Its sound can have another rate, and the mix must know how loud each speech is: aula-sound does the two. The languages and the exact sounds of a word are in aula-contract, because a speech server and the player use them too. A word that aula cannot read is a problem at its line, and a model that cannot be read stops the command (aula-diagnostic). The loaded project is in JavaScript and gives the text, and aula-contract writes the types for it.",
    imports: [
      "crates/aula-cdn",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-media",
      "crates/aula-script",
      "crates/aula-sound",
      "crates/aula-text-to-words",
      "crates/aula-timing",
      "crates/aula-voice-g2p",
      "crates/aula-voice-tts",
      "crates/aula-voices",
      "crates/cached-dag",
    ],
  },
  "crates/aula-render": {
    why: "It draws the frames of a scene as pictures. aula-scene reads the scene and gives the drawing commands of each frame. It also gives the pixels of a picture at the size on the screen, the same pixels as in the player. A review picture also shows the safe area and the bands of the frame, and a text of its own, and aula-mobject has these. Its errors have counts, in the form of aula-diagnostic. It draws a finished scene, so it does not know how a chapter runs: only its tests run one (aula-stage), with a narration (aula-timing) and the place of each call (aula-diagnostic), to have a scene to draw. Its tests draw the pictures of a fixture video.",
    imports: ["crates/aula-diagnostic", "crates/aula-mobject", "crates/aula-scene"],
    tests: ["crates/aula-stage", "crates/aula-timing", "fixtures"],
  },
  "crates/aula-runtime": {
    why: "It reads the command line of `aula` and runs each command: it reads the files, starts the code of the project in V8, downloads, and writes the result. The rules and the calculations are in other crates, and it gives each its input, so it uses many. aula-contract has the form of `aula.json` and of the records that a build writes and of the data in the page of `aula speak` and `aula music`. aula-diagnostic is the form of each problem that a command prints, a wrong argument too. aula-narration makes the script of each chapter and speaks it. aula-voices says with which voice. aula-timing has the times that come from the speech. aula-check says what is right in the project, and makes the model that `aula check` prints. aula-scene packs the scene of a chapter in its file and reads it again, and aula-render draws its frames. aula-caption makes the captions of the player and of an MP4 file. aula-sound picks the music and mixes it with the voice. aula-media reads the clips and writes the sound files. aula-site makes the website of `aula build`. This crate itself plans the MP4 file of `aula export`: a clip in it must stay out of the band of the notice, and aula-mobject has the size of the frame and of this band. aula-cdn says where a model or an instrument is on aula's host. cached-dag runs the steps at the same time and keeps their results, in the folders that aula-contract names. This crate also has the process that stays open and runs the commands of its clients: cached-dag tells it the cores and the memory of the computer, and removes the old results. It reads the settings of the computer, and aula-contract has the form of that file. Its tests load a clip of a fixture video, and measure a check of all of them.",
    imports: [
      "crates/aula-caption",
      "crates/aula-cdn",
      "crates/aula-check",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-media",
      "crates/aula-mobject",
      "crates/aula-narration",
      "crates/aula-render",
      "crates/aula-scene",
      "crates/aula-site",
      "crates/aula-sound",
      "crates/aula-timing",
      "crates/aula-voices",
      "crates/cached-dag",
    ],
    tests: ["fixtures"],
  },
  "crates/aula-sampler": {
    why: "It is the module that gives the page the pictures and the sound of a saved video at a time. aula-scene reads the scene and makes the pixels of its pictures, and aula-caption draws the captions over it. aula-sound mixes and stretches the sound, and aula-timing has the places of the speech and of the chapters. The times of the video come from the build in the form of aula-contract. It plays saved files, so it must not know how a chapter runs. Its test draws a shape of aula-mobject. Its errors have counts, in the form of aula-diagnostic.",
    imports: [
      "crates/aula-caption",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-scene",
      "crates/aula-sound",
      "crates/aula-timing",
    ],
    tests: ["crates/aula-mobject"],
  },
  "crates/aula-scene": {
    why: "It records a chapter as a scene file and reads the file again. The writer, the reader and the hash of a scene are together because they share one binary format. aula-stage runs the chapter and gives the objects of aula-mobject on each step to a `FrameSink`: the recorder is that sink, so this crate knows the two, and they do not know the file. The times of a scene are on the grid of the frames, and aula-timing has the frame rate. The sink gets the line of each call, and an object that is too large is a problem at that line, so aula-diagnostic gives the place. It makes the pixels of a picture, and aula-media says which format the file has: aula-media also checks the file before, and the two must say the same.",
    imports: [
      "crates/aula-diagnostic",
      "crates/aula-media",
      "crates/aula-mobject",
      "crates/aula-stage",
      "crates/aula-timing",
    ],
  },
  "crates/aula-script": {
    why: "It gives the times of a narration: an estimate from the text before a voice speaks, and the real times from the speech of each cue. aula-timing has the text of a chapter and the form of these times. The silence between two sentences is part of these times, and aula-text-to-words says if the text of a `say` ends a sentence. The voice of each language has its own speed, so the estimate depends on the language, and aula-contract has the languages. It works on text and on samples, so it needs no voice and no picture. Its errors have counts, in the form of aula-diagnostic.",
    imports: ["crates/aula-contract", "crates/aula-diagnostic", "crates/aula-text-to-words", "crates/aula-timing"],
  },
  "crates/aula-site": {
    why: "It decides each file and each path of a website of videos. The records in these files have their form in aula-contract. A page that is not of this version, or a site list of another version, stops the build, and aula-diagnostic reports it. A site names files of aula's host: aula-cdn has their list. A page that speaks loads the files of the voice of its language, and aula-voices says which files these are. A video with music loads its instruments, and aula-sound picks them from the seed of the video. The page can change the level of the music, and aula-sound has the form of the levels and of their defaults too. The page plays clips, and aula-media says which files are clips, and what the extension of a path is. The page reads its types as TypeScript, and aula-contract starts this file, because it imports the types of aula-contract.",
    imports: [
      "crates/aula-cdn",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-media",
      "crates/aula-sound",
      "crates/aula-voices",
    ],
  },
  "crates/aula-sound": {
    why: "It makes what a person hears: the music, its mix with the voice, and the file of the final sound. The music gets quieter where a person speaks or a clip plays, and aula-timing has these places. The filters and the change from decibels are the same as those of the voice model, so they come from aula-kernels. It gets the voice as samples, so it knows no model and no chapter run. It also has the list of the tracks, with the file of each instrument. The files are on aula's host: a hash that is not in the list of aula-cdn does not compile. aula-media reads the WAV file of an instrument. A test checks that each model and each instrument on aula's host has a user: aula-voices names the models of each language of aula-contract. Its errors have counts, in the form of aula-diagnostic.",
    imports: [
      "crates/aula-cdn",
      "crates/aula-diagnostic",
      "crates/aula-kernels",
      "crates/aula-media",
      "crates/aula-timing",
    ],
    tests: ["crates/aula-contract", "crates/aula-voices"],
  },
  "crates/aula-stage": {
    why: "It runs a chapter: it moves the objects of aula-mobject on the times of the narration, which aula-timing has, and gives the facts of the picture after each step. A chapter can break a rule, and the author must see the line, so its problems are those of aula-diagnostic. It gives each step to a `FrameSink`, so it knows no file format, and it makes no sound.",
    imports: ["crates/aula-diagnostic", "crates/aula-mobject", "crates/aula-timing"],
  },
  "crates/aula-text-to-words": {
    why: "It writes a text as the words that a person says: numbers, dates and signs too. It has the one list of the marks of a text. The captions, the script and the voices all need it, so it knows no model, no sound and no picture.",
    imports: [],
  },
  "crates/aula-text-voice": {
    why: "It is a voice that speaks a text in a web page, as a WebAssembly module. aula-narration has all the steps from a text to its speech, and this crate only gives them exports, so the page and the `aula` program read a text in the same way. The page plays the speech at the rate of its device: aula-sound changes the rate, and aula-timing has the rate of the voice. It has a second form with threads, and aula-kernels starts them, because its loops use them. The language and the exact sounds of a word are in aula-contract, because a speech server gets them in the same form. A text that aula cannot speak gives an error in the words of aula, which aula-diagnostic writes.",
    imports: [
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-kernels",
      "crates/aula-narration",
      "crates/aula-sound",
      "crates/aula-timing",
    ],
  },
  "crates/aula-timing": {
    why: "It has the text of a chapter, and when each word, clip and chapter starts. The captions, the sound and the texts of the commands read these times and run no chapter, so it must not know the objects or the run. Each line of the text knows its place in the chapter file, for the problems that aula reports there, and aula-diagnostic has the type of a place.",
    imports: ["crates/aula-diagnostic"],
  },
  "crates/aula-typescript": {
    why: "It writes Rust types and constants as one TypeScript file. It is for any program that has a part in Rust and a part in TypeScript, so the types, the comment at the start of the file and the packages to import from come from the caller, and it can use no crate of aula.",
    imports: [],
  },
  "crates/aula-voice-g2p": {
    why: "It turns text into the phonemes that the voice model speaks. The model learned from texts with words in place of numbers, so each text goes through aula-text-to-words first. The model is a small transformer: the matrix loops and the reader of the weight file are the same as those of the voice model, so they come from aula-kernels.",
    imports: ["crates/aula-kernels", "crates/aula-text-to-words"],
  },
  "crates/aula-voice-tts": {
    why: "It turns phonemes into sound with the voice model. The matrix loops and the reader of the weight file are the same as those of the text-to-phonemes model, so they come from aula-kernels. Its errors have counts, in the form of aula-diagnostic.",
    imports: ["crates/aula-diagnostic", "crates/aula-kernels"],
  },
  "crates/aula-voices": {
    why: "It is the table of the voices of aula, with the facts on them, for example which language a voice speaks. A voice needs its model files, and aula-cdn has the list of the hosted files: a hash that is not in the list does not compile. A speech server and the player name a voice too, so aula-contract has the form of a voice and the languages. The program that needs a voice reports a wrong one, so this crate has no error text. The table has no model: a server that only shows the name of a voice then does not get the code that speaks. Only its test loads the files in the real engine (aula-voice-tts), because a wrong file has a correct hash too. The test downloads these files into the asset cache, and cached-dag gives it the lock of each one.",
    imports: ["crates/aula-cdn", "crates/aula-contract"],
    tests: ["crates/aula-voice-tts", "crates/cached-dag"],
  },
  "crates/cached-dag": {
    why: "It runs a graph of work on the free cores and keeps the results in folders. The program gives it the nodes, the paths and the limits. A program takes its limits from the cores and the memory of the computer or of its container, so the crate also reads these numbers, and the program decides how to divide them. All of it would be the same for a program that makes no videos. So it uses no crate of aula, and each crate that keeps a result can use it.",
    imports: [],
  },
  "packages/aula": {
    why: "It is the API that a chapter calls: the names, the defaults and the options of Manim. The objects, the clock and the scene are in Rust, and aula-engine is the one TypeScript door to them. The trace of a scene comes from the engine as JSON, and aula-contract has the one reader of JSON. So it needs these two, and no command, player or project.",
    imports: ["packages/aula-contract", "packages/aula-engine"],
  },
  "packages/aula-cli": {
    why: "It is the JavaScript that the `aula` program runs for a step of a command. aula-project loads the videos of the project, @beff/aula runs their chapters, and aula-engine takes the files and the clips that the program gives. A step that cannot draw gives its problems back to the program as a value, an `Either` of aula-contract. The program also gives its own @beff/aula-method to a video, so the build puts it in the program. The bundle has code of npm packages, and aula-ui finds their licenses for the release, as for the web app. The package also has what starts the program of a checkout and reads its files, for its own tests and for the tools. A project of a test is a copy of a fixture with the example kit. The build also puts the finished pages of aula-player in the program. The tests read what the program wrote for a host, in the types of aula-contract too, take pictures, sounds and videos of the fixtures, and compare the voice of the program with the voice of a page, from @beff/aula-voice.",
    imports: [
      "packages/aula",
      "packages/aula-contract",
      "packages/aula-engine",
      "packages/aula-method",
      "packages/aula-player",
      "packages/aula-project",
      "packages/aula-ui",
    ],
    tests: ["examples", "fixtures", "packages/aula-voice"],
  },
  "packages/aula-cloud-client": {
    why: "It is the web app of aula-cloud. It shows a player in a frame, and draws no video, so it needs no engine: the two exchange the messages of aula-contract. The program of a Rust crate writes the types of the pages and the actions of its server. aula-inertia gives a page its data, follows its links and sends its actions. aula-ui gives it the parts that look the same in the player. The log of a build and the answers of the server are text that can be wrong, and aula-contract gives that failure as a value too. Its files get the same names and licenses as those of the player, so aula-ui makes these too. A bug report says the version of aula, and only the package.json of @beff/aula has it: no code of that package is in the app.",
    imports: ["packages/aula", "packages/aula-contract", "packages/aula-inertia", "packages/aula-ui"],
  },
  "packages/aula-contract": {
    why: "It is the TypeScript of the contract of aula with a host and with a page. The two sides are separate programs, so neither can own the types. A record comes from the other program and can be wrong: the readers refuse it in one line. A failure that a caller handles is a value (`Either`), for bad JSON and for a promise that fails. The type is here because the web pages and the packages of the engine all need it, and this package needs none of them. It must not know the engine, because a host shows a player and draws no video.",
    imports: [],
  },
  "packages/aula-engine": {
    why: "It loads the WebAssembly of the engine and gives it to TypeScript. A problem that the engine finds is no throw for the caller that handles it, and aula-contract has the type of such a result. Each other package that needs the engine gets it here, so it can use none of them: the API, the project and the player are all built on it.",
    imports: ["packages/aula-contract"],
  },
  "packages/aula-homepage": {
    why: "It writes the homepage and the docs pages of the website as plain HTML. They must look the same as the player, which is on the same site, so it has no style of its own: aula-ui gives it the stylesheet, the page colours and the mark. The pages play no video and only link to the player, so it needs no engine.",
    imports: ["packages/aula-ui"],
  },
  "packages/aula-inertia": {
    why: "It is a web framework for the browser: it declares the pages and the actions of a web app one time, with their types, and gives React the links and the actions. It is for any web app, so the pages come from the app that uses it, and it can use no package of aula. The rule for the clicks that a link follows is in the npm package of Inertia.",
    imports: [],
  },
  "packages/aula-method": {
    why: "It is one way to make a video, as rules and paragraphs that a project can choose. It uses only @beff/aula, the API that each user has, so any person can write another method in the same way. Its tests need aula-engine, because a rule reads facts that only a chapter on the real engine gives.",
    imports: ["packages/aula"],
    tests: ["packages/aula-engine"],
  },
  "packages/aula-player": {
    why: "It is the page that plays a video that aula built. It reads the saved files, and does not run the code of a video, so it needs no @beff/aula. aula-engine gives it the sampler that draws a saved scene, and the data of a site. @beff/aula-voice speaks and plays the sound: the player gives it the sentences and the samples, and keeps the times of the video. A host can show it in a frame, and aula-contract has the records and the messages that the two exchange. A download can fail while the video plays, and aula-contract gives this failure as a value too, so that the page can show it. aula-ui gives it the page colours, the mark and the parts that look the same in the aula-cloud web app. The two web apps get the names of their files and their React Compiler from aula-ui too. Only its tests make a video to play: they write chapters with @beff/aula, and the text of the slides comes from aula-project.",
    imports: ["packages/aula-contract", "packages/aula-engine", "packages/aula-ui", "packages/aula-voice"],
    tests: ["fixtures", "packages/aula", "packages/aula-project"],
  },
  "packages/aula-project": {
    why: "It loads the code of a project and draws its thumbnail and the texts of its slides. The code of a project is written with @beff/aula, so this package runs it with the same API. aula-engine gives it the files of the host and the scenes that it returns. The code of a person can be wrong, and the caller must show each problem: a load gives them as an `Either` of aula-contract. A test takes one of each kind of text from the fixtures.",
    imports: ["packages/aula", "packages/aula-contract", "packages/aula-engine"],
    tests: ["fixtures"],
  },
  "packages/aula-storybook": {
    why: "It is a tool that aula does not ship. It shows the screens of the player and of the aula-cloud web app in fixed states, with real videos in them. A screen can be of any package, so it can use each one. As each other package, it imports only what they export.",
    imports: "all",
  },
  "packages/aula-ui": {
    why: "It is the look of aula's web pages: the stylesheet, the page colours and the mark, and the React parts that the player and the aula-cloud web app share. A part gets its texts, its links and its data from the app that shows it, so it knows no app, no contract and no engine. It also has what the build of each of these pages does in the same way: the stylesheet, the React Compiler, the hash in the name of a file, and the licenses of the npm packages.",
    imports: [],
  },
  "packages/aula-voice": {
    why: "It is the voice of aula, which speaks in a web page, and the output that plays its sound. Any page can use it, so it knows no video and no player. A voice is a small WebAssembly module, as the sampler is: aula-engine has the build of such a module, the code that puts the values in its memory, and the licenses of the crates in it. An error can come from a worker or from a file that does not load, and aula-ui has the form of such an error that an error screen shows. aula-ui also has the list of the browsers that the finished files must work in. A load that fails is first a value, the `Either` of aula-contract.",
    imports: ["packages/aula-contract", "packages/aula-engine", "packages/aula-ui"],
  },
  "packages/dev-scripts": {
    why: "It is a tool that aula does not ship. It has the build, the benchmarks and the checks of the whole repository, such as this list. A check can be of any package, so it can use each one. As each other package, it imports only what they export.",
    imports: "all",
  },
  "packages/web-tests": {
    why: "It is a test that aula does not ship. It opens the finished sites and the aula-cloud web app in real browsers. It builds them with the program of aula-cli, and shows the pages of aula-storybook. A page can be of any package, so it can use each one. As each other package, it imports only what they export.",
    imports: "all",
  },
  examples: {
    why: "It has the example of a design kit: colours, a theme and components. It must be a kit that a user can copy, so it uses only @beff/aula, the public API.",
    imports: ["packages/aula"],
  },
  fixtures: {
    why: "It has small videos with known content, for the tests, the docs and the benchmarks of aula. A test then runs aula on what a user gives it, so a fixture is made with only what a user has: the API (@beff/aula), the method (@beff/aula-method) and a kit, here the example kit. The tests are in the packages that they test. A fixture that used a private package of aula would be a video that no user can write.",
    imports: ["examples", "packages/aula", "packages/aula-method"],
  },
  "projects/en": {
    why: "It has the real videos in English, made as a user makes them. A chapter calls @beff/aula, its rules and paragraphs come from @beff/aula-method, and its look comes from the example kit. A user can have the first two from npm and a kit of their own, so a private package of aula is wrong here.",
    imports: ["examples", "packages/aula", "packages/aula-method"],
  },
  "projects/es": {
    why: "It has the real videos in Spanish, as a project of its own because a project has one language. It is made with what a user has: the API (@beff/aula), the method (@beff/aula-method) and a kit. The kit is the same as that of the other languages, so that the videos look the same.",
    imports: ["examples", "packages/aula", "packages/aula-method"],
  },
  "projects/pt-br": {
    why: "It has the real videos in Portuguese, as a project of its own because a project has one language. It is made with what a user has: the API (@beff/aula), the method (@beff/aula-method) and a kit. The kit is the same as that of the other languages, so that the videos look the same.",
    imports: ["examples", "packages/aula", "packages/aula-method"],
  },
};
