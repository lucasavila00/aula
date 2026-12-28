# aula-cloud-build

<!-- cargo-rdme start -->

The build runner of aula-cloud: builds the videos of a commit with the aula program that the project
pins.

It is a separate crate because it is only the build. It has no HTTP server, no database and no queue:
the server that uses it says which commit to build and what to do with the result. The contract between
the server and the program is [`docs/contracts/build-play.md`](../../docs/contracts/build-play.md).

### The calls

| Function | What it gives |
| --- | --- |
| `build` | The videos of a commit with the folder of their files, or why there is none |
| `player` | The files of the player of the program, and their list |
| `program` | The program of a version of aula |
| `export` | The MP4 file of a video, from its saved files |

```rust
use aula_cloud_build::{Commit, Event, Install, Work, build, player};
let work = Work::new(tempfile::tempdir()?)?;
let report = build(&install, commit, &work, |event| match event {
    Event::Started(step) => println!("{}", step.name()),
    Event::Line(line) => println!("  {line}"),
})
.await;
let site = report.result?;
let folder = Work::new(tempfile::tempdir()?)?;
let list = player(&install, &site, &folder, &mut |line| println!("  {line}")).await?;
println!("{} videos, {} files of the player", site.built.videos.len(), list.files.len());
```

### The steps

The caller gets each step when it starts. The web app shows its name.

| Step | What it does |
| --- | --- |
| `git checkout` | Writes the files of the commit in the work folder. |
| `npm ci` | Gets each package of `package-lock.json` from npm, checks its `integrity` and unpacks it. There is no npm and no Node, and no install script runs. |
| `aula program` | Gets the program of the version from its npm package and checks the `integrity` of the registry. It never takes the program from the packages of the project. The server keeps each program: a second build of the same version downloads nothing. A program that is not there is downloaded again. |
| `build` | Starts `aula build-cloud`, which checks the videos, speaks the new sentences and saves each video, at the same time. |

### The lines

The caller gets each line of a step at the moment that it comes: those that the aula program prints, and those of
the steps that the runner does itself. The code of a video can print, so a line can have any text. The runner
keeps no line: it reads the output as fast as it comes, and cuts a line after 4,000 bytes.

The errors of a program that fails are what it wrote on stderr. Its progress is on stdout.

### The work folder

The caller gives an empty folder for each build and removes it at the end. It has the project, the temporary folder of
the program, and `out`: the folder that `aula build-cloud` writes. Two builds never share this folder.

### The asset cache

All builds share one asset cache, the folder `cache` of the install. It has the CDN files (the voice weights), the speech
of each sentence, the times of its words, the check, the drawing and the final sound of each chapter, and the parts of the MP4
files. The program gets the CDN files from the server, at `<app>/aula-cdn/<key>`.
Each file there is complete when it has its name. The other files have a lock, so two builds at the same time make each
sentence, each check, each drawing and each final sound one time: the second one waits for the first one. A build that is killed loses only the work that
it did not end, and the next one does it. A build that finds no cache makes all of it again.
The git + build server removes the results that no build or export used for a long time.

### The sandbox

`aula build-cloud` runs the code of the videos, always in the sandbox of aula. The runner starts it with an empty
environment. The code then reaches the folder of the project, the temporary folder of the command and the origin of the
web app, and it reads the CDN files. It reaches nothing else: not `out`, not the speech, and not the speech server
([ADR 45](../../docs/adr/45-files-of-the-cli-and-the-cloud.md)).

### The limits

`Install::max_memory` is the most memory of a build and of an export. The runner writes it as `limits.maxMemoryGigabytes` in the settings
file of a computer, in the home folder of the run. So the program reads its limit in one way, on a computer and on a
server. It starts less work at the same time when the limit is small, and it ends a run that goes over it. It looks every
5 seconds, and a run can get more memory between two looks. So give the container of the server more memory than the runs
at the same time can have: the system can stop the server when its container is full.

`aula build-cloud` has 60 minutes. An export has no limit of its time.
The runner has no limit of its own. There is no limit of the disk.

`aula export-cloud` starts `ffmpeg`, which must be on the `PATH` of the server. The two get only the `PATH` and the folders
of the run.

### The processes

`git` and the aula program each lead a process group of their own. When a run ends for any reason (its end,
or a drop of the build by the caller), the runner kills the group, so no process of a build stays. Each file step runs
in a thread of its own, and a drop does not wait for it: it ends by itself. The last one that uses the work folder
removes it.

### Work on this crate

`pnpm test rust-cloud` runs the tests. They start `target/aula`: run `pnpm build:aula` first.

<!-- cargo-rdme end -->
