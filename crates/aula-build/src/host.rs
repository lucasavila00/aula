//! The object `host` of `run(args, host)`: the functions of the caller (`Host`), as JavaScript has
//! them. An error of the caller is a JavaScript error.

use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use aula_install::StepResult;
use aula_site::bundle::BundleInput;
use aula_site::render::{Clip, Pictures, Ran};
use nix::errno::Errno;
use serde::Serialize;
use serde::de::DeserializeOwned;
use sha2::{Digest, Sha256};

use crate::ffmpeg::cannot_run;
use crate::files::{Files, Kind};
use crate::jobs::{self, Done};
use crate::modules::import_module;
use crate::run::{State, string};
use crate::types::questions;
use crate::web::{IN_HEAP, bytes, method, number, throw_type};
use crate::{Env, bundle, draw, isolates, outside, site, voice, wasm};

pub type Scope<'a, 's, 'i> = &'a mut v8::PinScope<'s, 'i>;
pub type Args<'s> = v8::FunctionCallbackArguments<'s>;
pub type Return<'s> = v8::ReturnValue<'s>;

/// The `Either` of `aula-engine`.
#[derive(Serialize)]
#[serde(tag = "_tag")]
pub enum Either<L, R> {
    Left { left: L },
    Right { right: R },
}

impl<L, R> From<Result<R, L>> for Either<L, R> {
    fn from(result: Result<R, L>) -> Self {
        match result {
            Ok(right) => Self::Right { right },
            Err(left) => Self::Left { left },
        }
    }
}

/// Makes `host`.
pub fn object<'s>(scope: &mut v8::PinScope<'s, '_>) -> v8::Local<'s, v8::Object> {
    let host = v8::Object::new(scope);
    let env = env(scope);
    set(scope, host, "env", env.into());
    method(scope, host, "stdout", stdout);
    method(scope, host, "stderr", stderr);
    method(scope, host, "importModule", import_module);
    method(scope, host, "install", install);
    method(scope, host, "stopping", stopping);
    method(scope, host, "fetch", outside::fetch);
    let fs = files(scope);
    set(scope, host, "fs", fs.into());

    let draw = v8::Object::new(scope);
    method(scope, draw, "pictures", pictures);
    method(scope, draw, "firstFrame", first_frame);
    method(scope, draw, "clip", clip);
    method(scope, draw, "renderer", renderer);
    set(scope, host, "draw", draw.into());
    method(scope, host, "bundle", bundle_repository);
    method(scope, host, "ffmpeg", ffmpeg);
    let site = site::object(scope);
    set(scope, host, "site", site.into());

    let wasm = v8::Object::new(scope);
    method(scope, wasm, "get", wasm::get);
    method(scope, wasm, "keep", wasm::keep);
    set(scope, host, "wasm", wasm.into());
    let voice = v8::Object::new(scope);
    let state = State::of(scope);
    let at_once = state.jobs.at_once(state.free_memory());
    let at_once = v8::Integer::new_from_unsigned(scope, at_once);
    set(scope, voice, "atOnce", at_once.into());
    method(scope, voice, "speak", voice::speak);
    method(scope, voice, "durations", voice::durations);
    method(scope, voice, "loadG2p", voice::load_g2p);
    method(scope, voice, "readG2p", voice::read_g2p);
    set(scope, host, "voice", voice.into());
    if State::of(scope).isolates.is_some() {
        let types = v8::Object::new(scope);
        method(scope, types, "start", questions::start);
        method(scope, types, "bundled", questions::bundled);
        set(scope, host, "types", types.into());
        let isolates = v8::Object::new(scope);
        method(scope, isolates, "add", isolates::add);
        method(scope, isolates, "run", isolates::run);
        set(scope, host, "isolates", isolates.into());
    }
    host
}

/// Makes `fs`.
fn files<'s>(scope: &mut v8::PinScope<'s, '_>) -> v8::Local<'s, v8::Object> {
    let fs = v8::Object::new(scope);
    method(scope, fs, "readFile", read_file);
    method(scope, fs, "writeFile", write_file);
    method(scope, fs, "readdir", readdir);
    method(scope, fs, "stat", stat);
    method(scope, fs, "mkdir", mkdir);
    method(scope, fs, "rm", rm);
    method(scope, fs, "rename", rename);
    method(scope, fs, "realpath", realpath);
    method(scope, fs, "keep", keep);
    fs
}

