//! The object `host` of `serve(declared, host)` and `drawing(input, host)`: all that the code of aula in an isolate can call.
//! JavaScript gives the arguments of a function and gets its value as JSON. An error is a JavaScript error.

use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use crate::files::{Files, Kind};
use crate::run::{State, call, string};
use crate::web::{method, throw_type};
use crate::{highlight, project, wasm};

pub type Scope<'a, 's, 'i> = &'a mut v8::PinScope<'s, 'i>;
pub type Args<'s> = v8::FunctionCallbackArguments<'s>;
pub type Return<'s> = v8::ReturnValue<'s>;

/// The `Either` of `aula-engine`.
#[derive(Serialize, Deserialize)]
#[serde(tag = "_tag")]
pub enum Either<L, R> {
    /// The error that the caller handles.
    Left {
        /// The error.
        left: L,
    },
    /// The answer.
    Right {
        /// The answer.
        right: R,
    },
}

impl<L, R> Either<L, R> {
    /// The `Result` of it.
    pub(crate) fn result(self) -> Result<R, L> {
        match self {
            Self::Left { left } => Err(left),
            Self::Right { right } => Ok(right),
        }
    }
}

impl<L, R> From<Result<R, L>> for Either<L, R> {
    fn from(result: Result<R, L>) -> Self {
        match result {
            Ok(right) => Self::Right { right },
            Err(left) => Self::Left { left },
        }
    }
}

/// Makes `host`: all that the code of aula in an isolate can call. The project is open.
pub fn object<'s>(scope: &mut v8::PinScope<'s, '_>) -> v8::Local<'s, v8::Object> {
    let host = v8::Object::new(scope);
    method(scope, host, "wasm", wasm::wasm);
    method(scope, host, "highlight", highlight_code);
    let project = project::object(scope);
    set(scope, host, "project", project.into());
    host
}

/// Calls the function `serve` of `exports`, the module of the program, with the open project: the function that does a step.
pub fn serve<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    exports: v8::Local<'s, v8::Object>,
) -> Result<v8::Local<'s, v8::Function>, String> {
    let project = State::of(scope).project.get().ok_or("no project is open")?;
    let declared = serde_json::to_string(&project.declared).map_err(|error| error.to_string())?;
    let declared = v8::json::parse(scope, string(scope, &declared)).ok_or("the project is JSON")?;
    let host = object(scope).into();
    let steps = call(scope, exports, "serve", &[declared, host])?;
    v8::Local::<v8::Function>::try_from(steps).map_err(|_| "serve gave no function".to_owned())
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

/// Why a function of the host failed: the JavaScript error, as another thread can make it.
#[derive(Clone, Debug)]
pub struct Failure {
    pub message: String,
}

impl Failure {
    /// The failure of `work`: `cannot read /a: No such file or directory (os error 2)`.
    pub fn of_file(error: &io::Error, work: &str) -> Self {
        Self { message: format!("cannot {work}: {error}") }
    }

    /// The JavaScript error.
    pub fn error<'s>(&self, scope: &v8::PinScope<'s, '_>) -> v8::Local<'s, v8::Value> {
        v8::Exception::error(scope, string(scope, &self.message))
    }
}

impl From<String> for Failure {
    fn from(message: String) -> Self {
        Self { message }
    }
}

