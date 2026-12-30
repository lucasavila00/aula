// The crates and the workspace packages that must be separate, each with the reason. One of these must be true:
// 1. It is a program, a WebAssembly module, a bundle or a published package.
// 2. Two programs or modules need it, and one of them must not get the rest.
// 3. `pnpm install` runs it to write TypeScript types, and its other home would build V8.
// 4. It has about 2,000 lines or more, and in one crate with its neighbour a small change would compile all of both
//    again.
// A line goes in only when both of its texts are true and concrete: they name the programs or the modules, and what goes
// wrong in one crate. "Another job" and "it was always so" are no reasons. A crate or a package with no such reason has
// no line: it moves into another one. The boundary test (test/boundary.test.ts) fails on a line whose folder does not exist. A name is a
// folder, as in imports.ts, which says what each one can use.

/** Why one crate or package is separate. */
type Separate = {
  /** Why it cannot be a module of a crate or package that uses it, or that it uses. */
  whySeparate: string;
  /** Why the boundary is at this place: what is in it, what is not, and why. */
  whyThisBoundary: string;
};

/** The lines of the crates and the packages. */
export const SEPARATE: Readonly<Record<string, Separate>> = {
  "crates/aula-browser-voice": {
    whySeparate:
      "It is a WebAssembly module of its own. A page loads it only when a voice speaks in the browser. In the module of aula-sampler, each page that plays a video would download the voice model too, also with a voice that the build saved.",
    whyThisBoundary:
      "It has only the exports that the page calls to speak a sentence. The model is in aula-voice-tts, because the native programs speak with it too. How a word sounds is not here: the build saves the phonemes, so the page does not download a second model for them.",
  },
  "crates/aula-check": {
    whySeparate:
      "`pnpm install` runs its program `check-types` to write TypeScript types. In aula-runtime, its only user, the install would build V8 for this. In aula-narration, the git + build server of aula-cloud would get the code of the scenes and the shapes, which it does not use.",
    whyThisBoundary:
      "It has the model of a check and the texts that the commands print from it. It gets the results of the steps as values. To run the steps, read the files and start JavaScript is the work of aula-runtime, because this work needs V8.",
  },
  "crates/aula-cli": {
    whySeparate:
      "It is the `aula` program. Its build puts the finished JavaScript of a release in the program, and also the hash of the commit. So it compiles again after each change of that JavaScript and after each commit, and it does not compile before `pnpm build:bare`. In one crate with aula-runtime, all the code of the commands would have these two problems.",
    whyThisBoundary:
      "It has what needs the files of the release or the process itself: the start, the terminal, the sandbox and the installation. The work of a command is in aula-runtime, whose Rust tests then run with no JavaScript of a release.",
  },
  "crates/aula-cloud-bff": {
    whySeparate:
      "It is the frontend server of aula-cloud, and several copies of it can run. In one program with the git + build server, each copy would have the voice models and the builds, and a deploy of the builds would stop the videos.",
    whyThisBoundary:
      "It has all that a browser or an agent calls: the pages, the sign-in, MCP and the videos. It needs only Postgres and the bucket for a video. What needs the git repositories or a build is in aula-cloud-git-build, because only that server has the disk with them.",
  },
  "crates/aula-cloud-contract": {
    whySeparate:
      "The two servers of aula-cloud use it, and `pnpm install` runs its program to write the types of the web app. In aula-cloud-store or in a server, the install would build the clients of Postgres and S3 for this.",
    whyThisBoundary:
      "It has the paths, the data and the rights of the pages and the actions. It reads no row and answers no request: this code needs the database, and is in the store and in the servers.",
  },
  "crates/aula-cloud-git-build": {
    whySeparate:
      "It is the git + build server of aula-cloud. One copy runs, on the disk with the git repositories, and only the frontend server reaches it. In one program with the frontend server, the code that browsers reach would also have the repositories, the builds and the voice models.",
    whyThisBoundary:
      "It has the work that needs the disk of the repositories or of the builds: git, the queue, the builds and the speech for them. The pages and the sign-in are not here: a video and a page then work when this server does not answer.",
  },
  "crates/aula-cloud-store": {
    whySeparate:
      "The two servers of aula-cloud read and write the same tables and the same bucket. In one of the servers, the other one could not use it. In aula-cloud-contract, each `pnpm install` would build the clients of Postgres and S3 only to write TypeScript types.",
    whyThisBoundary:
      "It has the rows, the files of the bucket and the settings that both servers read. A query that only one server makes can stay in that server. The data of a page is not here, because aula-cloud-contract writes it as TypeScript with no database.",
  },
  "crates/aula-contract": {
    whySeparate:
      "The `aula` program, the two servers of aula-cloud and the three WebAssembly modules use its types. In any larger crate, a module of the page would get code that only a program needs, for example the voice models or the rules of a site. `pnpm install` also runs its program to write the types for TypeScript.",
    whyThisBoundary:
      "It has the form of `aula.json` and of the records that aula and a host of its videos exchange, with the small values in them, such as the languages. It also has the data that a command puts in a page, and the code that writes Rust types as TypeScript, because each crate with such types uses this one. It opens no file and makes no record: the crate that does this work is only in the programs that need it.",
  },
  "crates/aula-engine": {
    whySeparate:
      "It is the WebAssembly module that the code of a chapter calls. This code can come from other people, and the module keeps a crash or too much memory inside. In aula-runtime, it would be native code with no such layer. In a crate that it uses, the page would get the whole API of the chapters.",
    whyThisBoundary:
      "It has the functions of its WIT file, and changes their values to those of the Rust crates. The shapes and the scene are not in it, because the page draws a saved scene with the same code, and the page has no engine.",
  },
  "crates/aula-kernels": {
    whySeparate:
      "The two models and the music use it. In aula-voice-tts, the module that draws and mixes in the page would get the voice model. In aula-sound, the text tool of aula-voice (another repository, which builds aula-voice-g2p) would get the music and an Opus encoder.",
    whyThisBoundary:
      "It has the loops on slices of numbers, the filters and the reader of a weight file. The layers of one model and the notes of the music are not here, because only one user needs each of them. An allocator that counts is in it only for tests, because the two models have such a test.",
  },
  "crates/aula-media": {
    whySeparate:
      "The engine, the page, the `aula` program and the two servers of aula-cloud use it. In aula-sound, the engine would get an Opus encoder. In aula-contract, which almost each crate uses, a change of how a file is read would compile almost all of aula again.",
    whyThisBoundary:
      "It reads the first bytes of a picture or a clip, and reads and writes WAV. It does not make the pixels of a picture: this needs the decoders of aula-texture, which the servers must not get.",
  },
  "crates/aula-narration": {
    whySeparate:
      "The `aula` program and the git + build server of aula-cloud use it. In aula-runtime, that server would get V8, and `pnpm install` would build V8 to write its types. In aula-script, the engine and the voice module of the page would get the model that reads text.",
    whyThisBoundary:
      "It has what turns the text of a chapter into the input of a voice, runs the models of aula, and finds the words in the speech. The times that need no voice are in aula-script, because the engine and the page need them and have no text model.",
  },
  "crates/aula-render": {
    whySeparate:
      "Only native programs draw with it. In the crates of the scene, the engine and the sampler of the page would get its CPU renderer, vello_cpu, but the page draws on a canvas. In aula-runtime, the benchmark of the drawing would build V8.",
    whyThisBoundary:
      "It turns the drawing commands of a frame into pixels and PNG files. To read a scene and find these commands is not in it, because the page needs that part too. To give the frames to ffmpeg is the work of aula-runtime.",
  },
  "crates/aula-runtime": {
    whySeparate:
      "aula-cli contains the finished JavaScript of a release, and compiles again after each change of it and after each commit. In aula-cli, this crate would do the same, and its Rust tests would need a finished release. In a crate that it uses, the servers of aula-cloud would get V8.",
    whyThisBoundary:
      "It has the command line, V8 and all that a command does with files, the network and other programs. The calculations that a server, the page or the engine also needs are in other crates, because none of these three can have V8.",
  },
  "crates/aula-sampler": {
    whySeparate:
      "It is a WebAssembly module of its own: each page that plays a video loads it. In aula-engine, the page would download the whole API of the chapters. With aula-browser-voice, it would also download the voice model when no voice speaks in the browser.",
    whyThisBoundary:
      "It has the exports that give the page the drawing and the sound of a saved video at a time. It runs no chapter and speaks no sentence, because the page can play a saved video with neither.",
  },
  "crates/aula-script": {
    whySeparate:
      "The engine, the voice module of the page and the native programs use it. In aula-narration, the first two would get the model that reads text. In aula-spoken, the text tool of aula-voice (another repository) would get the types of the contract and of the times, which it does not use.",
    whyThisBoundary:
      "It has the times that need no model: the estimate from the text, the sentences, and the start and the end of the sound in samples. What needs the readings of the words or the answer of a model is in aula-narration.",
  },
  "crates/aula-site": {
    whySeparate:
      "`pnpm install` runs its program to write the types that the page reads. In aula-runtime, the install would build V8 for this. The frontend server of aula-cloud takes the folders of the pages and the media types from it, and would get V8 too. In aula-voices, the git + build server would get the pages of a site, which it does not make.",
    whyThisBoundary:
      "It decides the names, the content and the types of the files of a site. It does not write them on the disk: aula-runtime does this for a command, and the frontend server only needs the names and the types of files that exist.",
  },
  "crates/aula-sound": {
    whySeparate:
      "The page mixes the music while a person watches, and the `aula` program mixes it for a file. In aula-runtime, the page could not use it. In aula-narration, the page would get the text model. In aula-timing, the engine would get an Opus encoder, but it makes no sound.",
    whyThisBoundary:
      "It has the music with the list of its tracks, the mix, the loudness, the rate and Opus. The page never calls the list, so its WebAssembly does not contain it. The voice comes as samples, so no model is in it.",
  },
  "crates/aula-spoken": {
    whySeparate:
      "The text model, the engine and the voice module of the page use it. In aula-voice-g2p, the engine and the page would get the text model. In aula-script, the text tool of aula-voice (another repository) would get the types of the contract and of the times: it builds aula-voice-g2p to make its texts as aula does.",
    whyThisBoundary:
      "It has the rules and the tables that write a text as words, with the marks of a sentence. Text goes in and text comes out, with no other crate. The phonemes that a model finds are in aula-voice-g2p, and the times of a sentence are in aula-script.",
  },
  "crates/aula-voice-g2p": {
    whySeparate:
      "The page speaks with aula-voice-tts and gets the phonemes from the build. In that crate, the page would get this second model too. In aula-narration, the text tool of aula-voice (another repository) would build the voice model and the music only to read a text.",
    whyThisBoundary:
      "It has the model from text to phonemes, with the step that prepares its text. The words that an author or a language list reads in another way are in aula-narration, because they need no model.",
  },
  "crates/aula-voice-tts": {
    whySeparate:
      "The voice module of the page and the native programs run it. In aula-narration, the page would get the text model and the rules of the readings. In aula-kernels, the module that draws in the page would get the voice model.",
    whyThisBoundary:
      "It has the model from phonemes to samples. It opens no file and does not know which voice it is: a page downloads the weights, and a program reads them from its folder. The text model is not in it, because the page does not need one.",
  },
  "crates/aula-voices": {
    whySeparate:
      "The two servers of aula-cloud show and check the names of the voices. In aula-narration, the frontend server would get the voice models. In aula-contract, the engine and the modules of the page would get the list of the voices and their files.",
    whyThisBoundary:
      "It has the names, the languages and the files of each voice, and the rules on them. It runs no model and reads no file, because the frontend server speaks no sentence.",
  },
  "packages/aula": {
    whySeparate:
      "It is a published package: a video, a kit or a method imports it. In @beff/aula-cli, a person who writes a kit would have to install the whole `aula` program. That package also contains @beff/aula-method, which imports this API, so the two would need each other.",
    whyThisBoundary:
      "It has what the author of a video calls. A choice of how to make a video is in @beff/aula-method, because a project can choose another method. The entries that only aula's own code uses are in aula-engine, because npm does not have them.",
  },
  "packages/aula-cli": {
    whySeparate:
      "It is a published package: it installs the `aula` program. In @beff/aula, each kit and method would install the program with the player and the native TypeScript, but they need only the types of the API.",
    whyThisBoundary:
      "It has the JavaScript that the program runs in V8, and the build of the package. The page of the player is a different bundle, for a browser, so its code is in @beff/aula-player and only its finished files are here.",
  },
  "packages/aula-cloud-client": {
    whySeparate:
      "It is the web app of aula-cloud, a bundle of its own in the image of the server. In @beff/aula-player or in aula-ui, the player of each user would depend on the pages of aula-cloud.",
    whyThisBoundary:
      "It has the pages that the server of aula-cloud shows. It shows the player in a frame and draws no video, so it has no engine and no WebAssembly. The parts that the player also shows are in aula-ui.",
  },
  "packages/aula-contract": {
    whySeparate:
      "The player and the web app of aula-cloud are two bundles that send messages to each other. In one of them, the other one would depend on a whole app. In aula-ui, the homepage would get the validators, but it exchanges no message. In aula-engine, the web app would depend on the engine, but it draws no video.",
    whyThisBoundary:
      "It has the types that two Rust crates write at `pnpm install`, and the readers that refuse a wrong record. It also has `Either`, the type of a failure as a value, as an entry of its own: the web app and the packages of the engine all need it. The types of the engine are not here: aula-engine has them, because the web app of aula-cloud must not depend on the engine.",
  },
  "packages/aula-engine": {
    whySeparate:
      "The player and the commands load the WebAssembly modules from it, and the player must not get the API of the chapters. In @beff/aula, the fixtures could also import these private entries: they would work in this repository and fail for a user, because the npm package does not have them.",
    whyThisBoundary:
      "It has the modules that `pnpm install` builds from Rust, their types, and the code that loads and calls them. The names and the defaults that an author sees are in @beff/aula, because the player plays a video with no code of its author.",
  },
  "packages/aula-method": {
    whySeparate:
      "It is a published package that a project can choose or replace. In @beff/aula, each project would get its rules and skills, also a project with another method.",
    whyThisBoundary:
      "It has the skills, the rules and the theme of one way to make a video, and uses only the public API. A function that each method needs is in @beff/aula: another person can then write a method with the same means.",
  },
  "packages/aula-player": {
    whySeparate:
      "It is the page that plays a video, a bundle for the browser. In aula-ui, the web app of aula-cloud would get the player with its WebAssembly, but it only shows the player in a frame. In @beff/aula-cli, the code of the page would be in one package with code that runs in V8, which has no document and no window.",
    whyThisBoundary:
      "It has all that plays a saved video in a browser. It loads no project and runs no chapter: aula-project and @beff/aula do this in the commands, and the page then needs no code of the author.",
  },
  "packages/aula-ui": {
    whySeparate:
      "The player, the web app of aula-cloud and the homepage use it. In the player, the other two would depend on the engine. In the web app, each site of a user would depend on the pages of aula-cloud.",
    whyThisBoundary:
      "It has the stylesheet, the mark and the React parts that more than one of these pages shows. A part gets its data from the page that shows it. So it needs no contract and no engine, which the homepage must not get.",
  },
  "packages/dev-scripts": {
    whySeparate:
      "Its checks and benchmarks import almost each other package. In one of these packages, the packages would need each other, and `pnpm install` could not build them in order. The first job of CI also installs only the npm packages of this folder, to find quickly which jobs must run.",
    whyThisBoundary:
      "It has the scripts and the checks that are about the whole repository. The build of one package is in that package, because `pnpm install` runs it before this package is ready.",
  },
};
