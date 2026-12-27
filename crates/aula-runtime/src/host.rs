//! The object `host` of `serve(declared, host)` and `drawing(input, host)`: all that the code of aula in an isolate can call.
//! JavaScript gives the arguments of a function and gets its value as JSON. An error is a JavaScript error.

use std::io::{self, ErrorKind};
use std::path::Path;

use nix::errno::Errno;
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

/// The value of `result`. With an error, `None`: V8 has it as the exception.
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

/// The bytes of the file `path`.
pub fn read(files: &dyn Files, path: &str) -> Result<Vec<u8>, Failure> {
    files.read(Path::new(path)).map_err(|error| {
        // Node opens a folder, and then cannot read it.
        let folder = error.kind() == ErrorKind::IsADirectory;
        let call = if folder { "read".to_owned() } else { format!("open '{path}'") };
        Failure::of_file(&error, &call)
    })
}

/// Writes the whole file `path`, and the folder that has it. Another process sees the whole file, or the one that was there.
pub fn write_whole(files: &dyn Files, path: &Path, bytes: &[u8]) -> Result<(), Failure> {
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

/// Removes what is at `path`: a path where nothing is stays so. A link goes, and not its target.
pub fn remove(files: &dyn Files, path: &Path) -> Result<(), Failure> {
    let failed =
        |error: &io::Error, call| Failure::of_file(error, &format!("{call} '{}'", path.display()));
    match look(files, path, false).map_err(|error| failed(&error, "lstat"))? {
        Some((Kind::Folder, _)) => {
            files.remove_folder(path).map_err(|error| failed(&error, "rmdir"))
        }
        Some(_) => files.remove_file(path).map_err(|error| failed(&error, "unlink")),
        None => Ok(()),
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