/// The value of `result`. With an error, `None`: V8 has it as the exception.
pub fn settled<T>(scope: &v8::PinScope<'_, '_>, result: Result<T, Failure>) -> Option<T> {
    result
        .inspect_err(|failure| {
            scope.throw_exception(failure.error(scope));
        })
        .ok()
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

/// The bytes of the file `path`.
pub fn read(files: &dyn Files, path: &str) -> Result<Vec<u8>, Failure> {
    files.read(Path::new(path)).map_err(|error| Failure::of_file(&error, &format!("read {path}")))
}

/// The files in the folder `root`, from it, in their order. A name that starts with a dot, `node_modules` and a folder that
/// `other` says is of another project are not in the list.
pub fn files_of(
    files: &dyn Files,
    root: &Path,
    other: impl Fn(&Path) -> bool,
) -> Result<Vec<String>, Failure> {
    let mut found = Vec::new();
    let mut folders = vec![String::new()];
    while let Some(inside) = folders.pop() {
        let at = root.join(&inside);
        let entries = files
            .list(&at)
            .map_err(|error| Failure::of_file(&error, &format!("list {}", at.display())))?;
        for (name, kind) in entries {
            if name.starts_with('.') || name == "node_modules" {
                continue;
            }
            let path = if inside.is_empty() { name } else { format!("{inside}/{name}") };
            if kind != Kind::Folder {
                found.push(path);
            } else if !other(&root.join(&path)) {
                folders.push(path);
            }
        }
    }
    found.sort();
    Ok(found)
}

/// Writes the whole file `path`, and the folder that has it. Another process sees the whole file, or the one that was there.
pub fn write_whole(files: &dyn Files, path: &Path, bytes: &[u8]) -> Result<(), Failure> {
    let made = write_beside(files, path, bytes)?;
    files.rename(&made, path).map_err(|error| unwritten(&error, path))
}

/// The same for a file that never changes: when another process writes `path` too, the first file stays.
pub fn write_first(files: &dyn Files, path: &Path, bytes: &[u8]) -> Result<(), Failure> {
    let made = write_beside(files, path, bytes)?;
    let linked = files.link(&made, path);
    files.remove_file(&made).map_err(|error| unwritten(&error, path))?;
    match linked {
        Err(error) if error.kind() != ErrorKind::AlreadyExists => Err(unwritten(&error, path)),
        _ => Ok(()),
    }
}

fn unwritten(error: &io::Error, path: &Path) -> Failure {
    Failure::of_file(error, &format!("write {}", path.display()))
}

/// Writes a whole file with another name in the folder of `path`: its path.
fn write_beside(files: &dyn Files, path: &Path, bytes: &[u8]) -> Result<PathBuf, Failure> {
    let folder = path.parent().unwrap_or(Path::new("/"));
    let mut random = [0; 8];
    getrandom::fill(&mut random).map_err(|error| error.to_string())?;
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let made = folder.join(format!(".{name}.{:016x}", u64::from_ne_bytes(random)));
    let written = files.make_folder(folder).and_then(|()| files.write(&made, bytes));
    written.map(|()| made).map_err(|error| unwritten(&error, path))
}

/// Removes what is at `path`: a path where nothing is stays so. A link goes, and not its target.
pub fn remove(files: &dyn Files, path: &Path) -> Result<(), Failure> {
    match look(files, path, false) {
        Ok(Some((Kind::Folder, _))) => files.remove_folder(path),
        Ok(Some(_)) => files.remove_file(path),
        Ok(None) => Ok(()),
        Err(error) => Err(error),
    }
    .map_err(|error| Failure::of_file(&error, &format!("remove {}", path.display())))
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

/// `highlight(code)`: the lines with their colours, or the error of a language with no grammar.
fn highlight_code(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    if let Some(code) = json(scope, &args, "highlight") {
        answer(scope, given, &highlight::highlight(&code));
    }
}

/// The first `count` arguments of the function `name`, as a tuple. `None`: V8 has the exception.
pub fn arguments<T: DeserializeOwned>(
    scope: Scope<'_, '_, '_>,
    args: &Args<'_>,
    count: i32,
    name: &str,
) -> Option<T> {
    let all: Vec<v8::Local<'_, v8::Value>> = (0..count).map(|i| args.get(i)).collect();
    let all = v8::Array::new_with_elements(scope, &all);
    from_json(scope, all.into(), name)
}

/// Gives `value` to JavaScript.
pub fn answer(scope: Scope<'_, '_, '_>, mut given: Return<'_>, value: &impl Serialize) {
    match serde_json::to_string(value) {
        Ok(json) => {
            let json = string(scope, &json);
            // Without a value, V8 has the exception.
            if let Some(value) = v8::json::parse(scope, json) {
                given.set(value);
            }
        }
        Err(error) => throw_type(scope, &error.to_string()),
    }
}
