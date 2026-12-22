//! Lists the files of `dist/` for `src/release.rs`, and gives the program the commit of its build. A
//! build with no `dist/` or no git is an error.

use std::fmt::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::{env, fs, io};

fn main() {
    let made = files().and_then(|()| commit());
    if let Err(error) = made {
        println!("cargo::error={error}");
    }
}

/// Writes `files.rs`: the path of each file in `dist/`, and its bytes.
fn files() -> Result<(), String> {
    println!("cargo::rerun-if-changed=dist");
    let dist = Path::new(&variable("CARGO_MANIFEST_DIR")).join("dist");
    // `build:bare` writes this file last.
    if !dist.join("package.json").is_file() {
        let dist = dist.display();
        return Err(format!("{dist} does not have the JavaScript of aula: run `pnpm build:bare`"));
    }
    let mut found = Vec::new();
    walk(&dist, &mut found).map_err(|error| format!("{}: {error}", dist.display()))?;
    found.sort();
    let mut table = format!("static FILES: [(&str, &[u8]); {}] = [\n", found.len());
    for file in &found {
        let name = file.strip_prefix(&dist).expect("a file of the folder");
        writeln!(table, "    ({name:?}, include_bytes!({file:?})),").expect("a text grows");
    }
    table.push_str("];\n");
    let out = Path::new(&variable("OUT_DIR")).join("files.rs");
    fs::write(&out, table).map_err(|error| format!("{}: {error}", out.display()))
}

fn walk(folder: &Path, found: &mut Vec<PathBuf>) -> io::Result<()> {
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        if entry.file_type()?.is_dir() {
            walk(&entry.path(), found)?;
        } else {
            found.push(entry.path());
        }
    }
    Ok(())
}

/// Gives the program `AULA_COMMIT`, the hash of the commit of the checkout.
fn commit() -> Result<(), String> {
    let hash = git(&["rev-parse", "HEAD"])?;
    println!("cargo::rustc-env=AULA_COMMIT={hash}");
    // Git writes this file at each commit and each switch.
    println!("cargo::rerun-if-changed={}", git(&["rev-parse", "--git-path", "logs/HEAD"])?);
    Ok(())
}

fn git(args: &[&str]) -> Result<String, String> {
    let failed = |why: &str| {
        format!("aula needs the commit of its build: `git {}` failed: {why}", args.join(" "))
    };
    let output = Command::new("git").args(args).output().map_err(|e| failed(&e.to_string()))?;
    if !output.status.success() {
        return Err(failed(
            String::from_utf8_lossy(&output.stderr).trim().lines().next().unwrap_or(""),
        ));
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned())
}

fn variable(name: &str) -> String {
    env::var(name).expect("Cargo gives the variable")
}
