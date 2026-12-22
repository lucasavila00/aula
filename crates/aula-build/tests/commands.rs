//! The commands of aula in the isolate give the output, the files and the exit codes of the Node CLI.
//! With no argument, this program runs `commands.ts`, which compares them, with itself as the host:
//! `<this program> <package> <arg> …` is `aula <arg> …`.

use std::collections::BTreeMap;
use std::io::{self, BufRead, IsTerminal, Write};
use std::path::Path;
use std::process::{Command, ExitCode};
use std::sync::Arc;
use std::time::Duration;
use std::{env, fs, thread};

use aula_build::{Disk, Env, Files, Host, Program};

struct Terminal;

impl Host for Terminal {
    fn env(&self) -> Env {
        let text = |path: &Path| path.display().to_string();
        Env {
            cwd: text(&env::current_dir().expect("a current folder")),
            home: text(&env::home_dir().expect("a home folder")),
            temp: text(&env::temp_dir()),
            cores: thread::available_parallelism().map_or(1, |cores| cores.get() as u32),
            terminal: io::stderr().is_terminal(),
            variables: env::vars().collect(),
        }
    }
    fn free_memory(&self) -> u64 {
        8 << 30
    }
    fn stdout(&mut self, text: &str) -> io::Result<()> {
        let mut out = io::stdout().lock();
        out.write_all(text.as_bytes())?;
        out.flush()
    }
    fn stderr(&mut self, text: &str) -> io::Result<()> {
        io::stderr().write_all(text.as_bytes())
    }
    fn read_line(&mut self) -> io::Result<Option<String>> {
        io::stdin().lock().lines().next().transpose()
    }
    fn files(&self) -> Arc<dyn Files> {
        Arc::new(Disk)
    }
    fn ffmpeg(&self) -> io::Result<Command> {
        Ok(Command::new("ffmpeg"))
    }
}

/// Runs `aula <args>` with the code in the folder `package`.
fn aula(package: &str, args: &[String]) -> u8 {
    let entry = format!("{package}/dist/src/run.js");
    let source = fs::read_to_string(&entry).expect("the package has its entry");
    let program = Program {
        modules: &BTreeMap::from([(entry.clone(), source)]),
        entry: &entry,
        memory: 4 << 30,
        time: Duration::from_secs(120),
    };
    let code = program.run(args, Terminal).unwrap_or_else(|error| panic!("{error}"));
    u8::try_from(code).expect("an exit code is a byte")
}

fn main() -> ExitCode {
    let args: Vec<String> = env::args().skip(1).collect();
    if let [package, args @ ..] = &args[..]
        && !package.starts_with('-')
    {
        return aula(package, args).into();
    }
    let commands = "../../packages/aula-cli/test/fixtures/bare/commands.ts";
    let compared = Command::new("node")
        .arg(Path::new(env!("CARGO_MANIFEST_DIR")).join(commands))
        .arg(env::current_exe().expect("the path of this program"))
        .status()
        .expect("node is on PATH");
    if compared.success() { ExitCode::SUCCESS } else { ExitCode::FAILURE }
}
