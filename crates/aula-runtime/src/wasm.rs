//! The compiled WebAssembly modules of a run: V8 compiles a module one time, and each isolate of the run uses the same
//! machine code.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use crate::host::{Args, Return, Scope, text};
use crate::run::State;
use crate::web::throw_type;

/// The compiled modules, by their names.
#[derive(Clone, Default)]
pub struct Compiled(Arc<Mutex<HashMap<String, v8::CompiledWasmModule>>>);

impl Compiled {
    fn all(&self) -> MutexGuard<'_, HashMap<String, v8::CompiledWasmModule>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// `wasm.get(name)`: the module that an isolate of the run kept as `name`, or null.
pub fn get(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let Some(name) = text(scope, &args, 0) else { return };
    let compiled = State::of(scope).compiled.clone();
    let all = compiled.all();
    let module = all.get(&name);
    match module.and_then(|module| v8::WasmModuleObject::from_compiled_module(scope, module)) {
        Some(module) => given.set(module.into()),
        None => given.set_null(),
    }
}

/// `wasm.keep(name, module)`: keeps the module for the isolates of the run.
pub fn keep(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    let Some(name) = text(scope, &args, 0) else { return };
    let Ok(module) = v8::Local::<v8::WasmModuleObject>::try_from(args.get(1)) else {
        return throw_type(scope, "wasm.keep: give a WebAssembly.Module");
    };
    let module = module.get_compiled_module();
    State::of(scope).compiled.all().insert(name, module);
}
