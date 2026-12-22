//! The object `host` of `run(args, host)`: the functions of the caller (`Host`), as JavaScript has
//! them. An error of the caller is a JavaScript error.

use std::io;
use std::path::{Path, PathBuf};

use crate::Env;
use crate::folders::{Folders, Kind};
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

/// The value of `result`. With an error, `None`: V8 has it as the exception.
pub fn give<T>(scope: &v8::PinScope<'_, '_>, result: io::Result<T>) -> Option<T> {
    result
        .inspect_err(|error| {
            let message = string(scope, &error.to_string());
            scope.throw_exception(v8::Exception::error(scope, message));
        })
        .ok()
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

/// Does `work` in the folders of the caller, with the path of the argument `i`. An error names it.
fn with_path<T>(
    scope: Scope<'_, '_, '_>,
    args: &Args<'_>,
    i: i32,
    work: impl FnOnce(&Folders, &Path) -> io::Result<T>,
) -> Option<T> {
    let path = PathBuf::from(text(scope, args, i)?);
    let done = work(State::of(scope).host.folders(), &path)
        .map_err(|error| io::Error::new(error.kind(), format!("{}: {error}", path.display())));
    give(scope, done)
}

fn free_memory(scope: Scope<'_, '_, '_>, _: Args<'_>, mut given: Return<'_>) {
    let free = State::of(scope).host.free_memory();
    given.set(number(scope, free).into());
}

fn stdout(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    if let Some(text) = text(scope, &args, 0) {
        let written = State::of(scope).host.stdout(&text);
        give(scope, written);
    }
}

fn stderr(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    if let Some(text) = text(scope, &args, 0) {
        let written = State::of(scope).host.stderr(&text);
        give(scope, written);
    }
}

/// `readLine()`: a promise. The run waits for the line.
fn read_line(scope: Scope<'_, '_, '_>, _: Args<'_>, mut given: Return<'_>) {
    let line = State::of(scope).host.read_line();
    let (Some(line), Some(promise)) = (give(scope, line), v8::PromiseResolver::new(scope)) else {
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
    if let Some(file) = with_path(scope, &args, 0, Folders::read)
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
    with_path(scope, &args, 0, |folders, path| folders.write(path, file));
}

fn name_of(kind: Kind) -> &'static str {
    match kind {
        Kind::File => "file",
        Kind::Folder => "folder",
        Kind::Link => "link",
    }
}

fn readdir(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let Some(all) = with_path(scope, &args, 0, Folders::list) else { return };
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
    match with_path(scope, &args, 0, Folders::stat) {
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
    with_path(scope, &args, 0, Folders::make);
}

fn rm(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    with_path(scope, &args, 0, Folders::remove);
}

fn rename(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    if let Some(to) = text(scope, &args, 1) {
        with_path(scope, &args, 0, |folders, from| folders.rename(from, Path::new(&to)));
    }
}

fn realpath(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    if let Some(real) = with_path(scope, &args, 0, Folders::real) {
        given.set(string(scope, &real.to_string_lossy()).into());
    }
}

/// `symlink(target, at)`.
fn symlink(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    if let Some(target) = text(scope, &args, 0) {
        with_path(scope, &args, 1, |folders, at| folders.link(Path::new(&target), at));
    }
}
