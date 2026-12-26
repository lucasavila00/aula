# aula-cloud-build

<!-- cargo-rdme start -->

The build runner of aula-cloud: makes the site of a commit with the aula program that the repository
pins.

It is a separate crate because it is only the build. It has no HTTP server, no database and no queue:
the server that uses it says which commit to build and what to do with the result. The contract between
the server and the program is [`docs/contracts/build-play.md`](../../docs/contracts/build-play.md).

### The calls

| Function | What it gives |
| --- | --- |
| `build` | The site of a commit and its metadata, or why there is none |
| `Site::speech` | The speech of each sentence that the site needs, with its name |
| `narrate` | The speech that the server does not have |
| `mix` | The files of `aula mix`, and for each video the names of its files and its starts |

```rust
use std::{fs::File, path::Path};

use aula_cloud_build::{Commit, Event, Install, Work, build, mix, narrate};
let work = Work::new(tempfile::tempdir()?)?;
let report = build(&install, commit, &work, |event| match event {
    Event::Started(step) => println!("{}", step.name()),
    Event::Line(line) => println!("  {line}"),
})
.await;
let site = report.result?;
let missing: Vec<_> = site.speech()?.into_iter().filter(|one| !stored(&one.hash)).collect();
let speech = "http://127.0.0.1:9000".parse().expect("a URL");
let mut say = |line: &str| println!("  {line}");
let folder = Work::new(tempfile::tempdir()?)?;
let stop = std::future::pending();
narrate(&install, &site, &missing, &speech, &folder, stop, &mut say).await.result?;
// The server keeps the files of `folder` in its store, also while `narrate` runs.
let stored = |name: &str| File::open(Path::new("store").join(name));
let mixed = mix(&install, &site, stored, &mut say).await.result?;
```

### The steps

A report has the time of each step, by the name that the web app shows.

| Step | What it does |
| --- | --- |
| `git checkout` | Writes the files of the commit in the work folder. |
| `npm ci` | Gets each package of `package-lock.json` from npm, checks its `integrity` and unpacks it. There is no npm and no Node, and no install script runs. |
| `aula program` | Gets the program of the version from its npm package and checks the `integrity` of the registry. It never takes the program from the packages of the repository. The server keeps each program: a second build of the same version downloads nothing. A program that is not there is downloaded again. |
| `aula check`, `aula build` | Runs `aula build`. The program gives the time of the two parts. |
| `narration` | Runs `aula narrate`. |
| `aula mix` | Runs `aula mix` in the repository, with a copy of the speech of the server. |

### The lines

The caller gets each line of a step at the moment that it comes: those that the aula program prints, and those of
the steps that the runner does itself. The code of a video can print, so a line can have any text. The runner
keeps no line: it reads the output as fast as it comes, and cuts a line after 4,000 bytes.

The errors of a program that fails are what it wrote on stderr. Its progress is on stdout.

### The work folder

The caller gives an empty folder for each build and removes it at the end. The CDN files (the voice
weights) are in it too: the program gets them from the server, at `<app>/aula-cdn/<key>`. The code of a
video can write in this folder, so two builds never share it.

### The wall

The wall is the V8 isolate of the program ([ADR 45](../../docs/adr/45-files-of-the-cli-and-the-cloud.md)).
The runner starts the program as a child process with an empty environment and the variable `AULA_SERVER`:
the code reaches its folders and the origin of the server, and nothing else. The hosted files come from that origin,
and not from the `cloud` of the commit.

`aula build` and `aula mix` run the code of the videos. `aula mix` has the wall of `aula build`: the code cannot ask for
speech.

The files that come back are data of other people. The runner refuses a site that has a link, because the
server would read the file behind it. It refuses a file of `aula mix` whose name is not the SHA-256 of its bytes: the
server keeps these files for all its projects.

### The limits

| Limit | What happens |
| --- | --- |
| `Limits::time` | The runner kills the program at this time. |
| `Limits::memory` | The program ends the code at this size of its JavaScript and WebAssembly memory. The runner also looks at the resident memory of the process each 50 ms, and kills it above the same size. |

A process can get more memory between two looks. So give the container of the server more memory than the
builds that run at the same time can have: the system can stop the server when its container is full.
There is no limit of the disk.

### The processes

`git` and the aula program each lead a process group of their own. When a run ends for any reason (its end, a limit,
or a drop of the build by the caller), the runner kills the group, so no process of a build stays. Each file step runs
in a thread of its own, and a drop does not wait for it: it ends by itself. The last one that uses the work folder
removes it.

One program can end its work first: `aula narrate` gets `SIGTERM` when the caller asks for it (`stop` of `narrate`).

### Work on this crate

`pnpm test rust-cloud` runs the tests. They start `target/aula`: run `pnpm build:aula` first.

<!-- cargo-rdme end -->
