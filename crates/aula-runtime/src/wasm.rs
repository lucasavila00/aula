//! The compiled WebAssembly modules of a process: V8 compiles a module one time, and each isolate of each run uses the
//! same machine code.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use url::Url;

use crate::host::{Args, Return, Scope, read, settled, text};
use crate::run::State;
use crate::web::throw_type;

/// The compiled modules, by the paths of their files.
#[derive(Default)]
pub struct Compiled(Mutex<HashMap<PathBuf, v8::CompiledWasmModule>>);

impl Compiled {
    fn all(&self) -> MutexGuard<'_, HashMap<PathBuf, v8::CompiledWasmModule>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// `wasm(url)`: the compiled module of a file of aula, by its `file:` URL.
pub fn wasm(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let Some(url) = text(scope, &args, 0) else { return };
    let path = Url::parse(&url).ok().and_then(|url| url.to_file_path().ok());
    let Some(path) = path else {
        return throw_type(scope, &format!("wasm: {url} is not the URL of a file"));
    };
    let kept = Arc::clone(&State::of(scope).kept);
    // The isolates that start together wait for one compilation.
    let mut all = kept.compiled.all();
    if let Some(module) = all.get(&path) {
        if let Some(module) = v8::WasmModuleObject::from_compiled_module(scope, module) {
            given.set(module.into());
        }
        return;
    }
    let bytes = read(&*State::of(scope).files, &path.to_string_lossy());
    let Some(bytes) = settled(scope, bytes) else { return };
    // Without a module, V8 has the exception.
    if let Some(module) = v8::WasmModuleObject::compile(scope, &bytes) {
        all.insert(path, module.get_compiled_module());
        given.set(module.into());
    }
}
