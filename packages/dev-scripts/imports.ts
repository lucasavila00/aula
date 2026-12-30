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
  "crates/aula-browser-voice": {
    why: "It is the voice in the browser: the model of aula-voice-tts as a WebAssembly module for the page. The page has the times of the video before the voice speaks, so each sentence must have exactly the samples of its place: aula-script cuts the sound of the model as the build does, and aula-sound changes it to the rate of the video, which aula-timing has. It gets the phonemes from the build, so it needs no text model.",
    imports: ["crates/aula-script", "crates/aula-sound", "crates/aula-timing", "crates/aula-voice-tts"],
  },
  "crates/aula-caption": {
    why: "It makes the captions of a video and draws them. The text of a chapter and the time of each word are in aula-timing. A caption ends where a sentence ends, and the voice pauses there too: aula-script has the one rule for the end of a sentence, so the text and the sound change together. A line ends best after a comma or a colon, and aula-spoken has the one list of these marks. A line also depends on the language of the video, because each language has its own small words that must not end a line. aula-contract has the languages, and the sizes and the colours that the viewer chooses in the player. A caption is letters in a rounded box, so it takes the font and the outlines from aula-mobject, and writes the draw commands of aula-scene: the code that paints a frame then paints the caption too.",
    imports: [
      "crates/aula-contract",
      "crates/aula-mobject",
      "crates/aula-scene",
      "crates/aula-script",
      "crates/aula-spoken",
      "crates/aula-timing",
    ],
  },
  "crates/aula-cdn": {
    why: "It is the list of the files on aula's host, with the URL of each file and the tool that uploads and checks them. A file is only a key, a size and a hash here. The crates that know what a voice or a stem is look up their files in this list, so the list must not know them. The record of a video names its music files for the player, so aula-contract has the form of a file on the host, and this crate makes the URL from that form.",
    imports: ["crates/aula-contract"],
  },
  "crates/aula-check": {
    why: "It is the model of a check: each item of a video, with its times, its pace and the problems on it. Every command that checks a video prints this model. aula-narration reads the text of the chapters and finds the words with an unclear reading. aula-script says which text is a heading, and aula-timing has the times and the pace. A problem is a report of aula-diagnostic, and it names a file from the folder of the command: aula-project-rules makes this path. A build also keeps the model as a snapshot, so that a person can see what changed between two builds. The snapshot has the form of aula-contract, because a host of the videos reads it. It has a hash of the picture of each chapter: aula-scene reads the saved scene, and aula-mobject has the length of the table of a rate function in it. The rules and the steps in JavaScript get and give parts of the model, so it writes their types with aula-typescript.",
    imports: [
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-mobject",
      "crates/aula-narration",
      "crates/aula-project-rules",
      "crates/aula-scene",
      "crates/aula-script",
      "crates/aula-timing",
      "crates/aula-typescript",
    ],
  },
  "crates/aula-cli": {
    why: "It is the `aula` program: it gives aula-runtime the terminal, the environment and the files, with the files of its release in it. aula-command reads the command line. A command that runs the code of a video goes to a daemon, in the messages of aula-daemon-contract, so that each command runs in the same way. The same program is that daemon too, and its limits and the settings of the computer are in aula-daemon. A command in the process of the program itself must know the cores and the memory, and aula-machine asks the system for them. `aula install` and `aula player` get a folder from the command line, and aula-project-rules makes its path absolute. A step that fails is a report of aula-diagnostic, as each other problem that aula prints.",
    imports: [
      "crates/aula-command",
      "crates/aula-daemon",
      "crates/aula-daemon-contract",
      "crates/aula-diagnostic",
      "crates/aula-machine",
      "crates/aula-project-rules",
      "crates/aula-runtime",
    ],
  },
  "crates/aula-cloud-bff": {
    why: "It is the one server of aula-cloud that a browser, git and an agent reach: it checks who asks, and answers. aula-cloud-contract has its pages, its actions and their paths, and aula-inertia sends them to the browser. The rows and the files are those of aula-cloud-store, which the other server uses too. A right, a role or a state is a value of aula-cloud-values, and a commit is one of aula-cloud-git-values. Only the other server has the repositories and makes speech, and aula-cloud-s2s-contract has the calls to it. A video starts with the record that its build wrote, and a request for speech has the form of any speech server: aula-contract has these forms. The server also serves the files of a built site, and aula-site knows the folder of each page of a video and the media type of each file. It is a mirror of aula's host: aula-cdn says which files the host has, and that a file with a hash in its name never changes. An agent asks which voices it can use, and a voice of aula costs nothing: aula-voices knows these voices. A failed request goes to the log with its causes, as aula-diagnostic writes them. The tests start the real other server (aula-cloud-git-build), because most pages show what it did. They push as git does (aula-git-server), compare an error with the text of the build (aula-cloud-build), and give the builds the limits of their folders (aula-results).",
    imports: [
      "crates/aula-cdn",
      "crates/aula-cloud-contract",
      "crates/aula-cloud-git-values",
      "crates/aula-cloud-s2s-contract",
      "crates/aula-cloud-store",
      "crates/aula-cloud-values",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-inertia",
      "crates/aula-site",
      "crates/aula-voices",
    ],
    tests: ["crates/aula-cloud-build", "crates/aula-cloud-git-build", "crates/aula-git-server", "crates/aula-results"],
  },
  "crates/aula-cloud-build": {
    why: "It makes the site of a commit: it installs the packages of the project, runs the `aula` program of the version that the project pins, and reads what the program wrote. That result has its form in aula-contract. It keeps the packages in a folder that the build server also cleans, so the two take its name from aula-results. Two builds can need the same package at the same moment, and cached-dag makes a kept file one time for the two. The runner itself downloads from npm. When a connection fails, the build has this problem as its error, and a person must see the cause (for example a refused connection), so aula-diagnostic writes the error with its causes, as in each other part of aula.",
    imports: ["crates/aula-contract", "crates/aula-diagnostic", "crates/aula-results", "crates/cached-dag"],
  },
  "crates/aula-cloud-contract": {
    why: "It declares each page and each action of the web app of aula-cloud, for the server and for the browser. aula-inertia gives the form of a route, and aula-typescript writes the types for the browser. The pages show results of a build and start the player, and aula-contract has the types of these: a second form here could differ from what aula writes. The pages of the drafts and of the code show the commits and the changed files of a project, and aula-cloud-git-values has the types of these. A page also shows the state of a run or the role of a person, and a route names the right that it needs. The servers decide with the same values, so they are in aula-cloud-values.",
    imports: [
      "crates/aula-cloud-git-values",
      "crates/aula-cloud-values",
      "crates/aula-contract",
      "crates/aula-inertia",
      "crates/aula-typescript",
    ],
  },
  "crates/aula-cloud-git-build": {
    why: "It is the server that keeps the repositories of aula-cloud and makes the builds. aula-git-server answers git, and aula-cloud-build makes one site. Only the frontend server reaches it, and aula-cloud-s2s-contract has the calls. The two servers share the rows and the bucket of aula-cloud-store: the values in a row are those of aula-cloud-values, and the commits are those of aula-cloud-git-values. After a push, git shows the link of the page where a person reviews the draft. The paths of the pages are only in aula-cloud-contract, so the link stays correct when a path changes. A build leaves a report, a site and play files, and aula-contract has their forms. A video with the link id of another project is an error with a new link id to write, and aula-project-rules makes that text. It is also the speech server of the builds. aula-voices says which voices are of aula and which ones a paid server has. For a voice of aula, aula-narration makes the sentence from the text of the request, aula-speech speaks it, and aula-cdn has the form of the model files that this server downloads first. The sentences run beside the builds on one computer: aula-machine gives the cores and the memory, and cached-dag gives each sentence its turn and keeps its file. The person who installs it sets the limits of the kept files, and aula-results has their form. An error in the log has its causes, which aula-diagnostic writes.",
    imports: [
      "crates/aula-cdn",
      "crates/aula-cloud-build",
      "crates/aula-cloud-contract",
      "crates/aula-cloud-git-values",
      "crates/aula-cloud-s2s-contract",
      "crates/aula-cloud-store",
      "crates/aula-cloud-values",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-git-server",
      "crates/aula-machine",
      "crates/aula-narration",
      "crates/aula-project-rules",
      "crates/aula-results",
      "crates/aula-speech",
      "crates/aula-voices",
      "crates/cached-dag",
    ],
  },
  "crates/aula-cloud-git-values": {
    why: "It has the values of git that the parts of aula-cloud give to each other: the ids, the commits, the versions, and the files with their changes. The git server, the store, the two servers and the web pages all use them, so it must know none of these, and it does not run git.",
    imports: [],
  },
  "crates/aula-cloud-s2s-contract": {
    why: "It has the calls of the frontend server of aula-cloud to its git + build server. Most calls ask what a repository has, so their data are the values of aula-cloud-git-values. The other call asks for speech: the git + build server gives the request to a speech server, and gives its answer back with the cost. aula-contract has the contract of a speech server, so the words, the cost and its header come from there.",
    imports: ["crates/aula-cloud-git-values", "crates/aula-contract"],
  },
  "crates/aula-cloud-store": {
    why: "It has the tables and the bucket of aula-cloud, for its two servers. A row has a state, a role or a visibility, and aula-cloud-values has these closed lists. A row also names a commit, and aula-cloud-git-values has the ids that are valid. The files in the bucket are what a build wrote, so their forms are those of aula-contract. The two config files have comments, which the reader of aula-contract permits. A download has a title for a person, with the name of its voice, and the activity keeps this title: aula-voices has the names. A server waits for the database and writes in its log why, and aula-diagnostic writes an error with its causes. It must not know the web pages or their paths: a page can then change, and the database does not.",
    imports: [
      "crates/aula-cloud-git-values",
      "crates/aula-cloud-values",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-voices",
    ],
  },
  "crates/aula-cloud-values": {
    why: "It has the closed lists of aula-cloud: the states, the roles with their rights, and the names of the settings. The store writes them, the two servers decide with them, and the web pages show them. So it is below all of these and can use none of them, and a role has one meaning in the database, in a check and on a page.",
    imports: [],
  },
  "crates/aula-command": {
    why: "It turns the arguments of `aula` into a command, and does no I/O. A wrong argument is a problem that a person or an agent must correct, so it is a report of aula-diagnostic, as each other problem that aula finds. It must not use the crates that run a command: a client can then read a command line without the runtime.",
    imports: ["crates/aula-diagnostic"],
  },
  "crates/aula-contract": {
    why: "It has the records that aula and a host of its videos exchange, and the form of `aula.json`. A build record has the problems that the build found, and a wrong `aula.json` is such a problem, so it needs the one form of a problem (aula-diagnostic). The player and the web pages read the records in TypeScript, so it writes its types with aula-typescript.",
    imports: ["crates/aula-diagnostic", "crates/aula-typescript"],
  },
  "crates/aula-daemon": {
    why: "It is the process that stays open, and runs each command for its client. aula-daemon-contract has their messages, and aula-command the command in them. aula-runtime runs the command, and says which files and which address the code of a stranger can use. All the commands share one computer, so it asks aula-machine for the cores and the memory. It lives longer than a command, so it also cleans the kept results: aula-results knows their folders, and cached-dag removes the old ones. It reads the settings of the computer, and aula-contract has the form of a settings file.",
    imports: [
      "crates/aula-command",
      "crates/aula-contract",
      "crates/aula-daemon-contract",
      "crates/aula-machine",
      "crates/aula-results",
      "crates/aula-runtime",
      "crates/cached-dag",
    ],
  },
  "crates/aula-daemon-contract": {
    why: "It has the messages between the `aula` command and its background process. The main message is the command to run, and aula-command has its type: the client reads the command line one time, and the background process does not read it again. It must not use the runtime, because the client only sends and prints.",
    imports: ["crates/aula-command"],
  },
  "crates/aula-diagnostic": {
    why: "It is the one form in which aula reports a problem. Each part of aula can find a problem, so each part must be able to use this crate, and it can use none of them.",
    imports: [],
  },
  "crates/aula-engine": {
    why: "It is the one door between the code of a chapter, which is JavaScript, and the Rust of aula: each call of the API comes here, and goes to the crate that does the work. aula-mobject has the shapes and the animations, aula-stage runs the chapter, and aula-scene records it. aula-script estimates the narration before a voice speaks, in a language of aula-contract, and aula-timing has the text and the times. aula-caption makes the captions, and the texts of the slides break into lines in the same way. aula-media and aula-texture say if a picture file is good at the call that names it, and aula-diagnostic reports each problem at its line.",
    imports: [
      "crates/aula-caption",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-media",
      "crates/aula-mobject",
      "crates/aula-scene",
      "crates/aula-script",
      "crates/aula-stage",
      "crates/aula-texture",
      "crates/aula-timing",
    ],
  },
  "crates/aula-export": {
    why: "It plans the MP4 file of a video: what each frame shows, and the arguments of each ffmpeg. It starts from the times that a build saved, in the form of aula-contract, and makes the timeline of aula-timing from them. A person chooses with an option if the captions are a track, a file or a part of the picture, and aula-command has this option. aula-caption makes the text of the captions and draws them. A track of captions has a code for its language, which is in the table of the languages of aula-voices. A clip must stay out of the band of the notice, and aula-mobject has the size of the frame and of this band. The output path starts at the folder of the command: aula-project-rules makes it absolute, and a path that is not of an MP4 file is a problem of aula-diagnostic. It draws no scene and runs no chapter.",
    imports: [
      "crates/aula-caption",
      "crates/aula-command",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-mobject",
      "crates/aula-project-rules",
      "crates/aula-timing",
      "crates/aula-voices",
    ],
  },
  "crates/aula-git-server": {
    why: "It keeps the repositories of aula-cloud: it answers git clients, checks each push, publishes a draft, and reads the commits and the files. What it reads and writes are the values of aula-cloud-git-values. The requests of the git clients come through the frontend server, and aula-cloud-s2s-contract says which paths these have and which headers name the person. It must not know the store, the web pages or the settings: the server that uses it gives it the limit of a file and the drafts.",
    imports: ["crates/aula-cloud-git-values", "crates/aula-cloud-s2s-contract"],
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
  "crates/aula-music-library": {
    why: "It is the list of the tracks of aula's music, with the file of each instrument. The files are on aula's host: a hash that is not in the list of aula-cdn does not compile. The player gets the files of a video from its record, so aula-contract has their form. An instrument must have the rate and the length of its track: aula-sound has these numbers, because the mix needs them too, and aula-media reads the file. The mix gets samples and also runs in the page, so aula-sound must not know the files, and this list is a crate of its own. A test checks that each model and each instrument on aula's host has a user, and aula-voices names the models.",
    imports: ["crates/aula-cdn", "crates/aula-contract", "crates/aula-media", "crates/aula-sound"],
    tests: ["crates/aula-voices"],
  },
  "crates/aula-narration": {
    why: "It has all that is between the text of a chapter and its speech: how each word sounds, what a voice gets for a sentence, and when each word starts in the speech. aula-timing has the text and the form of these times. aula-script cuts the text into sentences and the sound at its silence, and gives the pauses. aula-spoken writes a number as words and reads the IPA of an author. aula-voice-g2p and aula-voice-tts are the two models: this crate makes their input and reads their answer, so it needs their forms, and the caller runs them. aula-voices has the limit of a sentence, and the voice whose version is in the name of a stored speech. A speech server gives a WAV file, and aula-media reads it. Its sound can have another rate, and the mix must know how loud each speech is: aula-sound does the two. The languages, a sentence and the start of a stored speech are in aula-contract, because a speech server and the player use them too. A word that aula cannot read is a problem at its line (aula-diagnostic). The loaded project is in JavaScript and gives the text, so aula-typescript writes the types. The tests speak with the real models from aula's host (aula-cdn), and mix the speech with the tracks of aula-music-library.",
    imports: [
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-media",
      "crates/aula-script",
      "crates/aula-sound",
      "crates/aula-spoken",
      "crates/aula-timing",
      "crates/aula-typescript",
      "crates/aula-voice-g2p",
      "crates/aula-voice-tts",
      "crates/aula-voices",
    ],
    tests: ["crates/aula-cdn", "crates/aula-music-library"],
  },
  "crates/aula-project-rules": {
    why: "It says what is right in a project: the fields of its `aula.json`, the link id of each video, and the files that its code can import. aula-contract has the form of `aula.json`, because a host of the videos reads this file too. A mistake is a problem at its line, so it is a report of aula-diagnostic. The code can import a picture, a clip or a font, and aula-media knows these files by their names. The JavaScript that loads the project gets the list of its modules, so aula-typescript writes the type of this list. Each command on a project needs these rules, also one that makes no site, no sound and no picture, so it knows none of these.",
    imports: ["crates/aula-contract", "crates/aula-diagnostic", "crates/aula-media", "crates/aula-typescript"],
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
  "crates/aula-runtime": {
    why: "It runs each command of `aula`: it reads the files, starts the code of the project in V8, downloads, and writes the result. The rules and the calculations are in other crates, and it gives each its input, so it uses many. aula-command has the command. aula-project-rules says what is right in the project, and aula-contract has the form of `aula.json` and of the records that a build writes. aula-diagnostic is the form of each problem that a command prints. aula-narration makes the script of each chapter, aula-voices says which voice speaks it, and aula-speech speaks it. aula-timing has the times that come from the speech. aula-check makes the model that `aula check` prints. aula-scene packs the scene of a chapter in its file and reads it again, and aula-render draws its frames. aula-caption makes the captions, and aula-highlight gives `m.Code` its colours. aula-music-library picks the music, and aula-sound mixes it with the voice. aula-media reads the clips and writes the sound files. aula-site makes the website of `aula build`, aula-sounds-page makes the page of `aula speak` and `aula music`, and aula-export plans the MP4 file of `aula export`. aula-cdn says where a model or an instrument is on aula's host. cached-dag runs the steps at the same time and keeps their results, in the folders that aula-results names. Only a test needs a shape of aula-mobject, for a scene to draw.",
    imports: [
      "crates/aula-caption",
      "crates/aula-cdn",
      "crates/aula-check",
      "crates/aula-command",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-export",
      "crates/aula-highlight",
      "crates/aula-media",
      "crates/aula-music-library",
      "crates/aula-narration",
      "crates/aula-project-rules",
      "crates/aula-render",
      "crates/aula-results",
      "crates/aula-scene",
      "crates/aula-site",
      "crates/aula-sound",
      "crates/aula-sounds-page",
      "crates/aula-speech",
      "crates/aula-timing",
      "crates/aula-voices",
      "crates/cached-dag",
    ],
    tests: ["crates/aula-mobject"],
  },
  "crates/aula-sampler": {
    why: "It is the module that gives the page the pictures and the sound of a saved video at a time. aula-scene reads the scene, aula-texture makes the pixels of its pictures, and aula-caption draws the captions over it. aula-sound mixes and stretches the sound, aula-timing has the places of the speech and of the chapters, and aula-kernels changes decibels into a factor. The times of the video come from the build in the form of aula-contract, and aula-media reads the WAV file of an instrument. It plays saved files, so it must not know how a chapter runs. Its test draws a shape of aula-mobject.",
    imports: [
      "crates/aula-caption",
      "crates/aula-contract",
      "crates/aula-kernels",
      "crates/aula-media",
      "crates/aula-scene",
      "crates/aula-sound",
      "crates/aula-texture",
      "crates/aula-timing",
    ],
    tests: ["crates/aula-mobject"],
  },
  "crates/aula-scene": {
    why: "It records a chapter as a scene file and reads the file again. The writer and the reader are together because they share one binary format. aula-stage runs the chapter and gives the objects of aula-mobject on each step to a `FrameSink`: the recorder is that sink, so this crate knows the two, and they do not know the file. The times of a scene are on the grid of the frames, and aula-timing has the frame rate. The sink gets the line of each call, and an object that is too large is a problem at that line, so aula-diagnostic gives the place.",
    imports: ["crates/aula-diagnostic", "crates/aula-mobject", "crates/aula-stage", "crates/aula-timing"],
  },
  "crates/aula-script": {
    why: "It gives the times of a narration: an estimate from the text before a voice speaks, and the real times from the speech of each sentence. aula-timing has the text of a chapter and the form of these times. It finds where each sentence of a text starts, and aula-spoken has the one list of the marks that end a sentence. A line keeps its place in the chapter (aula-diagnostic), so that a wrong reading is reported there. The voice of each language has its own speed, so the estimate depends on the language, and aula-contract has the languages. It works on text and on samples, so it needs no voice and no picture.",
    imports: ["crates/aula-contract", "crates/aula-diagnostic", "crates/aula-spoken", "crates/aula-timing"],
  },
  "crates/aula-site": {
    why: "It decides each file and each path of a website of videos. The records in these files have their form in aula-contract. A site list of another version, or an output folder that holds the project, stops the build, and aula-diagnostic reports it. A site names files of aula's host: aula-cdn has their list. A page that speaks loads the files of the voice of its language, and aula-voices says which files these are. A video with music loads its instruments, and aula-music-library picks them from the seed of the video. The page can change the level of the music, and aula-sound has the form of the levels and of their defaults. The page plays clips, and aula-media says which files are clips. The page reads its types, so it writes them with aula-typescript.",
    imports: [
      "crates/aula-cdn",
      "crates/aula-contract",
      "crates/aula-diagnostic",
      "crates/aula-media",
      "crates/aula-music-library",
      "crates/aula-sound",
      "crates/aula-typescript",
      "crates/aula-voices",
    ],
  },
  "crates/aula-sound": {
    why: "It makes what a person hears: the music, its mix with the voice, and the file of the final sound. The music gets quieter where a person speaks or a clip plays, and aula-timing has these places. The filters and the change from decibels are the same as those of the voice model, so they come from aula-kernels. It gets the voice as samples, so it knows no model and no chapter run.",
    imports: ["crates/aula-kernels", "crates/aula-timing"],
  },
  "crates/aula-sounds-page": {
    why: "It is the page that plays the files of `aula speak` and of `aula music`. A person opens this page from the disk. The page gets the list of the sounds in its HTML, so aula-typescript writes the type of the list for the code of the page. When the built page has no place for the list, the command stops with a report of aula-diagnostic. The list has only the name, the text and the length of each sound, so this crate knows no voice and no music.",
    imports: ["crates/aula-diagnostic", "crates/aula-typescript"],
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
  "crates/aula-stage": {
    why: "It runs a chapter: it moves the objects of aula-mobject on the times of the narration, which aula-timing has, and gives the facts of the picture after each step. A chapter can break a rule, and the author must see the line, so its problems are those of aula-diagnostic. It gives each step to a `FrameSink`, so it knows no file format, and it makes no sound.",
    imports: ["crates/aula-diagnostic", "crates/aula-mobject", "crates/aula-timing"],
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
    why: "It is the API that a chapter calls: the names, the defaults and the options of Manim. The objects, the clock and the scene are in Rust, and aula-engine is the one TypeScript door to them. The trace of a scene comes from the engine as JSON, and aula-either has the one reader of JSON. So it needs these two, and no command, player or project.",
    imports: ["packages/aula-either", "packages/aula-engine"],
  },
  "packages/aula-cli": {
    why: "It is the JavaScript that the `aula` program runs for a step of a command. aula-project loads the videos of the project, @beff/aula runs their chapters, and aula-engine takes the files and the clips that the program gives. A step that cannot draw gives its problems back to the program as a value, an `Either` of aula-either. The program also gives its own @beff/aula-method to a video, so the build puts it in the program. The bundle has code of npm packages, and bundle-tools finds their licenses for the release. The script that builds the program puts it in the place that checkout-program names, and the tests start it from there. The build also puts the finished pages of aula-player in the program. The tests read what the program wrote for a host, in the types of aula-contract, and take pictures, sounds and videos of the fixtures.",
    imports: [
      "packages/aula",
      "packages/aula-either",
      "packages/aula-engine",
      "packages/aula-method",
      "packages/aula-player",
      "packages/aula-project",
      "packages/bundle-tools",
      "packages/checkout-program",
    ],
    tests: ["fixtures", "packages/aula-contract"],
  },
  "packages/aula-cloud-client": {
    why: "It is the web app of aula-cloud. It shows a player in a frame, and draws no video, so it needs no engine: the two exchange the messages of aula-contract, and the pages and the actions of its server are there too. aula-inertia gives a page its data and sends its actions. aula-ui gives it the parts that look the same in the player. The log of a build and the answers of the server are text that can be wrong, and aula-either gives that failure as a value. Its files get the same names and licenses as those of the player, so bundle-tools makes them. A bug report says the version of aula, and only the package.json of @beff/aula has it: no code of that package is in the app.",
    imports: [
      "packages/aula",
      "packages/aula-contract",
      "packages/aula-either",
      "packages/aula-inertia",
      "packages/aula-ui",
      "packages/bundle-tools",
    ],
  },
  "packages/aula-contract": {
    why: "It is the TypeScript of the two contracts of Rust programs with web pages: that of a player with its host, and that of the server of aula-cloud with its web app. The two sides are separate programs, so neither can own the types. A record comes from the other program and can be wrong: the readers refuse it in one line, and aula-either reads its JSON with no throw. It must not know the engine, because a host shows a player and draws no video.",
    imports: ["packages/aula-either"],
  },
  "packages/aula-either": {
    why: "It has the type of a failure that a caller handles, and makes one from bad JSON and from a promise that fails. This is the same for any program, so it knows no diagnostic of aula and no engine: code with no video can then use it.",
    imports: [],
  },
  "packages/aula-engine": {
    why: "It loads the WebAssembly of the engine and gives it to TypeScript. A problem that the engine finds is no throw for the caller that handles it, and aula-either has the type of such a result. Each other package that needs the engine gets it here, so it can use none of them: the API, the project and the player are all built on it.",
    imports: ["packages/aula-either"],
  },
  "packages/aula-homepage": {
    why: "It writes the homepage and the docs pages of the website as plain HTML. They must look the same as the player, which is on the same site, so it has no style of its own: aula-ui gives it the stylesheet, the page colours and the mark. The pages play no video and only link to the player, so it needs no engine.",
    imports: ["packages/aula-ui"],
  },
  "packages/aula-inertia": {
    why: "It is the browser half of the Inertia protocol: it declares the pages and the actions of a web app one time, with their types, and gives React what follows a link and what sends an action. It is for any web app, so the pages come from the app that uses it, and it knows nothing of aula-cloud. A link goes to the next page with no new load only on a plain click, and not with a key held. aula-ui has the one rule for this click, because its own links need it too.",
    imports: ["packages/aula-ui"],
  },
  "packages/aula-method": {
    why: "It is one way to make a video, as rules and paragraphs that a project can choose. It uses only @beff/aula, the API that each user has, so any person can write another method in the same way. Its tests need aula-engine, because a rule reads facts that only a chapter on the real engine gives.",
    imports: ["packages/aula"],
    tests: ["packages/aula-engine"],
  },
  "packages/aula-player": {
    why: "It is the page that plays a video that aula built. It reads the saved files, and does not run the code of a video, so it needs no @beff/aula. aula-engine gives it the sampler that draws a saved scene, the voice in the browser, and the data of a site. A host can show it in a frame, and aula-contract has the records and the messages that the two exchange. A download can fail while the video plays, and aula-either gives this failure as a value, so that the page can show it. aula-ui gives it the page colours, the mark and the parts that look the same in the aula-cloud web app. The two web apps get the names of their files and their React Compiler from bundle-tools. Only its tests make a video to play: they write chapters with @beff/aula, and the text of the slides comes from aula-project.",
    imports: [
      "packages/aula-contract",
      "packages/aula-either",
      "packages/aula-engine",
      "packages/aula-ui",
      "packages/bundle-tools",
    ],
    tests: ["fixtures", "packages/aula", "packages/aula-project"],
  },
  "packages/aula-project": {
    why: "It loads the code of a project and draws its thumbnail and the texts of its slides. The code of a project is written with @beff/aula, so this package runs it with the same API. aula-engine gives it the files of the host and the scenes that it returns. The code of a person can be wrong, and the caller must show each problem: a load gives them as an `Either` of aula-either. A test takes one of each kind of text from the fixtures.",
    imports: ["packages/aula", "packages/aula-either", "packages/aula-engine"],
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
  "packages/bundle-tools": {
    why: "It has what the build of each bundle of aula does in the same way: it runs the React Compiler, gives each file a name with its hash, and finds the licenses of the npm packages. It gets files and modules of any bundle and knows no video, no page and no program. So it uses no other package, and the build of a page with no video can use it.",
    imports: [],
  },
  "packages/checkout-program": {
    why: "It is the `aula` program that a checkout builds, for the tests and the tools: where it is, the projects that it runs on, and what it writes. It starts the program as a person does, so it needs no code of the program. aula-engine gives it the files of the narrators and the data of a site, and aula-contract the times of a video. The names of the files that the program writes must agree with their content: bundle-tools has the rule of these names, and the check of a finished site uses the same rule. The projects that it makes are copies of the fixtures, with the two packages that a fixture imports: the example kit and @beff/aula-method. aula-cli uses it, so it cannot use aula-cli.",
    imports: [
      "examples",
      "fixtures",
      "packages/aula-contract",
      "packages/aula-engine",
      "packages/aula-method",
      "packages/bundle-tools",
    ],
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