pub fn set(
    scope: &v8::PinScope<'_, '_>,
    on: v8::Local<'_, v8::Object>,
    name: &str,
    value: v8::Local<'_, v8::Value>,
) {
    let key = string(scope, name).into();
    on.create_data_property(scope, key, value);
}

fn env<'s>(scope: &mut v8::PinScope<'s, '_>) -> v8::Local<'s, v8::Object> {
    let Env { cwd, home, temp, terminal, variables, cloud, .. } = State::of(scope).host.env();
    let env = v8::Object::new(scope);
    for (name, value) in [("cwd", cwd), ("home", home), ("temp", temp)] {
        set(scope, env, name, string(scope, &value).into());
    }
    set(scope, env, "terminal", v8::Boolean::new(scope, terminal).into());
    let all = v8::Object::new(scope);
    for (name, value) in variables {
        set(scope, all, &name, string(scope, &value).into());
    }
    set(scope, env, "variables", all.into());
    if let Some(cloud) = cloud {
        set(scope, env, "cloud", string(scope, &cloud).into());
    }
    env
}

/// Why a function of the host failed: the JavaScript error, as another thread can make it.
#[derive(Clone, Debug)]
pub struct Failure {
    pub code: Option<String>,
    pub message: String,
}

impl Failure {
    /// The failure of the work `call` on a file, with the `code` and the message of Node
    /// (`ENOENT: no such file or directory, open '/a'`).
    pub fn of_file(error: &io::Error, call: &str) -> Self {
        let code = code_of(error).map(|code| format!("{code:?}"));
        Self { code, message: error_text(error, call) }
    }

    /// The JavaScript error.
    pub fn error<'s>(&self, scope: &v8::PinScope<'s, '_>) -> v8::Local<'s, v8::Value> {
        let error = v8::Exception::error(scope, string(scope, &self.message));
        if let (Some(code), Ok(error)) = (&self.code, error.try_cast()) {
            set(scope, error, "code", string(scope, code).into());
        }
        error
    }
}

impl From<String> for Failure {
    fn from(message: String) -> Self {
        Self { code: None, message }
    }
}

/// The value of `result`. With an error, `None`: V8 has it as the exception. `call` is what failed.
pub fn give<T>(scope: &v8::PinScope<'_, '_>, result: io::Result<T>, call: &str) -> Option<T> {
    settled(scope, result.map_err(|error| Failure::of_file(&error, call)))
}

/// As `give`, of a failure that is made.
pub fn settled<T>(scope: &v8::PinScope<'_, '_>, result: Result<T, Failure>) -> Option<T> {
    result
        .inspect_err(|failure| {
            scope.throw_exception(failure.error(scope));
        })
        .ok()
}

/// The error of the system that `error` is.
pub fn code_of(error: &io::Error) -> Option<Errno> {
    // `Folders` refuses a path with no error of the system.
    let refused = error.kind() == ErrorKind::PermissionDenied;
    error.raw_os_error().or(refused.then_some(Errno::EACCES as i32)).map(Errno::from_raw)
}

/// The message that Node gives for `error`: `ENOENT: no such file or directory, open '/a'`. `call` is
/// what failed.
#[must_use]
pub fn error_text(error: &io::Error, call: &str) -> String {
    match code_of(error) {
        Some(code) => format!("{code:?}: {}, {call}", message_of(code)),
        None => format!("{error}, {call}"),
    }
}

/// The text of Node for `code`. It is the text of the system in lower case, but for some codes.
fn message_of(code: Errno) -> String {
    match code {
        Errno::EBUSY => "resource busy or locked",
        Errno::EEXIST => "file already exists",
        Errno::EISDIR => "illegal operation on a directory",
        Errno::ELOOP => "too many symbolic links encountered",
        Errno::ENAMETOOLONG => "name too long",
        Errno::EXDEV => "cross-device link not permitted",
        _ => return code.desc().to_lowercase(),
    }
    .to_owned()
}

