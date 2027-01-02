//! # What it is
//!
//! The commands of the `aula` program: it runs one command to its end and gives its output and its exit code. It is the part of
//! the program that opens the outside: files, the network, V8, `tsc` and `ffmpeg`. It knows the words of a command and of a
//! project: argument, video, chapter, voice, sandbox.
//!
//! It is not in `aula-cli`, which has the finished JavaScript in it: here the tests build and run with no JavaScript of a release.
//!
//! # What it refuses
//!
//! - **A fact of the process that starts it.** The files of aula, the environment, the output and the program file come from
//!   the caller. To read a variable or an argument of the process looks right here, but a daemon runs the commands of many clients, each with
//!   its own environment.
//! - **A rule of a project, or a part of a check.** They are in `aula-check`.
//! - **A way around the sandbox.** A caller chooses the sandbox or not (`CommandRun::in_sandbox`). It cannot give a command another
//!   list of folders or addresses.
//!
//! # What it exports
//!
//! `Commands` runs a command that runs the code of a project. It gets the files of aula as data, and reads one message, the `CommandRun` of a
//! client:
//!
//! ```no_run
//! use std::fs::File;
//! use std::time::Duration;
//!
//! use aula_runtime::Release;
//! use aula_runtime::daemon::Commands;
//!
//! # fn example(from: File, to: File) -> std::io::Result<()> {
//! static FILES: &[(&str, &[u8])] = &[("run.js", b"export const provided = {};")];
//!
//! let commands = Commands {
//!     release: Release { folder: "/dev/null/aula", files: FILES, entry: "run.js" },
//!     version: "1.0.0".to_owned(),
//!     build_id: "0123".to_owned(),
//!     program: "/usr/bin/aula".into(),
//!     step: Duration::from_secs(60),
//! };
//! commands.once(from, to)?;
//! # Ok(())
//! # }
//! ```
//!
//! | Export | Why the commands have it |
//! | --- | --- |
//! | `Release` | The files of aula, in the memory of the program: the JavaScript, the WebAssembly and the built pages. A command finds them at a folder that no disk can have |
//! | `daemon` | `Commands` and `Daemon` run the commands of clients. `contract` has their messages, `ComputerSettings` the settings of the computer, and `watch` and `until_over` end a process over its limits |
//! | `command` | The command line: `read` makes a `Command` of the arguments, or the text of a help |
//! | `Env` | The environment of a command: its folders, its variables and its terminal |
//! | `ThisProcess`, with `music`, `write_player` and `export_cloud` | The commands that run no code of a project. They need no client, so they run in the process of the caller |
//! | `host_call` | `aula --host <function>`: a function of native code, with no isolate. The tests in Node call it |
//! | `compile` | The bytecode of the module of the program, which its build makes |
//! | `TSCONFIG`, `INSTALL_COMMAND` | What `aula install` writes, and how a person starts it. A message of another command names it too |
//!
//! Only the tests of this crate use these from outside. They run a command on files and an output of their own:
//!
//! | Export | What a test does with it |
//! | --- | --- |
//! | `Program`, `Module`, `RunError` | Runs one command with the JavaScript of the test, and looks at its error |
//! | `Host`, `MayFetch`, `StartFfmpeg` | Gives the run its environment, its output and its addresses |
//! | `Files`, `Folders`, `FileKind`, `ReadSeek` | Gives the run its files, and sees each read |
//! | `Kept`, `RunStop` | Shares what the process keeps between two runs, and stops a run |
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Start the process, read its environment, connect to the daemon, and install aula | `aula-cli` |
//! | The rules of a project, the model of a check and the text of a report | `aula-check` |
//! | The order of the work, and the lock and the cleaning of the asset cache | `cached-dag` |
//! | The names and the limits of the folders of the asset cache | `aula-contract` |
//! | Read a text and speak it | `aula-narration`, with the models of `aula-voice-g2p` and `aula-voice-tts` |
//! | Draw a frame | `aula-render` |
//! | The pages of a static site | `aula-site` |
//!
//! # How it works
//!
//! The module of the program (`Release::entry`) exports three things:
//!
//! | Export | What it is |
//! | --- | --- |
//! | `provided` | The packages that a project imports from the program: `@beff/aula` and `@beff/aula-method` |
//! | `serve(declared, host)` | Loads the open project, and gives the function that does a step on it (see The steps) |
//! | `drawing(input, host)` | Gives the scene of the code on stdin, for `aula draw` |
//!
//! ## What the code can use
//!
//! The code of a project has the names of ES2024, `Intl` and `console`. An import finds only the modules of the caller and
//! those of the open project: any other import is an error that names it.
//!
//! A module is the only code: `eval` and `new Function` throw an error. V8 also has names that are newer than ES2024, and
//! `SharedArrayBuffer` and `Atomics`: the runtime removes them.
//!
//! No code gets the time of now or a random number, so two runs of the same code give the same result: `Math.random()`,
//! `Date.now()`, `Date()`, `new Date()` and the `format` of an `Intl.DateTimeFormat` with no date throw an error.
//!
//! The module of the program has more names while it starts: `WebAssembly`, `setTimeout`, `clearTimeout`,
//! `queueMicrotask`, `TextEncoder`, `TextDecoder` (only UTF-8) and `URL` (only `href`). It keeps their values, mostly for the
//! generated code that calls the engine. They then go from the global object, before the code of a project runs.
//!
//! `console` writes a text with its control characters escaped (`\u{1b}`): only a newline and a tab stay. The same is true for
//! the message of an error and for the text of a diagnostic.
//!
//! `serve` and `drawing` get `host`, which no global has. It is all that the code of aula in an isolate can call:
//!
//! | Part | What it does |
//! | --- | --- |
//! | `project` | Loads the modules of the open project, and gives the pictures, the clips and the fonts that they import |
//! | `highlight(code)` | Gives the lines of source code with their colours, for `m.Code`. The process compiles each grammar one time. |
//! | `wasm(url)` | Gives the compiled WebAssembly module of a file of aula. The process compiles each file one time. |
//!
//! `aula export-cloud`, `aula music`, `aula player` and `aula install` run no JavaScript.
//!
//! ### The files
//!
//! The caller gives `Disk` of `cached-dag`, the whole disk, or `Folders`, some folders and nothing else.
//! [ADR 45](../../docs/adr/45-files-of-the-cli-and-the-cloud.md) says which program gives which, and
//! what a link does in each. [cap-std](https://docs.rs/cap-std) resolves the paths of `Folders`. A run
//! only reads a folder of `Folders::and_read`. aula itself writes the asset cache with `Host::own_files`.
//!
//! An error has the text of Rust: `cannot read /a: No such file or directory (os error 2)`.
//!
//! ### The check of the types
//!
//! The code runs at the same time as the check of its types, and no work of the command waits for it
//! ([ADR 51](../../docs/adr/51-aula-checks-the-types.md)).
//!
//! | When | What the check does |
//! | --- | --- |
//! | The command opens the project | When no `tsc`, the native TypeScript of `Host::tsc`, is open for the project, it starts one. Then it looks for the errors of all the files that the command starts from, and of the files that they import. |
//! | The command makes its report, or ends | The command waits for the check. Each error of the types is in the report, before the other findings: an error of `check`, `build`, `build-cloud` and `export`, and a warning of each other command. |
//! | The code throws, or goes over a limit | The command waits for the check too, and shows the errors of the types above that error. |
//!
//! `tsc --api` gets JSON-RPC messages on its stdin. It opens no file of the project: it asks for each one, and gets it
//! from the graph of the run. `tsc` stays open in `kept`, and the runs of the project take turns: one question at a time. It also ends when its stdin closes, thus at
//! each end of this process.
//!
//! ### `project`
//!
//! A run opens one project, the folder with an `aula.json`, and all its isolates have it. `serve` gets what the `aula.json`
//! declares.
//!
//! One `Graph` finds the files of the project and of its packages, reads each one, and has what each one imports
//! ([ADR 16](../../docs/adr/16-one-graph-of-the-files.md)). It is the only code that finds or reads a file of the project. A
//! `FileId` is the real path of a file, from the folder of `aula.json`, and only the graph makes one.
//!
//! | Who asks | What the graph gives |
//! | --- | --- |
//! | V8, for `tree:///<id>` | The JavaScript of the file. [oxc](https://oxc.rs) removes the types. |
//! | The check of the types | The files that the command reaches, with their texts and their imports |
//! | The rules of a theme | The files that run, with their imports |
//! | A picture or a font | The bytes of the file |
//! | A clip | Its kind and its length. The graph reads them one time in a run, from the parts of the file that have them. |
//! | The fingerprint of a chapter | The hash of each clip |
//!
//! It reads a file when something asks for it. All the isolates share what it read: it keeps code and data, and reads them one
//! time in a run. Of a picture, a clip or a font it keeps only the hash. When a later read finds other bytes, it is an error.
//!
//! An import of a name in `provided`, an export of the program, gives the values of the program. So the videos and the
//! steps have one engine.
//!
//! | Part | What it does |
//! | --- | --- |
//! | `load(file)` | Imports a module that `aula.json` names, and gives a promise of its exports |
//! | `exists(path)` | Says if the project has a file. The path is from the folder of its `aula.json`. |
//! | `name(file)` | Gives the name of a file in the messages: its path from the current folder |
//! | `place(url, line, column)` | Gives the file, the line and the column of a place in the code of a module, or null for another URL |
//! | `mediaSize(file)` | Gives the size of a picture, a clip or a font. The file is the one that its import gave. A file that no import names has no size. |
//! | `readMedia(file)` | Gives the bytes of a picture or a font |
//! | `clip(file, withImage)`, `clipImage(file)` | Give the kind and the length of the clip of an `embed`, and check the picture of a sound: an `Either`, with the error of the file. The code never gets the bytes of a clip. |
//!
//! An import cannot leave the folder of `aula.json`
//! ([ADR 24](../../docs/adr/24-one-unit-a-project.md)). `oxc_resolver` finds the file of a package, by the rules of Node. An error of an import, or of the text of
//! a file, is an `Error` with its `diagnostic`, which has the place in the file.
//!
//! ### The steps
//!
//! ```js
//! export const serve = (declared, host) => async (step) => ({ value: { _tag: "Right", right: valueOf(step) }, last: false });
//! ```
//!
//! `serve` gives a function that does one step: it takes data and gives data. This is all that
//! a command asks of the code of a project.
//!
//! | Steps | Types | Isolate |
//! | --- | --- | --- |
//! | `list`, `load`, `thumbnail`, `rules`: the videos of the project, what a check reads of them, the thumbnail of one, and the rules of their themes | `aula-check` (`steps`) | The first isolate of the run |
//! | `slide-texts`: the texts of the slides of one video | `aula-check` (`steps`) | The other isolates |
//! | `read`, `order`, `draw`: one chapter | `aula-narration` (`chapters`) | The other isolates of the run |
//!
//! A step is JSON. Its answer has `value`, an `Either`: a `Left` has the diagnostics of an error. The value is JSON.
//! `bytes` has the files of the value. After an error, and
//! after a step that gives `last: true`, the next step of a chapter gets a new isolate.
//!
//! Each other isolate has its own thread, loads the same module as the run, and does one step at a time. It starts when
//! [the cores and the memory](#the-cores-and-the-memory) let it. Its output goes to the run with the
//! result of the step. The end of the run ends each isolate.
//!
//! ### The version of aula
//!
//! A command gives the error `version-mismatch` when `@beff/aula` or `@beff/aula-method` of the project has another
//! version than `Program::version` ([ADR 15](../../docs/adr/15-one-version-of-aula.md)).
//!
//! It also asks npm for the latest version of aula, at most one time in 24 hours, and keeps the answer in
//! `node_modules/.cache/aula/update.json` of the project. The run does not wait for npm, so the first command only asks. When
//! the version that an earlier command kept is higher than `Program::version`, the last line on stderr says so, also after an
//! error. The process that runs the command writes this line at its end: a process that is ended from outside writes none.
//!
//! ### The hosted files
//!
//! The asset cache is the folder `Env::cache`: `AULA_CACHE`, or `~/.cache/aula/assets`. It has each hosted file of aula
//! (the list of `aula-cdn`) at `cdn/<sha256>/<name>`. A missing file comes from aula's host, or from the aula-cloud install `cloud`,
//! with the client of the requests. The file gets its place only when its SHA-256 is right.
//!
//! A run asks for each file one time. When two programs need the same file at the same moment, one downloads it and the other
//! waits (`aula_cdn::Download`, with the lock of `cached-dag`). The end of the run ends the downloads.
//!
//! ### The pictures
//!
//! The engine gives the scene of a chapter: its draw commands over time. `aula-render` draws its frames
//! here, on threads.
//!
//! [The cores and the memory](#the-cores-and-the-memory) decide how many draw at the same time. When the run ends, a thread stops
//! at its next picture, and the pictures that wait do not start.
//!
//! ### The kept answers
//!
//! A command on the whole project keeps what the code of the project gave, in the asset cache. The next command runs the code
//! of only the chapters that changed.
//!
//! | Folder | What it has | The commands |
//! | --- | --- | --- |
//! | `aula-check/` | The `read`, the `order` and the timeline of each chapter | `aula check` of the whole project, `aula build`, `aula build-cloud` and `aula export` |
//! | `aula-draw/` | The scene of each chapter, and the texts of the slides of each video | `aula build`, `aula build-cloud` and `aula export` |
//!
//! A file has the answer, with its warnings and its lines of `console.log`. Its name is a hash of all that decides the answer
//! (`kept_answer.rs`): the files that the chapter can reach, its number, the inputs of the step, the build of aula and the kind
//! of computer. So a change of a file runs again only the chapters that reach it. An answer with an error is not kept. `aula
//! preview`, `aula timeline`, and `aula check` of a chapter or with `--video` keep no answer: they do not read all the files of
//! the project.
//!
//! `aula-check/` also has what the voice reads in a text, for each command: the script of the title and of each chapter, and the
//! predicted time of each sentence. They come only from the text and the lexicon, so a check of one chapter keeps them too.
//!
//! `aula-mix/` has the final sound of each chapter by each prebuilt voice (`checking/mixing.rs`): its Opus packets. The name
//! comes from the speech, the timeline and the music of the chapter, its place in the video, and the build of aula. So a new
//! colour in a picture makes no new sound. The music of a video is made only when a sound needs it.
//!
//! `aula-render/` has the video of each chapter of an MP4 file, with its clips, and `aula-sound/` has the sound of each MP4 file
//! (`mp4.rs`). The name of a video comes from the name of the scene, the frames, the captions in the picture, the clips, the size,
//! the frame rate, and the builds of aula and of ffmpeg. The name of a scene or of a clip has the SHA-256 of its bytes, so
//! the name of the video needs no read of them.
//!
//! ### The voice
//!
//! The narration of a text: the neural G2P (`aula-voice-g2p`), the model of the narrator (`aula-voice-tts`), and what is
//! between them (`aula-narration`). Its module `voice` puts them together, and this crate runs it as nodes of its graph. They are code and weights of aula, so they need no WebAssembly around them, and native
//! code is faster: it uses the wide instructions of the CPU and one thread for each sentence.
//!
//! A command first gets the model files that it needs, as each other hosted file.
//!
//! The commands speak and measure with the same voice. They read a file of the asset cache when it is there, and write it when it is
//! not: `aula-speech/` and `aula-measured/`. `asset_cache` of `aula-contract` has the limits
//! of the folders of the results, and `cached-dag` cleans them.
//! Each file is made one time, also when two commands need it at the same moment: the file `<name>.part` has the lock
//! (`cached-dag`). So the asset cache must be on a file system with locks.
//! [The cores and the memory](#the-cores-and-the-memory) decide how many sentences run at the same time.
//!
//! `aula check` needs no sound: the voice predicts the time of each sentence.
//!
//! All the runs with the same `Kept` share the weights. George has 107 MB of weights (the language model is 54 MB of it), Jorge has 143 MB (90 MB), and a G2P has 11 MB. Each sentence that runs at
//! the same time as others has a work space, which stays for the next one: about 88 MB for a sentence of 15 s, and 38 MB for
//! the G2P. When the run ends, the sentences that run end first, and those that wait do not start.
//!
//! ### `ffmpeg`
//!
//! `aula export` and `aula export-cloud` start ffmpeg, with a list of arguments and no shell: one for the video of each
//! chapter with its clips, one for the sound, and one that joins them into the MP4 file and only copies. They share this code (`src/mp4.rs`) and the plan of the file, with the arguments of each ffmpeg (`src/export.rs`). The caller of `aula export` gives ffmpeg with
//! `Host::ffmpeg`, or refuses it.
//! When the run ends, for an error or a limit too, each ffmpeg is killed. A signal that kills the caller
//! ends no run: Ctrl-C in a terminal goes to ffmpeg too, and any other signal does not.
//!
//! ### The requests
//!
//! The code of a project sends no request. The native code sends those for the hosted files of aula, for the latest
//! version of aula, and for the speech of a speech server. A request is HTTP/1.1, and TLS with rustls. An error has the
//! text of reqwest with its causes. Many requests can run at the same time, and the end of the run ends them.
//!
//! `Host::may_fetch` gives a function that permits a URL or refuses it. It gets the URL of the request, and
//! the URL of each redirect.
//!
//! The trusted certificates are the list of Mozilla in `webpki-roots`. aula does not
//! read the certificates of the system. `Env::extra_certificates` (the variable `NODE_EXTRA_CA_CERTS`) names
//! a PEM file of `Host::files` with more trusted certificates: a server decides both. With a
//! file that it cannot use, the run writes a warning and goes on.
//!
//! These variables of `Env` send the requests through a proxy, by the rules of reqwest. The names in lower
//! case are first.
//!
//! | Variable | Value |
//! | --- | --- |
//! | `HTTP_PROXY` | The URL of the proxy of `http:` URLs, for example `http://user:password@proxy:8080` |
//! | `HTTPS_PROXY` | The URL of the proxy of `https:` URLs. Without it, they use the one of `HTTP_PROXY`. |
//! | `NO_PROXY` | The hosts that need no proxy: names, addresses, and networks (`10.0.0.0/8`), with a comma between them. A name has the hosts below it. `*` is each name, and no address. |
//!
//! `Host::may_fetch` gets the URL of the request, and not that of the proxy. A SOCKS proxy is an error. A host of
//! `NO_PROXY` with a port has no effect.
//!
//! ## The limits
//!
//! | Limit | Value |
//! | --- | --- |
//! | The JavaScript heap of each isolate | What V8 chooses for a computer with the memory `Program::memory` |
//! | The time of one step | `Program::step`. It ends a run whose code has a loop with no end. |
//! | The text of `console` in a run | 16 MB. The JSON of `--json` and the results of a command do not count. |
//!
//! | Isolate | A step |
//! | --- | --- |
//! | The first one | What the code does from one wait for other work to the next one |
//! | Each other isolate | All that it does for one step of a chapter, its start too |
//!
//! The time in which a step waits for native code, for a person or for another program does not count.
//!
//! A run that goes over a limit in one of its isolates ends with an error, and the runtime continues. The limits are for code
//! that has a defect. They do not stop code that attacks the runtime:
//!
//! - The array buffers, the WebAssembly memories and the memory of native code have no limit.
//! - The whole run has no time limit.
//! - V8 stops the process, and not only the isolate, when code asks for an array over its largest size
//!   (`split("")` on a text of 268 million characters).
//!
//! So code that a person does not trust runs in a process of its own, and another process looks at its memory and its time:
//! `watch` of [`daemon`](src/daemon.rs).
//!
//! ## The cores and the memory
//!
//! One queue ([`cached-dag`](../cached-dag)) starts each piece of work of all the runs with the same `Kept`: a `VideoNode`.
//! `src/nodes.rs` has the list of them: the code of a chapter, a sentence, a contact sheet, the sound of a chapter, or the video of
//! a chapter or the sound of a video with its `ffmpeg`. `VideoNode::memory` gives the estimate of the memory of each one. The code of a chapter runs in an
//! isolate of its run that has no step, or in a new one (`src/isolates.rs`). All other nodes are native work.
//!
//! ```text
//! budget = the most memory of `Kept::new` - 360 MB
//! used   = the estimates of the native work that runs + 224 MB for each isolate that lives
//! work starts when   used + its estimate  <=  budget
//! ```
//!
//! The queue counts only these fixed sizes, and not what the process or the computer uses at that moment. Otherwise work can
//! wait with no end for memory that no work gives back. So the process can use more than its limit: for example, the
//! `tsc` of each open project does not count. The first isolate of a run is in the 360 MB: it lives as long as
//! the run, so it must not wait for memory, and nothing must wait for its memory.
//!
//! | Rule | Why |
//! | --- | --- |
//! | At most one piece runs for each core that `Kept::new` got. | |
//! | The next piece is that of the run with the fewest pieces. In a run, it is the first one of [the order of the work](#the-order-of-the-work). | |
//! | A run with no work that runs waits for no core. | `aula check <chapter>` does not wait for the end of a render. |
//! | When the next piece does not fit, it stays the next one, and the other work waits. Isolates with no step end. | Small pieces do not hold a large one back. |
//! | Only a run with no work that runs starts a piece before it, while the run of the next piece has work that runs. | A check does not wait behind an export. The next piece still starts in the end. |
//! | An isolate has its estimate as long as it lives, and a step in it adds nothing. | |
//! | A piece that is larger than the budget is the error `not-enough-memory`, at once. | |
//!
//! ### The order of the work
//!
//! A command is one future: the graph. A `VideoNode` is one call of `run!`, and what it depends on is an `await` before that call.
//! A piece that waits for other work, for a download or for the speech server has no place.
//!
//! `aula build`, `aula build-cloud` and `aula export` have one path (`src/checking/running.rs`). They differ only in the folder of
//! their files and in what they make of them. There are no stages:
//!
//! | Work | What it waits for |
//! | --- | --- |
//! | The check of a video | The load of the project. |
//! | The speech of a sentence, by each voice | The script of its video. [It does not wait for the checks](../../docs/adr/79-speech-never-waits-for-the-checks.md). |
//! | The picture of a chapter | The speech of that chapter. |
//! | The saved files of a chapter | The pictures of all the chapters by its voice, and the music. When nobody speaks the card of the next chapter, the music of a chapter needs the time of the first word or clip of that one. |
//! | The site, `build.json` or the MP4 file | The checks with no error, and all the chapters. |
//!
//! When more pieces wait than can run, the one that is first by these rules starts (`VideoNode::layer`, then `Place`):
//!
//! 1. The checks.
//! 2. The layer nearest to the end of the file: the video of a chapter, its saved files, its sound, its picture, the speech. So fewer
//!    pictures wait in memory. Those of the chapters by one voice wait there until the last one is drawn, and the queue does not
//!    count their memory.
//! 3. The order of the videos, the voices, the chapters and the sentences.
//!
//! The order changes no file and no text: `src/orders.rs` builds a project in other orders.
//!
//! | Event | What happens |
//! | --- | --- |
//! | An error of a piece | No piece after it starts. The pieces before it end. The command shows the first error in the order of the project, so it is the same in each run. |
//! | An error of a check | The other checks go on to their end, and the command shows all their errors. The speech and the save stop then. |
//! | A chapter that cannot be drawn on its speech | The other chapters of its voice go on. The command shows the errors of all of them. |
//! | Each end of the run but a stop: an error of a check or of a sentence, a limit of the code | No new request to the speech server starts. The requests that run end, and their speech is saved. Then the command shows its errors. |
//! | A stop, a limit of the code | The future is dropped: no piece that waits starts. A piece that runs has its place and its memory until its end. Each `ffmpeg` stops. |
//! | A panic in a piece | It is the error of that piece. |
//!
//! `src/peaks.rs` measures the largest memory of each kind of work in a new process. It fails when an estimate is under it, or
//! over 1.5 times it.
//!
//! ## Several runs in one process
//!
//! | Part of `Program` | What it does |
//! | --- | --- |
//! | `kept` | The process keeps the compiled WebAssembly modules and the weights of the voices in it. The next run does not make them again. It also keeps one `tsc` open for each of the 10 projects used last, until the process calls `Kept::end_unused`. Each run has new isolates, so no value of its code is there in the next run. |
//! | `kept`, for runs at the same time | The runs share [the cores and the memory](#the-cores-and-the-memory). |
//! | `stop` | `RunStop::stop` ends the run from another thread, as a limit does: also the other isolates and the native work. |
//!
//! ## Systems
//!
//! The crate works on Linux (x64 and arm64) and macOS (arm64): V8 has a prebuilt library for each
//! one. On Linux its target is musl (`packages/aula-cli/scripts/program-file.ts`). The frames of two
//! systems can differ by the rounding of a colour.
//!
//! ## Work on this crate
//!
//! `pnpm test rust` runs the tests. It needs `pnpm install` and `pnpm build:aula`. The test of the voice is
//! `packages/aula-cli/test/voice/native.test.ts`, and the tests of the commands are in `packages/aula-cli/test/program/`. Cargo downloads the
//! prebuilt library of V8 (40 MB) on the first build.

