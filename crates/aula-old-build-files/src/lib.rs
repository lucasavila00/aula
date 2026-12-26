//! Deletes the files of old Rust builds from `target/` of this repository.
//!
//! Cargo puts each build of a crate in its own folder, `build/<package>/<hash>/`. The hash changes with the
//! dependencies, their features and the options of the compiler. Cargo never deletes the folder of the old hash.
//!
//! `pnpm check:static` (packages/dev-scripts/check-static.ts) runs this program after its last Cargo command, so
//! each push runs it. CI does not: its cache of `target/` has rules of its own. There is no command to learn and no
//! setting.
//!
//! What stays:
//!
//! - the newest build of each library, program, test and document of our crates;
//! - each build that one of these uses, directly or through other crates.
//!
//! The rest goes, and so do the old folders of `incremental/`. A crate, a test or a program whose source file is no
//! longer there does not count as ours.
//!
//! To find what a build uses, the program reads the fingerprints of Cargo (`build/<package>/<hash>/fingerprint/`).
//! Their format is internal to Cargo, and `rust-toolchain.toml` fixes the version of Cargo. When the format is another
//! one, the program stops with an error and deletes nothing, and the test of this crate fails.
//!
//! While a Cargo command builds in `target/`, the program deletes nothing. It holds Cargo's own lock, so a build that
//! starts later waits for it.

use std::collections::{HashMap, HashSet};
use std::fs::{self, DirEntry, File, TryLockError};
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use serde::Deserialize;
use serde::de::IgnoredAny;

/// A dependency in a fingerprint: `[package, name, public, hash]`.
#[derive(Deserialize)]
#[serde(from = "(u64, IgnoredAny, IgnoredAny, u64)")]
struct Dependency {
    /// The hash of its package.
    package: u64,
    /// The hash of its fingerprint.
    hash: u64,
}

impl From<(u64, IgnoredAny, IgnoredAny, u64)> for Dependency {
    fn from((package, _, _, hash): (u64, IgnoredAny, IgnoredAny, u64)) -> Self {
        Self { package, hash }
    }
}

/// The part of a fingerprint of Cargo that this program reads.
#[derive(Deserialize)]
struct Fingerprint {
    deps: Vec<Dependency>,
}

/// One finished build: the fingerprint `<name>.json` of a build folder.
struct Build {
    /// What it is, for example `lib-serde` or `test-integration-test-isolates`.
    name: String,
    time: SystemTime,
    dependencies: Vec<Dependency>,
}

/// A folder `build/<package>/<hash>/`.
struct Unit {
    path: PathBuf,
    /// The folder of the target and the profile, for example `target/debug`.
    profile: usize,
    package: String,
    builds: Vec<Build>,
    /// The code is that of a file of this repository, which is still there.
    ours: bool,
    /// What the compiler made: only the types (`cargo check`), the same with Clippy, or all the code.
    mode: Mode,
}

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
enum Mode {
    Check,
    Clippy,
    Code,
}

fn invalid(path: &Path, why: &str) -> io::Error {
    io::Error::new(
        ErrorKind::InvalidData,
        format!("{}: {why}. Nothing was deleted.", path.display()),
    )
}

/// The entries of a folder: none when there is no such folder. A link to a folder is not a folder.
fn entries(folder: &Path) -> io::Result<Vec<DirEntry>> {
    match fs::symlink_metadata(folder) {
        Ok(metadata) if metadata.is_dir() => fs::read_dir(folder)?.collect(),
        Ok(_) => Ok(Vec::new()),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(Vec::new()),
        Err(error) => Err(error),
    }
}

fn folders(folder: &Path) -> io::Result<Vec<PathBuf>> {
    let mut found = Vec::new();
    for entry in entries(folder)? {
        if entry.file_type()?.is_dir() {
            found.push(entry.path());
        }
    }
    Ok(found)
}

fn name(path: &Path) -> String {
    path.file_name().unwrap_or_default().to_string_lossy().into_owned()
}

/// The folders of Cargo's builds: `target/<profile>` and `target/<target>/<profile>`.
fn profiles(target: &Path) -> io::Result<Vec<PathBuf>> {
    let mut all = folders(target)?;
    for folder in folders(target)? {
        all.extend(folders(&folder)?);
    }
    all.retain(|folder| folder.join("build").is_dir() && folder.join(".cargo-lock").is_file());
    Ok(all)
}