/// What is at `path`, and its size. `None`: nothing is there.
pub fn look(files: &dyn Files, path: &Path, follow: bool) -> io::Result<Option<(Kind, u64)>> {
    match files.stat(path, follow) {
        Err(error) if matches!(error.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => {
            Ok(None)
        }
        found => found.map(Some),
    }
}

/// The argument `i`, a text.
pub fn text(scope: &v8::PinScope<'_, '_>, args: &Args<'_>, i: i32) -> Option<String> {
    let text = args.get(i);
    if text.is_string() {
        return Some(text.to_rust_string_lossy(scope));
    }
    throw_type(scope, &format!("the argument {} of the host function is not a string", i + 1));
    None
}

/// Does `work` with the files of the caller and the path of the first argument. `call` is its name in
/// the message of an error.
fn with_path<T>(
    scope: Scope<'_, '_, '_>,
    args: &Args<'_>,
    call: &str,
    work: impl FnOnce(&dyn Files, &Path) -> io::Result<T>,
) -> Option<T> {
    let path = PathBuf::from(text(scope, args, 0)?);
    let done = work(&*State::of(scope).files, &path);
    give(scope, done, &format!("{call} '{}'", path.display()))
}

fn stdout(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    if let Some(text) = text(scope, &args, 0) {
        let written = State::of(scope).say(&text, false);
        settled(scope, written);
    }
}

fn stderr(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    if let Some(text) = text(scope, &args, 0) {
        let written = State::of(scope).say(&text, true);
        settled(scope, written);
    }
}

/// `install(folder, version, dryRun)`: the lines, and the code, the message and the fix of each error.
fn install(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let (Some(folder), Some(version)) = (text(scope, &args, 0), text(scope, &args, 1)) else {
        return;
    };
    let done = State::of(scope).host.install(&folder, &version, args.get(2).is_true());
    let Some(StepResult { lines, failed }) = give(scope, done, "install") else { return };
    let lines: Vec<v8::Local<'_, v8::Value>> =
        lines.iter().map(|line| string(scope, line).into()).collect();
    let failed: Vec<v8::Local<'_, v8::Value>> = failed
        .into_iter()
        .map(|one| {
            let error = v8::Object::new(scope);
            set(scope, error, "message", string(scope, &one.message).into());
            for (name, value) in [("code", one.code), ("hint", one.hint)] {
                if let Some(value) = value {
                    set(scope, error, name, string(scope, &value).into());
                }
            }
            error.into()
        })
        .collect();
    let result = v8::Object::new(scope);
    set(scope, result, "lines", v8::Array::new_with_elements(scope, &lines).into());
    set(scope, result, "failed", v8::Array::new_with_elements(scope, &failed).into());
    given.set(result.into());
}

fn stopping(scope: Scope<'_, '_, '_>, _: Args<'_>, mut given: Return<'_>) {
    let asked = State::of(scope).host.stopping();
    if let Some(asked) = give(scope, asked, "stopping") {
        given.set_bool(asked);
    }
}

/// The bytes of the file `path`.
pub fn read(files: &dyn Files, path: &str) -> Result<Vec<u8>, Failure> {
    files.read(Path::new(path)).map_err(|error| {
        // Node opens a folder, and then cannot read it.
        let folder = error.kind() == ErrorKind::IsADirectory;
        let call = if folder { "read".to_owned() } else { format!("open '{path}'") };
        Failure::of_file(&error, &call)
    })
}

fn read_file(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let Some(path) = text(scope, &args, 0) else { return };
    let file = read(&*State::of(scope).files, &path);
    if let Some(file) = settled(scope, file)
        && let Some(file) = bytes(scope, &file)
    {
        given.set(file.into());
    }
}

fn write_file(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    let Ok(file) = v8::Local::<v8::Uint8Array>::try_from(args.get(1)) else {
        return throw_type(scope, "fs.writeFile: give a Uint8Array");
    };
    let mut storage = [0; IN_HEAP];
    let file = file.get_contents(&mut storage);
    if only_first(scope).is_none() {
        return;
    }
    with_path(scope, &args, "open", |files, path| files.write(path, file));
}

/// Refuses a change by another isolate than the first one of the run. `None`: V8 has the exception.
pub fn only_first(scope: Scope<'_, '_, '_>) -> Option<()> {
    let first = State::of(scope).isolates.is_some();
    let refused = || "only the first isolate of a run does this".to_owned().into();
    settled(scope, first.then_some(()).ok_or_else(refused))
}

/// `keep(path, bytes)`: writes a whole file, and the folder that has it. Another process sees the whole file, or the one
/// that was there. Each isolate of a run can do it.
fn keep(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    let Some(path) = text(scope, &args, 0) else { return };
    let Ok(file) = v8::Local::<v8::Uint8Array>::try_from(args.get(1)) else {
        return throw_type(scope, "fs.keep: give a Uint8Array");
    };
    let file = file.get_contents(&mut [0; IN_HEAP]).to_vec();
    let kept = write_whole(&*State::of(scope).files, Path::new(&path), &file);
    settled(scope, kept);
}

fn write_whole(files: &dyn Files, path: &Path, bytes: &[u8]) -> Result<(), Failure> {
    let failed = |call: &str, at: &Path| {
        let call = format!("{call} '{}'", at.display());
        move |error: io::Error| Failure::of_file(&error, &call)
    };
    let folder = path.parent().unwrap_or(Path::new("/"));
    let mut random = [0; 8];
    getrandom::fill(&mut random).map_err(|error| error.to_string())?;
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let made = folder.join(format!(".{name}.{:016x}", u64::from_ne_bytes(random)));
    files.make_folder(folder).map_err(failed("mkdir", folder))?;
    files.write(&made, bytes).map_err(failed("open", &made))?;
    files.rename(&made, path).map_err(failed("rename", &made))
}

fn name_of(kind: Kind) -> &'static str {
    match kind {
        Kind::File => "file",
        Kind::Folder => "folder",
        Kind::Link => "link",
    }
}