mod alone;
mod chapters;
mod checking;
mod clips;
pub mod command;
pub mod daemon;
mod draw;
mod drawing;
mod entropy;
mod export;
mod export_cloud;
mod ffmpeg;
mod files;
mod highlight;
mod host;
mod hosted;
mod imports;
mod isolates;
mod kept;
mod kept_answer;
mod limits;
mod load;
mod modules;
mod mp4;
mod music;
mod network;
mod nodes;
#[cfg(test)]
mod orders;
mod outside;
#[cfg(all(test, target_os = "linux"))]
mod peaks;
mod platform;
mod player;
mod progress;
mod project;
mod run;
mod sheets;
mod sounds;
mod speech_server;
mod types;
mod update;
mod voice;
mod wasm;
mod web;

use std::borrow::Cow;
use std::collections::BTreeMap;
use std::fmt;
use std::io;
use std::num::NonZeroU32;
use std::path::PathBuf;
use std::process;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::Duration;

pub use alone::host_call;
pub use export_cloud::export_cloud;
pub use files::{FileKind, Files, Folders, ReadSeek, Release};
pub use kept::{Kept, RunStop};
pub use music::music;
pub use player::write_player;
pub use update::INSTALL_COMMAND;

use aula_diagnostic::{Memory, duration_text, file_size, memory};
use serde::{Deserialize, Serialize};

