//! One run: the isolate, the call of the function, and the loop that runs its promises and timers.

use std::collections::BTreeMap;
use std::time::Instant;

use crate::limits::Limits;
use crate::modules::{self, Modules};
use crate::{Build, BuildError, Files, platform, web};

/// The function that gets each line of `console`.
pub type Log = Box<dyn FnMut(&str)>;

/// A `setTimeout` that waits: its function and the arguments of the call.
pub struct Timer {
    pub call: v8::Global<v8::Function>,
    pub args: Vec<v8::Global<v8::Value>>,
}

/// What the callbacks of an isolate use: V8 keeps it in a slot of the isolate.
pub struct State {
    pub start: Instant,
    pub log: Log,
    pub modules: Modules,
    /// The waiting timers, by their time and their id.
    pub timers: BTreeMap<(Instant, u32), Timer>,
    pub last_timer: u32,
    /// The first error that no code caught.
    uncaught: Option<String>,
    /// The rejected promises that no code handles yet, with their errors.
    rejected: Vec<(v8::Global<v8::Promise>, String)>,
}

impl State {
    pub fn of(isolate: &mut v8::Isolate) -> &mut Self {
        isolate.get_slot_mut().expect("the isolate of a run has its state")
    }
}

/// A JavaScript string. A text over the limit of V8 (512 MB) is empty.
pub fn string<'s>(scope: &v8::PinScope<'s, '_>, text: &str) -> v8::Local<'s, v8::String> {
    v8::String::new(scope, text).unwrap_or_else(|| v8::String::empty(scope))
}

/// The text of the exception that the `TryCatch` `$tc` has: empty when a limit ended the code.
macro_rules! thrown {
    ($tc:expr) => {
        match $tc.exception() {
            Some(error) if !$tc.has_terminated() => text_of($tc, error),
            _ => String::new(),
        }
    };
}

pub fn run(build: &Build<'_>, files: Files, log: Log) -> Result<Files, BuildError> {
    platform::start();
    let limits;
    let address;
    let made = {
        let params =
            v8::CreateParams::default().heap_limits(0, build.memory).allow_atomics_wait(false);
        let isolate = &mut v8::Isolate::new(params);
        limits = Limits::watch(isolate, build.memory, build.time);
        address = address_of(isolate);
        isolate.set_microtasks_policy(v8::MicrotasksPolicy::Explicit);
        isolate.set_host_import_module_dynamically_callback(modules::import_dynamically);
        isolate.set_host_initialize_import_meta_object_callback(modules::fill_import_meta);
        isolate.set_promise_reject_callback(keep_rejection);
        isolate.add_message_listener(keep_uncaught);
        isolate.set_slot(State {
            start: Instant::now(),
            log,
            modules: Modules::new(build.modules.iter().map(|(k, v)| (k.clone(), v.clone()))),
            timers: BTreeMap::new(),
            last_timer: 0,
            uncaught: None,
            rejected: Vec::new(),
        });
        v8::scope!(let scope, isolate);
        let context = v8::Context::new(scope, v8::ContextOptions::default());
        let scope = &mut v8::ContextScope::new(scope, context);
        call(scope, build, files, &limits, address)
    };
    platform::forget(address);
    made.map_err(|error| limits.over().unwrap_or(BuildError::Code(error)))
}

/// The address of `isolate`: V8 names an isolate with it when it posts a task.
#[expect(unsafe_code, reason = "V8 gives the address of an isolate only as a raw pointer")]
fn address_of(isolate: &v8::Isolate) -> usize {
    // SAFETY: `UnsafeRawIsolatePtr` is a transparent pointer. It is only compared, never read.
    unsafe { std::mem::transmute::<v8::UnsafeRawIsolatePtr, usize>(isolate.as_raw_isolate_ptr()) }
}

/// Loads the entry, calls the function and reads the files that it gives.
fn call(
    scope: &mut v8::PinScope<'_, '_>,
    build: &Build<'_>,
    files: Files,
    limits: &Limits,
    isolate: usize,
) -> Result<Files, String> {
    let Build { entry, function, .. } = *build;
    web::install(scope);
    v8::tc_scope!(let tc, scope);
    let Some((module, loaded)) = modules::load(tc, &modules::url_of(entry), None, None) else {
        return Err(thrown!(tc));
    };
    settle(tc, loaded, limits, isolate)?;
    let namespace = module.get_module_namespace().cast::<v8::Object>();
    let key = string(tc, function).into();
    let called = namespace
        .get(tc, key)
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
        .ok_or_else(|| format!("{entry} exports no function {function}"))?;

    let given = v8::Map::new(tc);
    for (path, bytes) in files {
        let path = string(tc, &path).into();
        let bytes = web::bytes(tc, &bytes).ok_or("no memory for the files")?.into();
        given.set(tc, path, bytes);
    }
    let host = v8::Object::new(tc);
    web::method(tc, host, "importModule", modules::import_module);
    let nothing = v8::undefined(tc).into();
    let Some(result) = called.call(tc, nothing, &[given.into(), host.into()]) else {
        return Err(thrown!(tc));
    };
    let result = match v8::Local::<v8::Promise>::try_from(result) {
        Ok(promise) => settle(tc, promise, limits, isolate)?,
        Err(_) => result,
    };
    read_files(tc, result)
        .ok_or_else(|| format!("{function} of {entry} gave no Map of Uint8Array by path"))
}

