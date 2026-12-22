//! The commands of the `aula` program give the output, the files and the exit codes of the Node CLI.

use std::path::Path;
use std::process::Command;

/// Runs `script`, which compares the program with the Node CLI.
fn compare(script: &str) {
    let compared = Command::new("node")
        .arg(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packages").join(script))
        .arg(env!("CARGO_BIN_EXE_aula"))
        .status()
        .expect("node is on PATH");
    assert!(compared.success(), "a command differs: the output above names it");
}

#[test]
fn the_commands_are_those_of_the_node_cli() {
    compare("aula-cli/test/fixtures/bare/commands.ts");
}

#[test]
fn the_downloads_and_narrate_are_those_of_the_node_cli() {
    compare("aula-cli/test/fixtures/bare/network.ts");
}

#[test]
fn export_is_that_of_the_node_cli() {
    compare("aula-cli/test/fixtures/bare/export.ts");
}

#[test]
fn dev_is_that_of_the_node_cli() {
    compare("aula-cli/test/fixtures/bare/dev.ts");
}

#[test]
fn install_is_that_of_the_node_cli() {
    compare("aula-project/test/compare-install.ts");
}

#[test]
fn the_commit_is_that_of_the_checkout() {
    let text = |command: &mut Command| {
        let output = command.output().expect("the program runs");
        assert!(output.status.success());
        String::from_utf8(output.stdout).expect("a text")
    };
    let head = text(Command::new("git").args(["rev-parse", "HEAD"]));
    assert_eq!(text(Command::new(env!("CARGO_BIN_EXE_aula")).arg("--commit")), head);
}