use crate::command::Command;

/// The `tsconfig.json` with which aula checks the types of the videos. `aula install` writes it in a new folder, for the
/// editor.
pub const TSCONFIG: &str = include_str!("video-tsconfig.json");

/// A program: its code, and what a run of it gets from the process.
#[derive(Clone, Debug)]
pub struct Program<'a> {
    /// Each JavaScript module by its name, a path such as `chunks/a.js`: the URL of
    /// the module is that of the file `/chunks/a.js`. An import is a path from the importing module (`./a.js`) or a URL.
    pub modules: &'a BTreeMap<String, Module>,
    /// The name of the module that exports `provided`, `serve` and `drawing`.
    pub entry: &'a str,
    /// The version of aula.
    pub version: &'a str,
    /// The build id of the program. A drawing that another build made has another name in the asset cache.
    pub build_id: &'a str,
    /// The memory of the computer in bytes. The JavaScript heap of each isolate has the limit that V8 chooses for such a
    /// computer.
    pub memory: u64,
    /// The most time of one step: what the code of the first isolate does from one wait to the next one, or what each
    /// other isolate does for one step. The time in which a step waits, for example for a sentence, does not count.
    pub step: Duration,
    /// The sentences that a run asks of the speech server at the same time.
    pub speech_requests_at_once: NonZeroU32,
    /// What the process keeps from one run to the next. Give each run the same value.
    pub kept: Arc<Kept>,
    /// Stops the run from another thread.
    pub stop: RunStop,
    /// The run sets it when npm has a later version of aula. The caller writes it as the last line of the messages, after the
    /// error of a run that gave no exit code.
    pub notice: Arc<OnceLock<String>>,
}

