//! The runs of the code of a test.

use std::collections::BTreeMap;

use aula_runtime::{Files, Module, Program, RunError, RunStop};

use crate::support::{Output, host, program};

/// Runs the modules `main.js`, with the source `main`, and `more`: the exit code and the output.
pub fn run_with(
    main: &str,
    more: &[(&str, &str)],
    files: impl Files + 'static,
) -> Result<(i32, Output), RunError> {
    run_until(RunStop::default(), None, main, more, files)
}

/// As `run_with`, until `stop`. `ffmpeg` is the program that is ffmpeg.
pub fn run_until(
    stop: RunStop,
    ffmpeg: Option<&'static str>,
    main: &str,
    more: &[(&str, &str)],
    files: impl Files + 'static,
) -> Result<(i32, Output), RunError> {
    let modules: BTreeMap<String, Module> = more
        .iter()
        .chain(&[("main.js", main)])
        .map(|(name, source)| ((*name).to_owned(), (*source).to_owned().into()))
        .collect();
    let (mut host, output) = host(files);
    host.ffmpeg = ffmpeg;
    let args = ["first".to_owned(), "é".to_owned()];
    Program { stop, ..program(&modules) }.run(&args, host).map(|code| (code, output))
}

/// Runs `body` as the body of `run`, with the files `files`: the text that it returns.
pub fn text_in(body: &str, files: impl Files + 'static) -> Result<String, RunError> {
    let main = format!(
        "export async function run(args, host) {{
            host.stdout(String(await (async () => {{ {body} }})()));
            return 0;
        }}"
    );
    run_with(&main, &[], files).map(|(_, output)| output.stdout.take())
}