/// The locks of all the folders, or `None` when a Cargo command has one. Each Cargo command that builds holds
/// `.cargo-lock` until its last file is there.
fn lock(profiles: &[PathBuf]) -> io::Result<Option<Vec<File>>> {
    let mut locks = Vec::new();
    for profile in profiles {
        let file = File::options().write(true).open(profile.join(".cargo-lock"))?;
        match file.try_lock() {
            Ok(()) => locks.push(file),
            Err(TryLockError::WouldBlock) => return Ok(None),
            Err(TryLockError::Error(error)) => return Err(error),
        }
    }
    Ok(Some(locks))
}

/// The finished builds of a build folder, with the hash of each fingerprint.
fn builds(unit: &Path) -> io::Result<Vec<(u64, Build)>> {
    let mut found = Vec::new();
    let folder = unit.join("fingerprint");
    for entry in entries(&folder)? {
        let json = entry.path();
        if json.extension().is_none_or(|extension| extension != "json") {
            continue;
        }
        // The file `<name>` has the hash. It is not there, or empty, when the build did not end.
        let hash = json.with_extension("");
        let Ok(text) = fs::read_to_string(&hash) else { continue };
        if text.is_empty() {
            continue;
        }
        // Cargo writes the bytes of the number in hex, the lowest byte first.
        let number = u64::from_str_radix(&text, 16)
            .map_err(|_| invalid(&hash, "this is not a fingerprint"))?;
        let Fingerprint { deps } = serde_json::from_slice(&fs::read(&json)?)
            .map_err(|error| invalid(&json, &format!("this is not a fingerprint: {error}")))?;
        let time = fs::metadata(&hash)?.modified()?;
        found.push((number.swap_bytes(), Build { name: name(&hash), time, dependencies: deps }));
    }
    Ok(found)
}

/// Whether the code is ours, and what the compiler made. The file `out/<name>.d` lists the source files: those of this
/// repository have a path from its root.
fn output(root: &Path, unit: &Path) -> io::Result<(bool, Mode)> {
    // A run of a build script: `out/` has the files that the script wrote.
    if unit.join("run").is_dir() {
        return Ok((false, Mode::Code));
    }
    let (mut ours, mut clippy, mut types, mut code) = (false, false, false, false);
    for entry in entries(&unit.join("out"))? {
        match entry.path().extension().and_then(|extension| extension.to_str()) {
            Some("d") => {
                let text = fs::read_to_string(entry.path())?;
                let source = text
                    .lines()
                    .next()
                    .and_then(|line| line.split_once(": "))
                    .map(|(_, files)| files);
                let source = source.and_then(|files| files.split(' ').next()).map(Path::new);
                ours |= source
                    .is_some_and(|source| source.is_relative() && root.join(source).is_file());
                clippy |= text.contains("env-dep:CLIPPY_ARGS");
            }
            Some("rmeta") => types = true,
            _ => code = true,
        }
    }
    let mode = match (types && !code, clippy) {
        (true, true) => Mode::Clippy,
        (true, false) => Mode::Check,
        (false, _) => Mode::Code,
    };
    Ok((ours, mode))
}

/// The indexes of the units that stay.
fn in_use(units: &[Unit], by_hash: &HashMap<u64, Vec<usize>>) -> HashSet<usize> {
    let our_packages: HashSet<&str> =
        units.iter().filter(|unit| unit.ours).map(|unit| unit.package.as_str()).collect();
    let mut newest: HashMap<_, (SystemTime, usize)> = HashMap::new();
    // When the environment of a build script changes, its fingerprint changes too, and what uses it has the old hash
    // until its next build. Then all the builds of that package stay.
    let mut packages: HashMap<u64, HashSet<&str>> = HashMap::new();
    for (index, unit) in units.iter().enumerate() {
        for build in &unit.builds {
            for Dependency { package, hash } in &build.dependencies {
                for &used in by_hash.get(hash).into_iter().flatten() {
                    packages.entry(*package).or_default().insert(&units[used].package);
                }
            }
            // The documents have no list of source files.
            let ours = unit.ours
                || build.name.starts_with("doc-") && our_packages.contains(unit.package.as_str());
            if ours {
                let key = (unit.profile, &unit.package, &build.name, unit.mode);
                let first = newest.entry(key).or_insert((build.time, index));
                if first.0 < build.time {
                    *first = (build.time, index);
                }
            }
        }
    }
    let mut stay = HashSet::new();
    let mut next: Vec<usize> = newest.into_values().map(|(_, index)| index).collect();
    while let Some(index) = next.pop() {
        if !stay.insert(index) {
            continue;
        }
        for Dependency { package, hash } in
            units[index].builds.iter().flat_map(|build| &build.dependencies)
        {
            if let Some(used) = by_hash.get(hash) {
                next.extend(used);
            } else if let Some(names) = packages.get(package) {
                next.extend(
                    (0..units.len()).filter(|&other| names.contains(units[other].package.as_str())),
                );
            }
        }
    }
    stay
}