/// A JavaScript module of a program.
#[derive(Clone, Debug)]
pub struct Module {
    /// Its source. V8 does not copy a borrowed source of ASCII: all the isolates read it in place.
    pub text: Cow<'static, str>,
    /// What `compile` made of the source. When V8 refuses it, the import of the module throws an error. `None`: V8
    /// compiles the source.
    pub code: Option<Cow<'static, [u8]>>,
}

impl From<String> for Module {
    fn from(text: String) -> Self {
        Self { text: text.into(), code: None }
    }
}

/// The value of `mutex`, also after a panic of a thread that had it.
fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Compiles a module with the source `text`, for `Module::code`. The code is the bytecode of V8. V8 takes it only for the
/// same source, and only in a program with the same V8 library, thus for the same system. The features of the CPU
/// do not change it.
///
/// # Errors
///
/// The source has a syntax error.
pub fn compile(text: &str) -> Result<Vec<u8>, String> {
    run::compile(text)
}

impl Program<'_> {
    /// Runs `command`: the exit code. The first isolate of the run is on this thread. The other isolates are on their own
    /// threads, and end before it gives the exit code.
    ///
    /// # Errors
    ///
    /// The code throws, it goes over a limit, or another thread stops it.
    pub fn run(&self, command: &Command, host: impl Host + 'static) -> Result<i32, RunError> {
        run::run(self, command, Box::new(host))
    }
}