/// `readdir(path)`, in the order of the names, as Node.
fn readdir(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let Some(mut all) = with_path(scope, &args, "scandir", |files, path| files.list(path)) else {
        return;
    };
    all.sort_by(|(a, _), (b, _)| a.cmp(b));
    let all: Vec<v8::Local<'_, v8::Value>> = all
        .into_iter()
        .map(|(name, kind)| {
            let entry = v8::Object::new(scope);
            set(scope, entry, "name", string(scope, &name).into());
            set(scope, entry, "kind", string(scope, name_of(kind)).into());
            entry.into()
        })
        .collect();
    given.set(v8::Array::new_with_elements(scope, &all).into());
}

fn stat(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    match with_path(scope, &args, "stat", |files, path| look(files, path, true)) {
        Some(Some((kind, size))) => {
            let found = v8::Object::new(scope);
            set(scope, found, "kind", string(scope, name_of(kind)).into());
            set(scope, found, "size", number(scope, size).into());
            given.set(found.into());
        }
        Some(None) => given.set_null(),
        None => {}
    }
}

fn mkdir(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    if only_first(scope).is_none() {
        return;
    }
    with_path(scope, &args, "mkdir", |files, path| files.make_folder(path));
}

/// `rm(path)`: a path where nothing is stays so. A link goes, and not its target.
fn rm(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    if only_first(scope).is_none() {
        return;
    }
    match with_path(scope, &args, "lstat", |files, path| look(files, path, false)) {
        Some(Some((Kind::Folder, _))) => {
            with_path(scope, &args, "rmdir", |files, path| files.remove_folder(path));
        }
        Some(Some(_)) => {
            with_path(scope, &args, "unlink", |files, path| files.remove_file(path));
        }
        Some(None) | None => {}
    }
}

fn rename(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    if let (Some(from), Some(to)) = (text(scope, &args, 0), text(scope, &args, 1)) {
        if only_first(scope).is_none() {
            return;
        }
        let done = State::of(scope).files.rename(Path::new(&from), Path::new(&to));
        give(scope, done, &format!("rename '{from}' -> '{to}'"));
    }
}

