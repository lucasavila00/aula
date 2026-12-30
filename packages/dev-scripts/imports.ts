// The crates and the workspace packages whose imports are right today, each with all that it can use. The boundary test
// (test/boundary.test.ts) fails on every other use, and on a name here that nothing uses. A crate or a package with no
// line is not checked: correct its imports, then add its line. A name is a folder: `aula-cli`, `aula-engine` and
// `aula-inertia` are each a crate and a package. Add a name to a line only when the use belongs to the job of that
// crate or package. Each line needs its reason (`why`), and a line whose reason nobody can write does not go in.

/** What one crate or package uses. */
type Line = {
  /** Why these imports are right: the job of the crate or package, and why the job needs each name, or no name. */
  why: string;
  /** A crate: `[dependencies]` and `[build-dependencies]`. A package: the import lines outside its `test/` folder.
   * `"all"` is a tool: it can use each package, and no line names it. */
  imports: readonly string[] | "all";
  /** What only the tests use. A crate: `[dev-dependencies]`. A package: the import lines in its `test/` folder. */
  tests?: readonly string[] | null | undefined;
};

/** The lines of the crates and the packages. */
export const IMPORTS: Readonly<Record<string, Line>> = {
  "crates/aula-alloc": {
    why: "It counts the allocations of the program that installs it. It needs nothing: a benchmark or a test of any crate can then use it, and the count has no work of aula's own in it.",
    imports: [],
  },
  "crates/aula-bench": {
    why: "It measures each step from the objects of a chapter to its drawn frames, so it calls the crate of each step: the objects (aula-mobject), the chapter run (aula-stage), the recorded scene (aula-scene) and the drawing (aula-render). It writes the chapters itself: aula-timing has the narration that a run needs, and aula-diagnostic the place of each call. It counts the memory of these steps with aula-alloc. No crate uses it, and aula does not ship it.",
    imports: [
      "crates/aula-alloc",
      "crates/aula-diagnostic",
      "crates/aula-mobject",
      "crates/aula-render",
      "crates/aula-scene",
      "crates/aula-stage",
      "crates/aula-timing",
    ],
  },
  "crates/aula-caption": {
    why: "It draws the captions over the video. The viewer chooses their size and colours in the player, and aula-contract has these types. A caption is letters in a rounded box, so it takes the font and the outlines from aula-mobject, and writes the draw commands of aula-scene: the code that paints a frame then paints the caption too. A line ends best after a comma or a colon, and aula-spoken has the one list of these marks.",
    imports: ["crates/aula-contract", "crates/aula-mobject", "crates/aula-scene", "crates/aula-spoken"],
  },
  "crates/aula-cdn": {
    why: "It is the list of the files on aula's host, with the URL of each file and the tool that uploads and checks them. A file is only a key, a size and a hash here. The crates that know what a voice or a stem is look up their files in this list, so the list must not know them. The record of a video names its music files for the player, so aula-contract has the form of a file on the host, and this crate makes the URL from that form.",
    imports: ["crates/aula-contract"],
  },
  "crates/aula-cloud-build": {
    why: "It makes the site of a commit: it installs the packages of the project, runs the `aula` program of the version that the project pins, and reads what the program wrote. That result has its form in aula-contract. It keeps the packages in a folder that the build server also cleans, so the two take its name from aula-results. Two builds can need the same package at the same moment, and cached-dag makes a kept file one time for the two. The runner itself downloads from npm. When a connection fails, the build has this problem as its error, and a person must see the cause (for example a refused connection), so aula-diagnostic writes the error with its causes, as in each other part of aula.",
    imports: ["crates/aula-contract", "crates/aula-diagnostic", "crates/aula-results", "crates/cached-dag"],
  },
  "crates/aula-cloud-contract": {
    why: "It declares each page and each action of the web app of aula-cloud, for the server and for the browser. aula-inertia gives the form of a route, and aula-typescript writes the types for the browser. The pages show results of a build and start the player, and aula-contract has the types of these: a second form here could differ from what aula writes.",
    imports: ["crates/aula-contract", "crates/aula-inertia", "crates/aula-typescript"],
  },
  "crates/aula-command": {
    why: "It turns the arguments of `aula` into a command, and does no I/O. A wrong argument is a problem that a person or an agent must correct, so it is a report of aula-diagnostic, as each other problem that aula finds. It must not use the crates that run a command: a client can then read a command line without the runtime.",
    imports: ["crates/aula-diagnostic"],
  },
  "crates/aula-contract": {
    why: "It has the records that aula and a host of its videos exchange, and the form of `aula.json`. A build record has the problems that the build found, and a wrong `aula.json` is such a problem, so it needs the one form of a problem (aula-diagnostic). The player and the web pages read the records in TypeScript, so it writes its types with aula-typescript.",
    imports: ["crates/aula-diagnostic", "crates/aula-typescript"],
  },
  "crates/aula-daemon-contract": {
    why: "It has the messages between the `aula` command and its background process. The main message is the command to run, and aula-command has its type: the client reads the command line one time, and the background process does not read it again. It must not use the runtime, because the client only sends and prints.",
    imports: ["crates/aula-command"],
  },
  "crates/aula-diagnostic": {
    why: "It is the one form in which aula reports a problem. Each part of aula can find a problem, so each part must be able to use this crate, and it can use none of them.",
    imports: [],
  },
  "crates/aula-highlight": {
    why: "It gives the colours of source code: text goes in, and coloured lines come out. How the lines become a picture is the job of `m.Code` and of the engine, so it knows no object of aula.",
    imports: [],
  },
  "crates/aula-inertia": {
    why: "It is the server half of the Inertia protocol, for any web app. The pages, the actions and the rights come from the app that uses it, so it must know nothing of aula-cloud.",
    imports: [],
  },
  "crates/aula-kernels": {
    why: "It has the number loops that the voice model, the text-to-phonemes model and the music share. It works on slices of numbers. If it knew one of its users, the others would load that user too.",
    imports: [],
  },
  "crates/aula-machine": {
    why: "It asks the operating system for the cores and the memory of the computer or of the container. How to divide them is a decision of the program that asks, so it knows no work of aula.",
    imports: [],
  },
  "crates/aula-media": {
    why: "It says what a file is from its first bytes, and reads and writes WAV. The engine asks for pictures, and the `aula` program asks for clips. It gives a problem as plain text, because only the caller knows the path and the line of the chapter.",
    imports: [],
  },
  "crates/aula-mobject": {
    why: "It has the shapes, the text, the colours and the animations as plain geometry. A shape has no place in a chapter, no narration and no file format. The crates that add these things use it, so it can use none of them.",
    imports: [],
  },
  "crates/aula-render": {
    why: "It draws the frames of a scene as pictures. aula-scene reads the scene and gives the drawing commands of each frame. aula-texture gives the pixels of a picture at the size on the screen, the same pixels as in the player. A review picture also shows the safe area and the bands of the frame, and a text of its own, and aula-mobject has these. It draws a finished scene, so it does not know how a chapter runs: only its tests run one (aula-stage), with a narration (aula-timing) and the place of each call (aula-diagnostic), to have a scene to draw.",
    imports: ["crates/aula-mobject", "crates/aula-scene", "crates/aula-texture"],
    tests: ["crates/aula-diagnostic", "crates/aula-stage", "crates/aula-timing"],
  },
  "crates/aula-results": {
    why: "It has the name and the limit of each folder where aula keeps a result, so the crate that writes a result and the program that cleans the folders agree. cached-dag cleans a folder, and has the form of a folder with its limit, so this crate gives it the list in that form. No player and no host of the videos reads these folders, so their names are not in aula-contract.",
    imports: ["crates/cached-dag"],
  },
  "crates/aula-scene": {
    why: "It records a chapter as a scene file and reads the file again. The writer and the reader are together because they share one binary format. aula-stage runs the chapter and gives the objects of aula-mobject on each step to a `FrameSink`: the recorder is that sink, so this crate knows the two, and they do not know the file. The times of a scene are on the grid of the frames, and aula-timing has the frame rate. The sink gets the line of each call, and an object that is too large is a problem at that line, so aula-diagnostic gives the place.",
    imports: ["crates/aula-diagnostic", "crates/aula-mobject", "crates/aula-stage", "crates/aula-timing"],
  },
  "crates/aula-script": {
    why: "It gives the times of a narration: an estimate from the text before a voice speaks, and the real times from the speech of each sentence. aula-timing has the text of a chapter and the form of these times. It finds where each sentence of a text starts, and aula-spoken has the one list of the marks that end a sentence. A line keeps its place in the chapter (aula-diagnostic), so that a wrong reading is reported there. It works on text and on samples, so it needs no voice and no picture.",
    imports: ["crates/aula-diagnostic", "crates/aula-spoken", "crates/aula-timing"],
  },
  "crates/aula-speech": {
    why: "It speaks a sentence with a voice of aula, for the `aula` program and for the build server, so that the two get the same samples in the same file. aula-voices says which files the voice of a language has, and aula-cdn gives the URL of each and its place in the asset cache. aula-voice-g2p and aula-voice-tts are the two models: the first gives the sounds of the words, and the second speaks them. They know only their own input, so aula-narration makes that input from the sentence, and finds each word in the speech. The model gives silence around the speech. aula-script finds where the speech starts and ends, and it must do this before the equalizer of the model changes the levels, so it works here, between the two. A finished speech is a file that aula cleans: aula-results names its folder, and cached-dag makes the name of a kept file from all that the sound depends on. The program limits the files that its code can reach, and cached-dag has the interface for this, so the models are read through it too. The sentence comes from a script or from a request to a server, and aula-contract has its form. A model that cannot be read stops the command, and the person sees why (aula-diagnostic).",
    imports: [
      "crates/aula-cdn",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-narration",
      "crates/aula-results",
      "crates/aula-script",
      "crates/aula-voice-g2p",
      "crates/aula-voice-tts",
      "crates/aula-voices",
      "crates/cached-dag",
    ],
  },
  "crates/aula-spoken": {
    why: "It writes a text as a person says it: numbers, dates and signs as words. Text goes in, and text comes out, with the rules and tables of each language. The captions, the script and the voices all need it, so it knows no model, no sound and no picture.",
    imports: [],
  },
  "crates/aula-texture": {
    why: "It reads the picture files of a scene, SVG too, and gives their pixels at the size on the screen, for the player and for the export. The scene has the largest size at which each picture shows, and aula-scene reads it: a picture is then made one time, before playback. A smaller picture is the mean of the pixels in linear light. aula-mobject has the colours of aula, with the change from sRGB to linear light that the contrast of a text uses too.",
    imports: ["crates/aula-mobject", "crates/aula-scene"],
  },
  "crates/aula-timing": {
    why: "It has the text of a chapter, and when each word, clip and chapter starts. The captions, the sound and the texts of the commands read these times and run no chapter, so it must not know the objects or the run. Each line of the text knows its place in the chapter file, for the problems that aula reports there, and aula-diagnostic has the type of a place.",
    imports: ["crates/aula-diagnostic"],
  },
  "crates/aula-typescript": {
    why: "It writes Rust types as a TypeScript file. Each crate with such types gives them to it in a small program of its own. If it named these crates, no crate could write its types without all the others.",
    imports: [],
  },
  "crates/aula-voice-g2p": {
    why: "It turns text into the phonemes that the voice model speaks. The model learned from texts with words in place of numbers, so each text goes through aula-spoken first. The model is a small transformer: the matrix loops and the reader of the weight file are the same as those of the voice model, so they come from aula-kernels. Its test of the hot path counts allocations with aula-alloc.",
    imports: ["crates/aula-kernels", "crates/aula-spoken"],
    tests: ["crates/aula-alloc"],
  },
  "crates/aula-voice-tts": {
    why: "It turns phonemes into sound with the voice model. The matrix loops and the reader of the weight file are the same as those of the text-to-phonemes model, so they come from aula-kernels. Its test of the hot path counts allocations with aula-alloc.",
    imports: ["crates/aula-kernels"],
    tests: ["crates/aula-alloc"],
  },
  "crates/aula-voices": {
    why: "It is the table of the narration languages and of the voices of aula, with the rules on them, for example that a voice speaks the language of its video. A voice needs its model files, and aula-cdn has the list of the hosted files: a hash that is not in the list does not compile. A speech server and the player name a voice too, so aula-contract has the form of a voice and the languages. An author can choose a wrong voice in `aula.json`, and aula-diagnostic reports it at that line. The table has no model: a server that only shows the name of a voice then does not get the code that speaks. Only its test loads the files in the real engine (aula-voice-tts), because a wrong file has a correct hash too.",
    imports: ["crates/aula-cdn", "crates/aula-contract", "crates/aula-diagnostic"],
    tests: ["crates/aula-voice-tts"],
  },
  "crates/cached-dag": {
    why: "It runs a graph of work on the free cores and keeps the results in folders. The program gives it the nodes, the paths and the limits. It would be the same for a program that makes no videos, so it knows nothing of aula.",
    imports: [],
  },
  "packages/aula": {
    why: "It is the API that a chapter calls: the names, the defaults and the options of Manim. The objects, the clock and the scene are in Rust, and aula-engine is the one TypeScript door to them. So it needs aula-engine, and no command, player or project.",
    imports: ["packages/aula-engine"],
  },
  "packages/aula-cli": {
    why: "It is the JavaScript that the `aula` program runs for a step of a command. aula-project loads the videos of the project, @beff/aula runs their chapters, and aula-engine takes the files and the clips that the program gives. The program also gives its own @beff/aula-method to a video, so the build puts it in the program. The script that builds the program puts it in the place that checkout-program names, and the tests start it from there. It has no page and no player: the program copies their finished files.",
    imports: [
      "packages/aula",
      "packages/aula-engine",
      "packages/aula-method",
      "packages/aula-project",
      "packages/checkout-program",
    ],
  },
  "packages/aula-engine": {
    why: "It loads the WebAssembly of the engine and gives it to TypeScript. Each other package that needs the engine gets it here, so it can use none of them: the API, the project and the player are all built on it.",
    imports: [],
  },
  "packages/aula-homepage": {
    why: "It writes the homepage and the docs pages of the website as plain HTML. They must look the same as the player, which is on the same site, so it has no style of its own: aula-ui gives it the stylesheet, the page colours and the mark. The pages play no video and only link to the player, so it needs no engine.",
    imports: ["packages/aula-ui"],
  },
  "packages/aula-method": {
    why: "It is one way to make a video, as rules and paragraphs that a project can choose. It uses only @beff/aula, the API that each user has, so any person can write another method in the same way. Its tests need aula-engine, because a rule reads facts that only a chapter on the real engine gives.",
    imports: ["packages/aula"],
    tests: ["packages/aula-engine"],
  },
  "packages/aula-player": {
    why: "It is the page that plays a video that aula built. It reads the saved files, and does not run the code of a video, so it needs no @beff/aula. aula-engine gives it the records of the contract, the sampler that draws a saved scene, and the voice in the browser. aula-ui gives it the page colours, the mark and the parts that look the same in the aula-cloud web app. Only its tests make a video to play: they write chapters with @beff/aula, and the text of the slides comes from aula-project.",
    imports: ["packages/aula-engine", "packages/aula-ui"],
    tests: ["packages/aula", "packages/aula-project"],
  },
  "packages/aula-project": {
    why: "It loads the code of a project and draws its thumbnail and the texts of its slides. The code of a project is written with @beff/aula, so this package runs it with the same API. aula-engine gives it the files of the host and the scenes that it returns. A test takes one of each kind of text from the fixtures.",
    imports: ["packages/aula", "packages/aula-engine"],
    tests: ["fixtures"],
  },
  "packages/aula-storybook": {
    why: "It is a tool that aula does not ship. It shows the screens of the player and of the aula-cloud web app in fixed states, with real videos in them. A screen can be of any package, so it can use each one. As each other package, it imports only what they export.",
    imports: "all",
  },
  "packages/aula-ui": {
    why: "It is the look of aula's web pages: the stylesheet, the page colours and the mark, and the React parts that the player and the aula-cloud web app share. A part gets its texts, its links and its data from the app that shows it, so it knows no app, no contract and no engine.",
    imports: [],
  },
  "packages/checkout-program": {
    why: "It is the `aula` program that a checkout builds, for the tests and the tools: where it is, the projects that it runs on, and what it writes. It starts the program as a person does, so it needs no code of the program. aula-engine gives it the files of the narrators and the forms of the saved files. aula-cli uses it, so it cannot use aula-cli.",
    imports: ["packages/aula-engine"],
  },
  "packages/dev-scripts": {
    why: "It is a tool that aula does not ship. It has the build, the benchmarks and the checks of the whole repository, such as this list. A check can be of any package, so it can use each one. As each other package, it imports only what they export.",
    imports: "all",
  },
  "packages/tts-tests": {
    why: "It is a test that aula does not ship. It compares the voice of the `aula` program with the voice of a page, so it starts the page's voice from aula-engine and the program from checkout-program. No package uses it.",
    imports: "all",
  },
  "packages/web-tests": {
    why: "It is a test that aula does not ship. It opens the finished sites and the aula-cloud web app in real browsers. It builds them with the program of checkout-program, and shows the pages of aula-storybook. A page can be of any package, so it can use each one. As each other package, it imports only what they export.",
    imports: "all",
  },
  examples: {
    why: "It has the example of a design kit: colours, a theme and components. It must be a kit that a user can copy, so it uses only @beff/aula, the public API.",
    imports: ["packages/aula"],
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