/// The process of a command that runs no code of a project: `music`, `write_player`, `export_cloud` and `host_call` get it. They
/// reach the whole disk and each address, because only a person or a server that is trusted starts them.
#[derive(Clone, Debug)]
pub struct ThisProcess {
    /// The files of aula.
    pub release: Release,
    /// The environment of the process.
    pub env: Env,
    /// Writes a text to the output, as it is.
    pub stdout: fn(&str) -> io::Result<()>,
    /// As `stdout`, for messages.
    pub stderr: fn(&str) -> io::Result<()>,
}

impl ThisProcess {
    /// The release and the disk. A new file has the rights of the umask of the process.
    fn files(&self) -> Arc<dyn Files> {
        self.release.over(Arc::new(cached_dag::Disk::default()))
    }
}

/// What a run can do outside this process.
pub trait Host {
    /// The environment of the run.
    fn env(&self) -> Env;
    /// Writes `text` as it is, with no added newline.
    ///
    /// # Errors
    ///
    /// The write fails.
    fn stdout(&mut self, text: &str) -> io::Result<()>;
    /// As `stdout`, for messages.
    ///
    /// # Errors
    ///
    /// The write fails.
    fn stderr(&mut self, text: &str) -> io::Result<()>;
    /// All the text on stdin, or an empty text when a person can type there.
    ///
    /// # Errors
    ///
    /// The read fails, or this host has no stdin.
    fn stdin(&mut self) -> io::Result<String>;
    /// The files of the run: `Disk` or `Folders`.
    fn files(&self) -> Arc<dyn Files>;
    /// The files with which aula itself reads and writes the asset cache (the downloads, the speech, the times and the drawings) and the
    /// folder of `aula build-cloud`. The code of the run does not get them.
    fn own_files(&self) -> Arc<dyn Files> {
        self.files()
    }
    /// The URLs that the run can send a request to.
    fn may_fetch(&self) -> MayFetch;
    /// What gives the command that starts ffmpeg.
    fn ffmpeg(&self) -> StartFfmpeg;
    /// The path of the native TypeScript, the program `tsc`, with its `lib.*.d.ts` files in the same folder. It gets the
    /// files of the project only from `Host::files`, so a server gives it too.
    ///
    /// # Errors
    ///
    /// The program is not there.
    fn tsc(&self) -> io::Result<PathBuf>;
}