fn realpath(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let Some(path) = text(scope, &args, 0) else { return };
    let files = Arc::clone(&State::of(scope).files);
    let real = files.real(Path::new(&path));
    // Node looks at a link, and then at its target.
    let call = if files.stat(Path::new(&path), false).is_ok() { "stat" } else { "lstat" };
    if let Some(real) = give(scope, real, &format!("{call} '{path}'")) {
        given.set(string(scope, &real.to_string_lossy()).into());
    }
}

/// The first argument of the function `name`, as JSON gives it. `None`: V8 has the exception.
pub fn json<T: DeserializeOwned>(
    scope: Scope<'_, '_, '_>,
    args: &Args<'_>,
    name: &str,
) -> Option<T> {
    from_json(scope, args.get(0), name)
}

/// The value of `value`, an argument of the function `name`, as `json` gives it.
pub fn from_json<T: DeserializeOwned>(
    scope: Scope<'_, '_, '_>,
    value: v8::Local<'_, v8::Value>,
    name: &str,
) -> Option<T> {
    let value = v8::json::stringify(scope, value)?;
    serde_json::from_str(&value.to_rust_string_lossy(scope))
        .inspect_err(|error| throw_type(scope, &format!("{name}: {error}")))
        .ok()
}

/// `draw.pictures(job)`: a promise of the path of the contact sheet.
fn pictures(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let Some(job) = json::<Pictures>(scope, &args, "draw.pictures") else { return };
    if only_first(scope).is_none() {
        return;
    }
    let files = Arc::clone(&State::of(scope).files);
    jobs::start(scope, given, move |stop| draw::pictures(&*files, &job, stop).map(Done::Text));
}

/// `draw.firstFrame(scene)`: a promise of the PNG file.
fn first_frame(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let Some(scene) = text(scope, &args, 0) else { return };
    let files = Arc::clone(&State::of(scope).files);
    jobs::start(scope, given, move |_| draw::first_frame(&*files, &scene).map(Done::Bytes));
}

/// `bundle(repository)`: a promise of the bundle, or of the errors of the repository.
fn bundle_repository(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let Some(input) = json::<BundleInput>(scope, &args, "bundle") else { return };
    let State { host, files, .. } = State::of(scope);
    let (cores, files) = (host.env().cores, Arc::clone(files));
    jobs::start(scope, given, move |_| {
        let bundle = Either::from(bundle::bundle(files, &input, cores)?);
        serde_json::to_string(&bundle).map(Done::Json).map_err(|error| error.to_string().into())
    });
}

/// The value of the promise of a job that ran ffmpeg.
fn ended(ran: Option<Ran>) -> Result<Done, Failure> {
    serde_json::to_string(&ran).map(Done::Json).map_err(|error| error.to_string().into())
}

/// `draw.clip(job)`: a promise of how ffmpeg ended, or null.
fn clip(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let Some(job) = json::<Clip>(scope, &args, "draw.clip") else { return };
    if only_first(scope).is_none() {
        return;
    }
    let State { host, files, .. } = State::of(scope);
    let (command, files) = (host.ffmpeg(), Arc::clone(files));
    jobs::start(scope, given, move |stop| {
        let command = command.map_err(|error| cannot_run(&error))?;
        ended(draw::clip(&*files, &job, command, stop)?)
    });
}

/// `draw.renderer()`: a promise of the SHA-256 of this program. The code that draws is in it.
fn renderer(scope: Scope<'_, '_, '_>, _: Args<'_>, given: Return<'_>) {
    jobs::start(scope, given, |_| {
        let program = std::env::current_exe().and_then(std::fs::read);
        let program = program.map_err(|error| Failure::of_file(&error, "the program"))?;
        Ok(Done::Bytes(Sha256::digest(program).to_vec()))
    });
}

/// `ffmpeg(args)`: a promise of how ffmpeg ended, or null.
fn ffmpeg(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let Some(args) = json::<Vec<String>>(scope, &args, "ffmpeg") else { return };
    if only_first(scope).is_none() {
        return;
    }
    let command = State::of(scope).host.ffmpeg();
    jobs::start(scope, given, move |stop| {
        let mut command = command.map_err(|error| cannot_run(&error))?;
        command.args(args);
        ended(stop.run(command, None)?)
    });
}
