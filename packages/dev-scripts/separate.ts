// The kind and the reason of each crate and each package. docs/adr/21-every-boundary-is-chosen.md ("When code is its own crate or
// package") has the rule: one of its five reasons must be true. The two texts of a line are true and concrete: they name
// the programs or the modules, and what goes wrong in one crate. The boundary test (test/boundary.test.ts) fails for a crate
// or a package with no line, and for a line whose folder does not exist. A name is a folder, as in imports.ts, which says
// what each one can use.

/** What a crate or a package is ("The three kinds of code" of ADR 21). The boundary test refuses an import that the kind does
 * not permit. */
type Kind =
  /** It has no word of aula or of aula-cloud. It imports libraries. */
  | "library"
  /** The data and the decisions of the product. Its own code opens nothing outside the process. It imports libraries and logic. */
  | "logic"
  /** Code of the product that opens the outside: a program, or a part that programs share. It imports all. */
  | "app";

/** What one crate or package is, and why it is separate. */
type Separate = {
  kind: Kind;
  /** Why it cannot be a module of a crate or package that uses it, or that it uses. */
  whySeparate: string;
  /** Why the boundary is at this place: what is in it, what is not, and why. */
  whyThisBoundary: string;
};

/** The lines of aula. */
const AULA: Readonly<Record<string, Separate>> = {
  "crates/aula-bench": {
    kind: "app",
    whySeparate:
      "It is two programs that aula does not ship: the benchmark, and the one that draws frames for the tests. In aula-render, the `aula` program would get the allocator that counts and the code of the fixed chapter, because Cargo gives the dependencies of each program to its whole crate. In aula-runtime, each benchmark would build V8.",
    whyThisBoundary:
      "It has the fixed chapter and what measures it, from the shapes to the pixels. A benchmark of a whole command is in packages/dev-scripts, because it starts the finished `aula` program.",
  },
  "crates/aula-browser-voice": {
    kind: "logic",
    whySeparate:
      "It is a WebAssembly module of its own. A page loads it only when a voice speaks in the browser. In the module of aula-sampler, each page that plays a video would download the voice model too, also with a voice that the build saved.",
    whyThisBoundary:
      "It has only the exports that the page calls to speak a sentence. The model is in aula-voice-tts, because the native programs speak with it too. How a word sounds is not here: the build saves the phonemes, so the page does not download a second model for them.",
  },
  "crates/aula-caption": {
    kind: "logic",
    whySeparate:
      "The engine, the page and the `aula` program use it. In aula-script, the module that speaks in the page and the git + build server of aula-cloud would get the shapes and the fonts. In aula-scene, each change of a record or of the tables that write numbers as words would compile the scene and the renderer again, about 10,000 lines that use neither.",
    whyThisBoundary:
      "It has the two steps of a caption: the blocks with their times, and the picture of a block. The two share the form of a block, so they are together. The page needs only the second step, and its module contains only that. The frame below a caption is in aula-scene, because a scene is the same with captions and with none.",
  },
  "crates/aula-cdn": {
    kind: "logic",
    whySeparate:
      "It is the program that checks and uploads the files of aula's host, and `aula`, the page and the two servers of aula-cloud use its list. In aula-contract, each new file on the host would compile almost all of aula again. In aula-voices, the music in the page would need the table of the voices.",
    whyThisBoundary:
      "It has the list of the files, and the address and the place of each one. A crate that uses a file names it with its hash, so which file a voice or an instrument has is in aula-voices and in aula-sound. It also has the lock and the check of a download, which `aula` and the build server share. The request is in these two programs, because the page, which also gets this crate with the music, cannot have their network code.",
  },
  "crates/aula-check": {
    kind: "logic",
    whySeparate:
      "`pnpm install` runs its program `check-types` to write TypeScript types. In aula-runtime, which runs the checks, the install would build V8 for this. In aula-narration, the git + build server of aula-cloud would get the code of the scenes and the shapes, which it does not use.",
    whyThisBoundary:
      "It has what is right in a project, the model of a check, the targets of a command, and the texts that the commands print from the model. It gets the files and the results of the steps as values. To run the steps, read the files and start JavaScript is the work of aula-runtime, because this work needs V8. The form of `aula.json` is in aula-contract, because a host of the videos reads it too.",
  },
  "crates/aula-cli": {
    kind: "app",
    whySeparate:
      "It is the `aula` program. Its build puts the finished JavaScript of a release in the program, and also the hash of the commit. So it compiles again after each change of that JavaScript and after each commit, and it does not compile before `pnpm build:bare`. In one crate with aula-runtime, all the code of the commands would have these two problems.",
    whyThisBoundary:
      "It has what needs the files of the release or the process itself: the start, the terminal, the watch of the sandbox and the installation. The work of a command, and the rule of what the sandbox permits, are in aula-runtime, whose Rust tests then run with no JavaScript of a release.",
  },
  "crates/aula-contract": {
    kind: "logic",
    whySeparate:
      "The `aula` program, the two servers of aula-cloud and the three WebAssembly modules use its types. In any larger crate, a module of the page would get code that only a program needs, for example the voice models or the rules of a site. `pnpm install` also runs its program to write the types for TypeScript.",
    whyThisBoundary:
      "It has the form of `aula.json` and of the records that aula and a host of its videos exchange, with the small values in them, such as the languages and the link id of a video. It also has the data that a command puts in a page, and the names and the limits of the folders that `aula` and the build server both clean. It lists its types for TypeScript, and starts the TypeScript file of each crate that uses them. The writer of such a file is aula-typescript, because it needs no word of aula. It opens no file and makes no record: the crate that does this work is only in the programs that need it.",
  },
  "crates/aula-diagnostic": {
    kind: "logic",
    whySeparate:
      "Each program and the engine report a problem with it. In aula-contract, each change of a record would compile the chapter run, the scene and the renderer again, about 13,000 lines that need only the form of a problem. In aula-timing, each change of the times of a chapter would compile the servers of aula-cloud again, and they know no chapter.",
    whyThisBoundary:
      "It has the form of a problem, the text of a report, the text of an error with its causes, and the text of each kind of number. Which problem it is, and its fix, is in the crate that finds it, because only that crate knows what is right. It knows no JavaScript and no command.",
  },
  "crates/aula-engine": {
    kind: "logic",
    whySeparate:
      "It is the WebAssembly module that the code of a chapter calls. This code can come from other people, and the module keeps a crash or too much memory inside. In aula-runtime, it would be native code with no such layer. In a crate that it uses, the page would get the whole API of the chapters.",
    whyThisBoundary:
      "It has the functions of its WIT file, and changes their values to those of the Rust crates. It also reads the stack of a thrown error, because only the code of a chapter throws one. The shapes and the scene are not in it, because the page draws a saved scene with the same code, and the page has no engine.",
  },
  "crates/aula-kernels": {
    kind: "library",
    whySeparate:
      "The two models and the music use it. In aula-voice-tts, the module that draws and mixes in the page would get the voice model. In aula-sound, the text tool of aula-voice (another repository, which builds aula-voice-g2p) would get the music and an Opus encoder.",
    whyThisBoundary:
      "It has the loops on slices of numbers, the filters and the reader of a weight file. The layers of one model and the notes of the music are not here, because only one user needs each of them. An allocator that counts is in it only for tests, because the two models have such a test.",
  },
  "crates/aula-media": {
    kind: "logic",
    whySeparate:
      "The engine, the page, the `aula` program and the two servers of aula-cloud use it. In aula-sound, the engine would get an Opus encoder. In aula-contract, which almost each crate uses, a change of how a file is read would compile almost all of aula again.",
    whyThisBoundary:
      "It reads the first bytes of a picture or a clip, and reads and writes WAV. It does not make the pixels of a picture: this needs the decoders of aula-scene, which the servers must not get.",
  },
  "crates/aula-mobject": {
    kind: "logic",
    whySeparate:
      "It has about 16,300 lines. In aula-stage or in aula-scene, each change of how a chapter runs or of the scene file would compile all the shapes, the fonts and the animations again. In aula-engine, the renderer and the page could not use it.",
    whyThisBoundary:
      "It has the shapes, the text and the animations of Manim, as functions of a time. The words of a chapter and their times are not here: aula-stage puts the two together, so a test of a shape needs no narration.",
  },
  "crates/aula-narration": {
    kind: "logic",
    whySeparate:
      "The `aula` program, the git + build server of aula-cloud and the voice of a web page (aula-text-voice) use it. In aula-runtime, that server would get V8, and `pnpm install` would build V8 to write its types. In aula-script, the engine and the voice module of the page would get the model that reads text.",
    whyThisBoundary:
      "It has what turns the text of a chapter into the input of a voice, runs the models of aula, and finds the words in the speech. The times that need no voice are in aula-script, because the engine and the page need them and have no text model.",
  },
  "crates/aula-render": {
    kind: "logic",
    whySeparate:
      "Only native programs draw with it. In the crates of the scene, the engine and the sampler of the page would get its CPU renderer, vello_cpu, but the page draws on a canvas. In aula-runtime, the benchmark of the drawing would build V8.",
    whyThisBoundary:
      "It turns the drawing commands of a frame into pixels and PNG files. To read a scene and find these commands is not in it, because the page needs that part too. To give the frames to ffmpeg is the work of aula-runtime.",
  },
  "crates/aula-runtime": {
    kind: "app",
    whySeparate:
      "aula-cli contains the finished JavaScript of a release, and compiles again after each change of it and after each commit. In aula-cli, this crate would do the same, and its Rust tests would need a finished release. In a crate that it uses, the servers of aula-cloud would get V8.",
    whyThisBoundary:
      "It has the command line, V8, all that a command does with files, the network and other programs, and the background process that runs the commands of its clients. That process only gives a command its environment and its end, so it needs the code of the commands. The calculations that a server, the page or the engine also needs are in other crates, because none of these three can have V8.",
  },
  "crates/aula-sampler": {
    kind: "logic",
    whySeparate:
      "It is a WebAssembly module of its own: each page that plays a video loads it. In aula-engine, the page would download the whole API of the chapters. With aula-browser-voice, it would also download the voice model when no voice speaks in the browser.",
    whyThisBoundary:
      "It has the exports that give the page the drawing and the sound of a saved video at a time. It runs no chapter and speaks no sentence, because the page can play a saved video with neither.",
  },
  "crates/aula-scene": {
    kind: "logic",
    whySeparate:
      "It has about 7,500 lines, and the engine, the page and the `aula` program use it. In aula-stage, each change of the scene file would compile the chapter run again. In aula-render, the engine and the page would get its CPU renderer, vello_cpu. In aula-sampler, the `aula` program would get the exports of a page.",
    whyThisBoundary:
      "It writes a chapter as a scene, reads the scene, makes the pixels of its pictures, and makes the hash of what it shows. The writer, the reader and the hash share one binary form. The size of the pixels comes from the scene, and the page and the `aula` program need the same pixels. To draw them is not in it, because the page uses a canvas and the program uses vello_cpu.",
  },
  "crates/aula-script": {
    kind: "logic",
    whySeparate:
      "The engine, the voice module of the page and the native programs use it. In aula-narration, the first two would get the model that reads text. In aula-text-to-words, the text tool of aula-voice (another repository) would get the types of the contract and of the times, which it does not use.",
    whyThisBoundary:
      "It has the times that need no model: the estimate from the text, the sentences, and the start and the end of the sound in samples. What needs the readings of the words, the answer of a model or the speech of each sentence is in aula-narration.",
  },
  "crates/aula-site": {
    kind: "logic",
    whySeparate:
      "`pnpm install` runs its program to write the types that the page reads. In aula-runtime, the install would build V8 for this. The frontend server of aula-cloud takes from it which video a path shows, and the media types: in aula-runtime it would get V8 too, and in aula-check the scenes and the voice models. In aula-voices, the git + build server would get the pages of a site, which it does not make.",
    whyThisBoundary:
      "It decides the names, the content and the types of the files of a site. It does not write them on the disk: aula-runtime does this for a command, and the frontend server only needs the names and the types of files that exist.",
  },
  "crates/aula-sound": {
    kind: "logic",
    whySeparate:
      "The page mixes the music while a person watches, and the `aula` program mixes it for a file. In aula-runtime, the page could not use it. In aula-narration, the page would get the text model. In aula-timing, the engine would get an Opus encoder, but it makes no sound.",
    whyThisBoundary:
      "It has the music with the list of its tracks, the mix, the loudness, the rate, the speed and Opus. The page never calls the list, so its WebAssembly does not contain it. The voice comes as samples, so no model is in it.",
  },
  "crates/aula-stage": {
    kind: "logic",
    whySeparate:
      "It has about 3,400 lines. In aula-mobject, each change of how a chapter runs would compile the 16,300 lines of the shapes again. In aula-scene, each change of the scene file would compile the chapter run again.",
    whyThisBoundary:
      "It moves the shapes on the words of a chapter and checks the result. It gives each step to a `FrameSink` and does not know what keeps it. So the form of the scene file is in aula-scene.",
  },
  "crates/aula-text-to-words": {
    kind: "library",
    whySeparate:
      "The text model, the engine and the voice module of the page use it. In aula-voice-g2p, the engine and the page would get the text model. In aula-script, the text tool of aula-voice (another repository) would get the types of the contract and of the times: it builds aula-voice-g2p to make its texts as aula does.",
    whyThisBoundary:
      "It has the table of the forms that write a text as words, with the marks of a sentence. A text goes in, and words or errors come out, with no other crate. All that has a phoneme is in aula-voice-g2p, and the times of a sentence are in aula-script.",
  },
  "crates/aula-text-voice": {
    kind: "logic",
    whySeparate:
      "It is a WebAssembly module of its own, with the model that reads a text. In aula-browser-voice, each page that plays a video would download this model, and that page has the sounds from the build. As a module of aula-narration, the native programs would have the exports of a web page.",
    whyThisBoundary:
      "It has only the exports that a page calls to speak a text, and the JSON that they take. The reading of the text, the lexicon and the two models are in aula-narration, because the `aula` program and the speech servers use the same ones. The download of the files is in @beff/aula-voice, because it is the work of a browser.",
  },
  "crates/aula-timing": {
    kind: "logic",
    whySeparate:
      "The engine, the two modules of the page and the native programs use it. In aula-stage, the module that speaks in the page and the git + build server of aula-cloud would get the shapes and the fonts. In aula-script, each change of the tables that write numbers as words would compile the chapter run, the scene and the renderer again, about 13,000 lines. In aula-diagnostic, each change of the times of a chapter would compile the servers of aula-cloud again.",
    whyThisBoundary:
      "It has the text of a chapter and when each part of it happens, as plain data. How long a sentence is without a voice is in aula-script, and with a voice it is in aula-narration: the two need the words of a language, and the users of a time do not.",
  },
  "crates/aula-typescript": {
    kind: "library",
    whySeparate:
      "It is a writer of TypeScript, a library, and its users are logic and another library. As a module of aula-contract, aula-inertia cannot use it, because a library imports no logic. As a module of aula-inertia, aula-contract would get a web framework, and so would the WebAssembly modules of the page that use aula-contract.",
    whyThisBoundary:
      "It has the text of a file: its types, its constants and its imports. Which types a file has, and what its first comment says, are in the crate that writes the file. The declaration of a web app is in aula-inertia, because only its package reads it.",
  },
  "crates/aula-voice-g2p": {
    kind: "library",
    whySeparate:
      "The page speaks with aula-voice-tts and gets the phonemes from the build. In that crate, the page would get this second model too. In aula-narration, the text tool of aula-voice (another repository) would build the voice model and the music only to read a text.",
    whyThisBoundary:
      "It has the model from text to phonemes, with the step that prepares its text and the table of the phonemes of each language. The standard IPA of an author becomes these phonemes with the same table. The words that an author or a language list reads in another way are in aula-narration, because they need no model.",
  },
  "crates/aula-voice-tts": {
    kind: "library",
    whySeparate:
      "The voice module of the page and the native programs run it. In aula-narration, the page would get the text model and the rules of the readings. In aula-kernels, the module that draws in the page would get the voice model.",
    whyThisBoundary:
      "It has the model from phonemes to samples. The comparison of two speeches of one sentence is here too, because it uses the Fourier transform of the model. It opens no file and does not know which voice it is: a page downloads the weights, and a program reads them from its folder. The text model is not in it, because the page does not need one.",
  },
  "crates/aula-voices": {
    kind: "logic",
    whySeparate:
      "The two servers of aula-cloud show and check the names of the voices. In aula-narration, the frontend server would get the voice models. In aula-contract, the engine and the modules of the page would get the list of the voices and their files.",
    whyThisBoundary:
      "It has the names, the languages and the files of each voice, and the rules on them. It runs no model and reads no file, because the frontend server speaks no sentence.",
  },
  "crates/cached-dag": {
    kind: "library",
    whySeparate:
      "It has about 2,400 lines, and the `aula` program and the git + build server of aula-cloud use it. In aula-runtime, the server would get V8. In aula-narration, which both have, each change of how a word sounds would compile the queue, the locks and the cleaning again.",
    whyThisBoundary:
      "It has all that two pieces of work can compete for: the cores, the memory, the lock of a file and the space of a folder. The names and the limits of the folders are in aula-contract, because they are of aula, and this crate works for any program. What a piece of work does is in the crate that gives it.",
  },
  "packages/aula": {
    kind: "logic",
    whySeparate:
      "It is a published package: a video, a kit or a method imports it. In @beff/aula-cli, a person who writes a kit would have to install the whole `aula` program. That package also contains @beff/aula-method, which imports this API, so the two would need each other.",
    whyThisBoundary:
      "It has what the author of a video calls. A choice of how to make a video is in @beff/aula-method, because a project can choose another method. The functions that only a command calls need the classes of this API, so they are here too, in the entry `./commands`. npm does not have this entry, and the program does not give it to a video.",
  },
  "packages/aula-cli": {
    kind: "app",
    whySeparate:
      "It is a published package: it installs the `aula` program. In @beff/aula, each kit and method would install the program with the player and the native TypeScript, but they need only the types of the API.",
    whyThisBoundary:
      "It has the JavaScript that the program runs in V8, and the build of the package. It also has the helpers that start the program of a checkout and read its files: its own tests need them the most, and they are not in the npm package. The page of the player is a different bundle, for a browser, so its code is in @beff/aula-player and only its finished files are here.",
  },
  "packages/aula-contract": {
    kind: "logic",
    whySeparate:
      "The player and the web app of aula-cloud are two bundles that send messages to each other. In one of them, the other one would depend on a whole app. In aula-ui, the homepage would get the validators, but it exchanges no message. In aula-engine, the web app would depend on the engine, but it draws no video.",
    whyThisBoundary:
      "It has the types that the Rust crate of the same name writes at `pnpm install`, and the readers that refuse a wrong record. It also has `Either`, the type of a failure as a value, as an entry of its own: the web app and the packages of the engine all need it. The types of the engine are not here: aula-engine has them, because the web app of aula-cloud must not depend on the engine.",
  },
  "packages/aula-engine": {
    kind: "logic",
    whySeparate:
      "The player and the commands load the WebAssembly modules from it, and the player must not get the API of the chapters. In @beff/aula, each page that plays a video would depend on the names, the defaults and the options that only an author calls.",
    whyThisBoundary:
      "It has the modules that `pnpm install` builds from Rust, their types, and the code that loads and calls them. The names and the defaults that an author sees are in @beff/aula, because the player plays a video with no code of its author.",
  },
  "packages/aula-homepage": {
    kind: "app",
    whySeparate:
      "It is a site of its own, at the root of the website, with no player. In aula-ui, which it uses, each change of a text of the docs would run the browser tests of the player and of the web app in CI, because these two use aula-ui. In @beff/aula-player, it would do the same.",
    whyThisBoundary:
      "It has the texts, the pictures and the build of the homepage and of the docs pages. The colours and the mark are in aula-ui, because the player on the same website shows them too. The videos of the website are not here: `aula build` makes their pages.",
  },
  "packages/aula-method": {
    kind: "logic",
    whySeparate:
      "It is a published package that a project can choose or replace. In @beff/aula, each project would get its rules and skills, also a project with another method.",
    whyThisBoundary:
      "It has the skills, the rules and the theme of one way to make a video, and uses only the public API. A function that each method needs is in @beff/aula: another person can then write a method with the same means.",
  },
  "packages/aula-player": {
    kind: "app",
    whySeparate:
      "It is the page that plays a video, a bundle for the browser. In aula-ui, the web app of aula-cloud would get the player with its WebAssembly, but it only shows the player in a frame. In @beff/aula-cli, the code of the page would be in one package with code that runs in V8, which has no document and no window.",
    whyThisBoundary:
      "It has all that plays a saved video in a browser. It loads no project and runs no chapter: aula-project and @beff/aula do this in the commands, and the page then needs no code of the author.",
  },
  "packages/aula-project": {
    kind: "logic",
    whySeparate:
      "The `aula` program contains it, and the tests of the player and the golden frames load fixtures with it. @beff/aula-cli contains the finished player, so in that package the player and the commands would need each other. In @beff/aula, a video could import it: this would work in this repository and fail for a user, because npm does not have it. aula-engine is below @beff/aula, which it needs.",
    whyThisBoundary:
      "It loads the videos of a project and draws what is no chapter: a thumbnail and the text of a slide. To run a chapter is in @beff/aula. The steps of a command are in @beff/aula-cli, because only the program asks for them.",
  },
  "packages/aula-voice": {
    kind: "app",
    whySeparate:
      "It is a package for any web page, and the player is one of its users: a page that speaks a text and has no video must not get the player. As a folder of @beff/aula-player, its code can use a chapter, the time of a video or the player, and no check stops this. In aula-engine, each user of the engine would also have the code of a browser page: workers and an audio element.",
    whyThisBoundary:
      "It has the voice, its worker, the files that a page keeps, the step from a text to its speech, and the sound output. A place in a sound is a number of samples here. The chapters, the seek, the speed and the music are in @beff/aula-player, because a page with a voice and no video has none of them. The model is in the crate aula-voice-tts, because the native programs speak with it too.",
  },
  "packages/aula-ui": {
    kind: "app",
    whySeparate:
      "The player, the web app of aula-cloud and the homepage use it. In the player, the other two would depend on the engine. In the web app, each site of a user would depend on the pages of aula-cloud.",
    whyThisBoundary:
      "It has the stylesheet, the mark and the React parts that more than one of these pages shows, and what the builds of the pages do in the same way: the React Compiler, the hash in the name of a file and the licenses. A part gets its data from the page that shows it. So it needs no contract and no engine, which the homepage must not get.",
  },
};