/// The name of the crate of a build, as `incremental/` has it: `test-lib-aula_site` is `aula_site`.
fn crate_name(build: &str) -> String {
    let mut name = build;
    for prefix in
        ["test-", "bench-", "lib-", "bin-", "integration-test-", "example-", "build-script-"]
    {
        name = name.strip_prefix(prefix).unwrap_or(name);
    }
    name.replace('-', "_")
}

/// The old folders `incremental/<crate>-<hash>` of a profile. Their hash is not that of `build/`: for each crate, as many
/// of the newest folders stay as there are builds of it that stay.
fn old_incremental(profile: &Path, crates: &HashMap<String, usize>) -> io::Result<Vec<PathBuf>> {
    let mut by_crate: HashMap<String, Vec<(SystemTime, PathBuf)>> = HashMap::new();
    for folder in folders(&profile.join("incremental"))? {
        let time = fs::metadata(&folder)?.modified()?;
        if let Some((name, _)) = name(&folder).rsplit_once('-') {
            by_crate.entry(name.to_owned()).or_default().push((time, folder));
        }
    }
    let mut old = Vec::new();
    for (name, mut found) in by_crate {
        found.sort_by(|a, b| b.cmp(a));
        old.extend(
            found
                .into_iter()
                .skip(crates.get(&name).copied().unwrap_or(0))
                .map(|(_, folder)| folder),
        );
    }
    Ok(old)
}

/// Deletes the old build files of the repository at `root`: the number of the deleted folders, or `None` when a Cargo
/// command builds at the same time.
///
/// # Errors
///
/// When a file cannot be read or deleted, or when the fingerprints of Cargo have another format.
pub fn delete_old_build_files(root: &Path) -> io::Result<Option<usize>> {
    let profiles = profiles(&root.join("target"))?;
    let Some(_locks) = lock(&profiles)? else { return Ok(None) };
    let mut units = Vec::new();
    let mut by_hash: HashMap<u64, Vec<usize>> = HashMap::new();
    for (profile, folder) in profiles.iter().enumerate() {
        for package in folders(&folder.join("build"))? {
            for path in folders(&package)? {
                // Not a build: the library of V8 is in `build/gn_out/obj/`.
                let hash = name(&path);
                if hash.len() != 16 || !hash.bytes().all(|byte| byte.is_ascii_hexdigit()) {
                    continue;
                }
                let mut finished = Vec::new();
                for (hash, build) in builds(&path)? {
                    by_hash.entry(hash).or_default().push(units.len());
                    finished.push(build);
                }
                let (ours, mode) = output(root, &path)?;
                units.push(Unit {
                    path,
                    profile,
                    package: name(&package),
                    builds: finished,
                    ours,
                    mode,
                });
            }
        }
    }
    let stay = in_use(&units, &by_hash);
    let mut crates = vec![HashMap::new(); profiles.len()];
    for &index in &stay {
        for build in &units[index].builds {
            *crates[units[index].profile].entry(crate_name(&build.name)).or_insert(0) += 1;
        }
    }
    let mut old: Vec<PathBuf> = units
        .into_iter()
        .enumerate()
        .filter(|(index, _)| !stay.contains(index))
        .map(|(_, unit)| unit.path)
        .collect();
    for (profile, crates) in profiles.iter().zip(&crates) {
        old.extend(old_incremental(profile, crates)?);
    }
    for folder in &old {
        fs::remove_dir_all(folder)?;
    }
    Ok(Some(old.len()))
}
