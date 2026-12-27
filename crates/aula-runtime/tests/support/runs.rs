//! The runs of the code of a test.

use std::collections::BTreeMap;

use aula_runtime::{Module, Program, RunError, RunStop};

use crate::empty::{command, no_files};
use crate::support::{Output, host, program};

/// Runs the module `main.js`, with the source `main`: its output. The command then finds no project, and its error is the
/// last line of the messages.
pub fn run(main: &str) -> Result<Output, RunError> {
    run_until(RunStop::default(), main)
}

/// As `run`, until `stop`.
pub fn run_until(stop: RunStop, main: &str) -> Result<Output, RunError> {
    let modules: BTreeMap<String, Module> =
        BTreeMap::from([("main.js".to_owned(), main.to_owned().into())]);
    let (host, output) = host(no_files());
    let code = Program { stop, ..program(&modules) }.run(&command(), host)?;
    assert_eq!(code, 1, "there is no project");
    Ok(output)
}

/// Runs `body` as the body of a function: the text that it returns.
pub fn text(body: &str) -> Result<String, RunError> {
    let output = run(&format!("console.log(String(await (async () => {{ {body} }})()));"))?;
    let text = output.stdout.take();
    Ok(text.strip_suffix('\n').unwrap_or(&text).to_owned())
}