/** The lines of aula-cloud, of its libraries, and of the tools that see aula and aula-cloud. */
export const AULA_CLOUD: Readonly<Record<string, Separate>> = {
  "crates/aula-cloud-bff": {
    kind: "app",
    whySeparate:
      "It is the frontend server of aula-cloud, and several copies of it can run. In one program with the git + build server, each copy would have the voice models and the builds, and a deploy of the builds would stop the videos.",
    whyThisBoundary:
      "It has all that a browser or an agent calls: the pages, the sign-in, MCP and the videos. It needs only Postgres and the bucket for a video. What needs the git repositories or a build is in aula-cloud-git-build, because only that server has the disk with them.",
  },
  "crates/aula-cloud-contract": {
    kind: "logic",
    whySeparate:
      "The two servers of aula-cloud use it, and `pnpm install` runs its program to write the types of the web app. In aula-cloud-store or in a server, the install would build the clients of Postgres and S3 for this.",
    whyThisBoundary:
      "It has the paths, the data and the rights of the pages and the actions, and its program prints them as TypeScript. The protocol, the router and the form of the declaration are in aula-inertia, because they are the same for any web app. The crate reads no row and has no handler: these need the database, and are in the store and in the servers.",
  },
  "crates/aula-cloud-git": {
    kind: "app",
    whySeparate:
      "It has about 1,950 lines, and aula-cloud-git-build has 5,600. In one crate, each change of the queue, of a build or of the speech would compile the code of git again too.",
    whyThisBoundary:
      "It has what reads and writes a repository, for a git client and for the server. Its caller gives it who pushes, the limit of a file, and each commit that was the newest one of a push, with its draft. The rows that follow a push are in aula-cloud-git-build, because they need the database: the tests of git then run with a folder and no database.",
  },
  "crates/aula-cloud-git-build": {
    kind: "app",
    whySeparate:
      "It is the git + build server of aula-cloud. One copy runs, on the disk with the git repositories, and only the frontend server reaches it. In one program with the frontend server, the code that browsers reach would also have the repositories, the builds and the voice models.",
    whyThisBoundary:
      "It has the work that needs the disk of the repositories or of the builds: git, the queue, the runner of a build, and the speech for them. The runner knows no database and no queue, so its tests need none. The pages and the sign-in are not here: a video and a page then work when this server does not answer.",
  },
  "crates/aula-cloud-rules": {
    kind: "logic",
    whySeparate:
      "The database code, the git server and the pages of aula-cloud use it. In aula-cloud-contract, each change of a page would compile the database code and the git server again, about 5,600 lines that know no page. In aula-cloud-store, `pnpm install` would build the clients of Postgres and S3 to write the types of the pages.",
    whyThisBoundary:
      "It has the values that a row, a check and a page must read in the same way, the decisions that two programs make, and the calls between the two servers, whose data are mostly these values. The git server needs the values of git, and it is below the servers. A decision of one program stays in that program. A row is in aula-cloud-store and the data of a page is in aula-cloud-contract, because a page needs no row and the database needs no page.",
  },
  "crates/aula-cloud-store": {
    kind: "app",
    whySeparate:
      "The two servers of aula-cloud read and write the same tables and the same bucket. In one of the servers, the other one could not use it. In aula-cloud-contract, each `pnpm install` would build the clients of Postgres and S3 only to write TypeScript types.",
    whyThisBoundary:
      "It has the rows, the files of the bucket and the settings that both servers read. A query that only one server makes can stay in that server. The data of a page is not here, because aula-cloud-contract writes it as TypeScript with no database.",
  },
  "crates/aula-inertia": {
    kind: "library",
    whySeparate:
      "It is a web framework, a library, and its users are logic and apps. As a module of aula-cloud-contract, its code can use a draft or a role of aula-cloud, and the compiler does not stop this.",
    whyThisBoundary:
      "It has the form of a page, of an action and of their table, the protocol of Inertia, and the writer of the declaration for the browser, because its package reads this declaration. The pages, their types and who can open them are in aula-cloud-contract and in the frontend server, because another web app has other ones.",
  },
  "packages/aula-cloud-client": {
    kind: "app",
    whySeparate:
      "It is the web app of aula-cloud, a bundle of its own in the image of the server. In @beff/aula-player or in aula-ui, the player of each user would depend on the pages of aula-cloud.",
    whyThisBoundary:
      "It has the pages that the server of aula-cloud shows. It shows the player in a frame and draws no video, so it has no engine and no WebAssembly. The parts that the player also shows are in aula-ui, and the links and the actions of any web app are in aula-inertia.",
  },
  "packages/aula-inertia": {
    kind: "library",
    whySeparate:
      "It is a web framework, a library, and its user is an app. As a folder of aula-cloud-client, its code can import a page or a text of aula-cloud, and no check stops this.",
    whyThisBoundary:
      "It has the declaration of the pages and the actions of a web app, their links, the React parts that follow a link and send an action, and the check that loads a new version of the web app in full. A part with a look is in aula-ui or in the web app, because another web app has another look.",
  },
  "packages/aula-storybook": {
    kind: "app",
    whySeparate:
      "It is a bundle of its own. It shows the player and the web app of aula-cloud, with real videos. In aula-cloud-client, the web app would depend on the player and on the `aula` program, so each change of these would run the browser tests of the web app in CI. In @beff/aula-player, the player would depend on the pages of aula-cloud.",
    whyThisBoundary:
      "It has the stories, their data and their small videos. A part that a story shows is in the package that ships it, so a story shows the real part. The browser tests of the web app use the data of the stories, so the two show the same organization.",
  },
  "packages/dev-scripts": {
    kind: "app",
    whySeparate:
      "Its checks and benchmarks import almost each other package. In one of these packages, the packages would need each other, and `pnpm install` could not build them in order. The first job of CI also installs only the npm packages of this folder, to find quickly which jobs must run.",
    whyThisBoundary:
      "It has the scripts and the checks that are about the whole repository. The build of one package is in that package, because `pnpm install` runs it before this package is ready.",
  },
  "packages/web-tests": {
    kind: "app",
    whySeparate:
      "It is the program of the browser tests, for Playwright. The tests need the player, the web app of aula-cloud, the `aula` program and the stories. In one of these packages, the packages would need each other. In dev-scripts, each change of one test would run all the jobs of CI: here it runs only the group of the test.",
    whyThisBoundary:
      "It has the tests that need a real browser, and the servers and the sites for them. A test that needs no browser is in the package that it tests, because it then needs no site and no server.",
  },
};

/** The lines of the crates and the packages. */
export const SEPARATE: Readonly<Record<string, Separate>> = {
  ...AULA,
  ...AULA_CLOUD,
};