/// The files of a `Map` of `Uint8Array` by path.
fn read_files(scope: &mut v8::PinScope<'_, '_>, map: v8::Local<'_, v8::Value>) -> Option<Files> {
    let entries = v8::Local::<v8::Map>::try_from(map).ok()?.as_array(scope);
    let mut files = Files::new();
    for i in (0..entries.length()).step_by(2) {
        let path = v8::Local::<v8::String>::try_from(entries.get_index(scope, i)?).ok()?;
        let view = v8::Local::<v8::Uint8Array>::try_from(entries.get_index(scope, i + 1)?).ok()?;
        let mut bytes = vec![0; view.byte_length()];
        view.copy_contents(&mut bytes);
        files.insert(path.to_rust_string_lossy(scope), bytes);
    }
    Some(files)
}

/// Runs the promises, the tasks of V8 and the timers until `promise` has its value.
fn settle<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    promise: v8::Local<'s, v8::Promise>,
    limits: &Limits,
    isolate: usize,
) -> Result<v8::Local<'s, v8::Value>, String> {
    loop {
        scope.perform_microtask_checkpoint();
        if limits.ended() {
            return Err(String::new());
        }
        let result = match promise.state() {
            v8::PromiseState::Pending => None,
            v8::PromiseState::Fulfilled => return Ok(promise.result(scope)),
            v8::PromiseState::Rejected => Some(promise.result(scope)),
        };
        if let Some(error) = result {
            return Err(text_of(scope, error));
        }
        let state = State::of(scope);
        if let Some(error) = state.uncaught.take() {
            return Err(error);
        }
        if let Some((_, error)) = state.rejected.pop() {
            return Err(error);
        }
        // Asked before the look at the tasks: work that ends between the two is a task.
        let working = scope.has_pending_background_tasks();
        let timer = State::of(scope).timers.keys().next().copied();
        let until = match timer {
            Some((due, _)) => due.min(limits.deadline),
            None if working => limits.deadline,
            None => Instant::now(),
        };
        let tasks = platform::wait(isolate, until);
        if !tasks.is_empty() {
            for task in tasks {
                task.run();
            }
        } else if let Some(key) = timer {
            if key.0 <= Instant::now() {
                fire(scope, key);
            }
        } else if !working {
            return Err("the build waits for a promise that nothing settles".to_owned());
        }
    }
}

/// Calls the function of the timer `key`. An error of it is an error that no code caught.
fn fire(scope: &mut v8::PinScope<'_, '_>, key: (Instant, u32)) {
    let Some(Timer { call, args }) = State::of(scope).timers.remove(&key) else {
        return;
    };
    v8::scope!(let scope, scope);
    v8::tc_scope!(let tc, scope);
    let call = v8::Local::new(tc, call);
    let args: Vec<_> = args.iter().map(|arg| v8::Local::new(tc, arg)).collect();
    let nothing = v8::undefined(tc).into();
    if call.call(tc, nothing, &args).is_none() {
        let error = thrown!(tc);
        State::of(tc).uncaught.get_or_insert(error);
    }
}

/// The text of a thrown value: the stack of an error, which starts with its message. It is empty when
/// the value has no text.
pub fn text_of(scope: &mut v8::PinScope<'_, '_>, value: v8::Local<'_, v8::Value>) -> String {
    // The code of the value can throw.
    v8::tc_scope!(let tc, scope);
    let stack = v8::Local::<v8::Object>::try_from(value)
        .ok()
        .filter(|_| value.is_native_error())
        .and_then(|error| error.get(tc, string(tc, "stack").into()))
        .filter(|stack| stack.is_string());
    let text = stack.unwrap_or(value).to_detail_string(tc);
    text.map(|text| text.to_rust_string_lossy(tc)).unwrap_or_default()
}

/// V8 has an error that no code caught: of a function of `queueMicrotask`.
extern "C" fn keep_uncaught(message: v8::Local<'_, v8::Message>, error: v8::Local<'_, v8::Value>) {
    // SAFETY: V8 calls this on the thread of the isolate, with the context of the error entered.
    v8::callback_scope!(unsafe scope, message);
    v8::scope!(let scope, scope);
    let text = text_of(scope, error);
    State::of(scope).uncaught.get_or_insert(text);
}

/// Keeps a rejected promise that no code handles, until code handles it.
extern "C" fn keep_rejection(message: v8::PromiseRejectMessage<'_>) {
    // SAFETY: V8 calls this on the thread of the isolate, with the context of the promise entered.
    v8::callback_scope!(unsafe scope, &message);
    v8::scope!(let scope, scope);
    let promise = v8::Global::new(scope, message.get_promise());
    match (message.get_event(), message.get_value()) {
        (v8::PromiseRejectEvent::PromiseRejectWithNoHandler, Some(error)) => {
            let text = text_of(scope, error);
            State::of(scope).rejected.push((promise, text));
        }
        (v8::PromiseRejectEvent::PromiseHandlerAddedAfterReject, _) => {
            State::of(scope).rejected.retain(|(kept, _)| *kept != promise);
        }
        _ => {}
    }
}
