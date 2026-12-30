//! Lists the files of the release for `src/release.rs`, and gives the program the commit of its build and the version of the
//! TypeScript next to it. A build with no such files or no git is an error.

use std::fmt::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::{env, fs, io};

use serde_json::Value;

fn main() {
    let made = files().and_then(|()| commit()).and_then(|()| typescript());
    if let Err(error) = made {
        println!("cargo::error={error}");
    }
}

/// Writes `files.rs`: the path of each file of the release, and its bytes.
fn files() -> Result<(), String> {
    let release = release();
    println!("cargo::rerun-if-changed={}", release.display());
    // `build:bare` writes this file last.
    if !release.join("package.json").is_file() {
        let release = release.display();
        return Err(format!(
            "{release} does not have the JavaScript of aula: run `pnpm build:bare`"
        ));
    }
    let mut found = Vec::new();
    walk(&release, &mut found).map_err(|error| format!("{}: {error}", release.display()))?;
    found.sort();
    let mut table = format!("static FILES: [(&str, &[u8]); {}] = [\n", found.len());
    for file in &found {
        let name = file.strip_prefix(&release).expect("a file of the folder");
        writeln!(table, "    ({name:?}, include_bytes!({file:?})),").expect("a text grows");
    }
    table.push_str("];\n");
    let out = Path::new(&variable("OUT_DIR")).join("files.rs");
    fs::write(&out, table).map_err(|error| format!("{}: {error}", out.display()))
}

/// The folder of the files of the release. `pnpm build:bare` writes it, and it is in no package.
fn release() -> PathBuf {
    Path::new(&variable("CARGO_MANIFEST_DIR")).join("../../target/aula-files")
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

/// Gives the program `AULA_TYPESCRIPT`, the version of the native TypeScript that the package.json of the release pins. So a
/// program with another TypeScript has another build id.
fn typescript() -> Result<(), String> {
    let manifest = release().join("package.json");
    println!("cargo::rerun-if-changed={}", manifest.display());
    let failed = |why: &str| format!("{}: {why}", manifest.display());
    let text = fs::read_to_string(&manifest).map_err(|error| failed(&error.to_string()))?;
    let json: Value = serde_json::from_str(&text).map_err(|error| failed(&error.to_string()))?;
    // The packages of all the systems have one version.
    let version = json["devDependencies"]["@typescript/typescript-linux-x64"].as_str();
    let version = version.ok_or_else(|| failed("no version of the native TypeScript"))?;
    println!("cargo::rustc-env=AULA_TYPESCRIPT={version}");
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
