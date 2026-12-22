//! The object `host` of `run(args, host)`: the functions of the caller (`Host`), as JavaScript has
//! them. An error of the caller is a JavaScript error.

use std::io;
use std::path::{Path, PathBuf};

use nix::errno::Errno;

use crate::Env;
use crate::files::{Files, Kind};
use crate::modules::import_module;
use crate::run::{State, string};
use crate::web::{IN_HEAP, bytes, method, number, throw_type};

type Scope<'a, 's, 'i> = &'a mut v8::PinScope<'s, 'i>;
type Args<'s> = v8::FunctionCallbackArguments<'s>;
type Return<'s> = v8::ReturnValue<'s>;

/// Makes `host`.
pub fn object<'s>(scope: &mut v8::PinScope<'s, '_>) -> v8::Local<'s, v8::Object> {
    let host = v8::Object::new(scope);
    let env = env(scope);
    set(scope, host, "env", env.into());
    method(scope, host, "stdout", stdout);
    method(scope, host, "stderr", stderr);
    method(scope, host, "readLine", read_line);
    method(scope, host, "importModule", import_module);

    let fs = v8::Object::new(scope);
    method(scope, fs, "readFile", read_file);
    method(scope, fs, "writeFile", write_file);
    method(scope, fs, "readdir", readdir);
    method(scope, fs, "stat", stat);
    method(scope, fs, "mkdir", mkdir);
    method(scope, fs, "rm", rm);
    method(scope, fs, "rename", rename);
    method(scope, fs, "realpath", realpath);
    method(scope, fs, "symlink", symlink);
    set(scope, host, "fs", fs.into());
    host
}

fn set(
    scope: &v8::PinScope<'_, '_>,
    on: v8::Local<'_, v8::Object>,
    name: &str,
    value: v8::Local<'_, v8::Value>,
) {
    let key = string(scope, name).into();
    on.create_data_property(scope, key, value);
}

fn env<'s>(scope: &mut v8::PinScope<'s, '_>) -> v8::Local<'s, v8::Object> {
    let Env { cwd, home, temp, cores, terminal, variables } = State::of(scope).host.env();
    let env = v8::Object::new(scope);
    for (name, value) in [("cwd", cwd), ("home", home), ("temp", temp)] {
        set(scope, env, name, string(scope, &value).into());
    }
    set(scope, env, "cores", number(scope, cores.into()).into());
    set(scope, env, "terminal", v8::Boolean::new(scope, terminal).into());
    let all = v8::Object::new(scope);
    for (name, value) in variables {
        set(scope, all, &name, string(scope, &value).into());
    }
    set(scope, env, "variables", all.into());
    method(scope, env, "freeMemory", free_memory);
    env
}

/// The value of `result`. With an error, `None`: V8 has it as the exception, with its `code` and with
/// the path that it is about.
pub fn give<T>(
    scope: &v8::PinScope<'_, '_>,
    result: io::Result<T>,
    path: Option<&Path>,
) -> Option<T> {
    result
        .inspect_err(|error| {
            let path = path.map_or_else(String::new, |path| format!("{}: ", path.display()));
            let thrown = v8::Exception::error(scope, string(scope, &format!("{path}{error}")));
            if let (Some(code), Ok(thrown)) = (code_of(error), thrown.try_cast()) {
                set(scope, thrown, "code", string(scope, &code).into());
            }
            scope.throw_exception(thrown);
        })
        .ok()
}

/// The `code` that Node gives to `error`: the name of the error of the system. `Folders` refuses a path
/// with no error of the system.
fn code_of(error: &io::Error) -> Option<String> {
    let refused = error.kind() == io::ErrorKind::PermissionDenied;
    let number = error.raw_os_error().or(refused.then_some(Errno::EACCES as i32))?;
    Some(format!("{:?}", Errno::from_raw(number)))
}

/// Whether `error` says that nothing is at the path: a part of it is not there, or is a file.
fn is_missing(error: &io::Error) -> bool {
    matches!(error.kind(), io::ErrorKind::NotFound | io::ErrorKind::NotADirectory)
}

/// What is at `path`, and its size. `None`: nothing is there.
fn look(files: &dyn Files, path: &Path) -> io::Result<Option<(Kind, u64)>> {
    match files.stat(path) {
        Err(error) if is_missing(&error) => Ok(None),
        found => found.map(Some),
    }
}

/// The argument `i`, a text.
fn text(scope: &v8::PinScope<'_, '_>, args: &Args<'_>, i: i32) -> Option<String> {
    let text = args.get(i);
    if text.is_string() {
        return Some(text.to_rust_string_lossy(scope));
    }
    throw_type(scope, &format!("the argument {} of the host function is not a string", i + 1));
    None
}

/// Does `work` with the files of the caller and the path of the argument `i`. An error names the path.
fn with_path<T>(
    scope: Scope<'_, '_, '_>,
    args: &Args<'_>,
    i: i32,
    work: impl FnOnce(&dyn Files, &Path) -> io::Result<T>,
) -> Option<T> {
    let path = PathBuf::from(text(scope, args, i)?);
    let done = work(State::of(scope).host.files(), &path);
    give(scope, done, Some(&path))
}

fn free_memory(scope: Scope<'_, '_, '_>, _: Args<'_>, mut given: Return<'_>) {
    let free = State::of(scope).host.free_memory();
    given.set(number(scope, free).into());
}

fn stdout(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    if let Some(text) = text(scope, &args, 0) {
        let written = State::of(scope).host.stdout(&text);
        give(scope, written, None);
    }
}

fn stderr(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    if let Some(text) = text(scope, &args, 0) {
        let written = State::of(scope).host.stderr(&text);
        give(scope, written, None);
    }
}

/// `readLine()`: a promise. The run waits for the line.
fn read_line(scope: Scope<'_, '_, '_>, _: Args<'_>, mut given: Return<'_>) {
    let line = State::of(scope).host.read_line();
    let (Some(line), Some(promise)) = (give(scope, line, None), v8::PromiseResolver::new(scope))
    else {
        return;
    };
    let line = match line {
        Some(line) => string(scope, &line).into(),
        None => v8::null(scope).into(),
    };
    promise.resolve(scope, line);
    given.set(promise.get_promise(scope).into());
}

fn read_file(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    if let Some(file) = with_path(scope, &args, 0, |files, path| files.read(path))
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
    with_path(scope, &args, 0, |files, path| files.write(path, file));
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
    let Some(mut all) = with_path(scope, &args, 0, |files, path| files.list(path)) else { return };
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
    match with_path(scope, &args, 0, look) {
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
    with_path(scope, &args, 0, |files, path| files.make_folder(path));
}

/// `rm(path)`: a path where nothing is stays so.
fn rm(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    with_path(scope, &args, 0, |files, path| match look(files, path)? {
        None => Ok(()),
        Some((Kind::Folder, _)) => files.remove_folder(path),
        Some(_) => files.remove_file(path),
    });
}

fn rename(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    if let Some(to) = text(scope, &args, 1) {
        with_path(scope, &args, 0, |files, from| files.rename(from, Path::new(&to)));
    }
}

fn realpath(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    if let Some(real) = with_path(scope, &args, 0, |files, path| files.real(path)) {
        given.set(string(scope, &real.to_string_lossy()).into());
    }
}

/// `symlink(target, at)`.
fn symlink(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    if let Some(target) = text(scope, &args, 0) {
        with_path(scope, &args, 1, |files, at| files.link(Path::new(&target), at));
    }
}
