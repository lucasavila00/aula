//! The runs of the code of a test.

use std::collections::BTreeMap;
use std::time::Duration;

use aula_runtime::{Files, Limits, Module, Program, RunError};

use crate::support::{Output, host};

pub const MEMORY: usize = 256 << 20;
pub const LIMITS: Limits = Limits::Run { memory: MEMORY, time: Duration::from_secs(10) };

/// Runs the modules `main.js`, with the source `main`, and `more`: the exit code and the output.
pub fn run_with(
    main: &str,
    more: &[(&str, &str)],
    limits: Limits,
    files: impl Files + 'static,
) -> Result<(i32, Output), RunError> {
    run_with_ffmpeg(None, main, more, limits, files)
}

/// As `run_with`. `ffmpeg` is the program that is ffmpeg.
pub fn run_with_ffmpeg(
    ffmpeg: Option<&'static str>,
    main: &str,
    more: &[(&str, &str)],
    limits: Limits,
    files: impl Files + 'static,
) -> Result<(i32, Output), RunError> {
    let modules: BTreeMap<String, Module> = more
        .iter()
        .chain(&[("main.js", main)])
        .map(|(name, source)| ((*name).to_owned(), (*source).to_owned().into()))
        .collect();
    let program = Program { modules: &modules, entry: "main.js", limits };
    let (mut host, output) = host(files);
    host.ffmpeg = ffmpeg;
    let args = ["first".to_owned(), "é".to_owned()];
    program.run(&args, host).map(|code| (code, output))
}

/// Runs `body` as the body of `run`, with the files `files`: the text that it returns.
pub fn text_in(body: &str, files: impl Files + 'static) -> Result<String, RunError> {
    let main = format!(
        "export async function run(args, host) {{
            host.stdout(String(await (async () => {{ {body} }})()));
            return 0;
        }}"
    );
    run_with(&main, &[], LIMITS, files).map(|(_, output)| output.stdout.take())
}