/// Permits a request to a URL, which has its scheme and its host in lower case, or gives the reason why not. It is asked
/// for the URL of each redirect too.
pub type MayFetch = Arc<dyn Fn(&str) -> Result<(), String> + Send + Sync>;

/// Gives the command that starts ffmpeg, with no argument: `Command::new("ffmpeg")` for the one on the PATH. `aula export`
/// gives the arguments, and with them ffmpeg reads and writes each file that this process can. So a server that builds code of
/// other people gives an error: `ErrorKind::PermissionDenied`. `ErrorKind::NotFound`: no ffmpeg is on the PATH.
pub type StartFfmpeg = Arc<dyn Fn() -> io::Result<process::Command> + Send + Sync>;

/// The environment of a command. Each path is absolute: the daemon has another current folder than its client.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Env {
    /// The current folder.
    pub cwd: String,
    /// The folder of the temporary files.
    pub temp: String,
    /// The asset cache.
    pub cache: PathBuf,
    /// The file with the settings of the computer.
    pub config: PathBuf,
    /// A PEM file with more trusted certificates.
    pub extra_certificates: Option<PathBuf>,
    /// Whether the stderr of the command is a terminal.
    pub terminal: bool,
    /// The environment variables, for ffmpeg and the proxies. A path in them can be from the current folder.
    pub variables: BTreeMap<String, String>,
}

/// Why a run gave no exit code.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RunError {
    /// The code threw an error: its message and its stack.
    Code(String),
    /// The JavaScript heap of an isolate was full, at this limit in bytes.
    Memory(usize),
    /// A step took more time than `Program::step`.
    Step(Duration),
    /// The code of the project wrote more text than this limit in bytes, with `console`.
    Printed(usize),
    /// Another thread stopped the run (`RunStop::stop`).
    Stopped,
}

impl fmt::Display for RunError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Code(error) => f.write_str(error),
            Self::Memory(limit) => {
                let limit = memory(*limit as u64, Memory::Has);
                write!(f, "error: the code used more than {limit} of JavaScript memory")
            }
            Self::Step(limit) => write!(
                f,
                "error: a chapter ran for {} and did not end\n  \
                 fix: look for a loop with no end in the code of the chapter",
                duration_text(limit.as_secs_f64(), 0)
            ),
            Self::Printed(limit) => write!(
                f,
                "error: the code of the project printed more than {} with console\n  \
                 fix: remove the call of console that a loop repeats",
                file_size(*limit as u64)
            ),
            Self::Stopped => f.write_str("the run was stopped"),
        }
    }
}

impl std::error::Error for RunError {}
