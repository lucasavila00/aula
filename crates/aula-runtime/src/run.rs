//! The code of an isolate: its start, the call of a function, and the loop that runs its promises and timers.

use std::collections::BTreeMap;
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use aula_command::{Command, CommandName};
use aula_diagnostic::{Diagnostic, plain, report};
use v8::script_compiler::CompileOptions;

use crate::host::Failure;
use crate::hosted::Hosted;
use crate::isolates::Isolates;
use crate::jobs::Jobs;
use crate::kept::Kept;
use crate::limits::{Own, StepClock, Watch};
use crate::modules::{self, Modules};
use crate::narrating;
use crate::outside::Outside;
use crate::platform::Arrival;
use crate::project::Project;
use crate::types::questions::{Questions, ask_loading};
use crate::types::verdict::Wrong;
use crate::{Files, Host, Program, RunError, checking, drawing, host, platform, web};

/// A `setTimeout` that waits: its function and the arguments of the call.
pub struct Timer {
    pub call: v8::Global<v8::Function>,
    pub args: Vec<v8::Global<v8::Value>>,
}

/// A text for stdout, or for stderr with `message`.
pub struct Printed {
    pub message: bool,
    pub text: String,
}

/// What the callbacks of an isolate use: V8 keeps it in a slot of the isolate.
pub struct State {
    pub start: Instant,
    /// The address of the isolate.
    pub address: usize,
    pub own: Own,
    pub step: Arc<StepClock>,
    /// The check of the types of the videos, from the opening of the project on.
    pub types: Option<Questions>,
    /// Why the run before this one ended: this run only shows it.
    pub wrong: Option<Wrong>,
    pub host: Box<dyn Host>,
    pub files: Arc<dyn Files>,
    pub jobs: Jobs,
    /// The other isolates of the run. `None` in one of them: it starts no isolate.
    pub isolates: Option<Isolates>,
    /// What the code of another isolate wrote: the run takes it. In the first isolate, what the code wrote before the videos
    /// of the command were known: it goes out when the types pass.
    pub printed: Vec<Printed>,
    /// What the process keeps from one run to the next.
    pub kept: Arc<Kept>,
    pub outside: Outside,
    pub hosted: Hosted,
    /// When a server got the last line of `show`: none when no server reads the progress.
    server: Option<Instant>,
    /// Whether the terminal has a line of `show`.
    showing: bool,
    /// The version of aula.
    pub version: Arc<str>,
    /// The last line of the run, for the messages.
    pub notice: Option<String>,
    pub modules: Modules,
    /// The open project: the same one in all the isolates of the run.
    pub project: Arc<OnceLock<Arc<Project>>>,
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

    /// The free memory of the computer now, in bytes.
    pub fn free_memory(&self) -> u64 {
        (self.host.free_memory())()
    }

    /// Calls a function of the host that can wait for a person or for another program. The time does not count for the
    /// step.
    pub fn waits<T>(&mut self, call: impl FnOnce(&mut dyn Host) -> T) -> T {
        self.step.pause();
        let value = call(&mut *self.host);
        self.step.go_on();
        value
    }

    /// Waits until the types of all that loaded are correct. With `false`, the run ends: do nothing more. While the code of
    /// the entry runs, it does not wait: only aula itself can then change something, and `say` keeps its text.
    pub fn types_pass(&mut self) -> bool {
        self.types.as_ref().is_some_and(Questions::too_early) || self.all_types_pass()
    }

    /// Waits for the types, also while the code of the entry runs.
    pub fn all_types_pass(&mut self) -> bool {
        if let Some(types) = &mut self.types {
            types.ask();
            self.step.pause();
            let passes = self.own.types.passes(&self.own);
            self.step.go_on();
            return passes;
        }
        true
    }

    /// Writes `text` to the output, or to the messages with `message`. The types are correct then.
    pub fn say(&mut self, text: &str, message: bool) -> Result<(), Failure> {
        let early = self.types.as_ref().is_some_and(Questions::too_early);
        if self.isolates.is_none() || early {
            self.printed.push(Printed { message, text: text.to_owned() });
            return Ok(());
        }
        if !self.types_pass() {
            return Ok(());
        }
        self.write_kept()?;
        self.write(text, message)
    }

    fn write(&mut self, text: &str, message: bool) -> Result<(), Failure> {
        let written =
            self.waits(|host| if message { host.stderr(text) } else { host.stdout(text) });
        written.map_err(|error| Failure::of_file(&error, "write"))
    }

    /// Writes the text from before the videos were known.
    fn write_kept(&mut self) -> Result<(), Failure> {
        for Printed { message, text } in std::mem::take(&mut self.printed) {
            self.write(&text, message)?;
        }
        Ok(())
    }

    /// A question has its answer.
    pub fn types_answered(&mut self) {
        if self.types.as_ref().is_some_and(Questions::passed)
            && let Err(failure) = self.write_kept()
        {
            self.uncaught.get_or_insert(failure.message);
        }
    }

    /// Writes a line of the progress of aula to the terminal. It does not wait for the types: it has nothing from the code of
    /// the project.
    pub fn progress(&mut self, text: &str) -> Result<(), Failure> {
        self.write(text, true)
    }

    /// A server reads the progress of the command, also with no terminal.
    pub fn for_server(&mut self) {
        self.server = Some(Instant::now());
    }

    /// Shows `line` as the progress of a command of the native code. For a server, it is a line of the output. On a terminal,
    /// it is in place of the line before it, and `None` removes the line.
    pub fn show(&mut self, line: Option<&str>) -> Result<(), Failure> {
        if let Some(last) = &mut self.server {
            let Some(line) = line else { return Ok(()) };
            *last = Instant::now();
            return self.say(&format!("{line}\n"), false);
        }
        let terminal = self.host.env().terminal;
        if !terminal || (line.is_none() && !self.showing) {
            return Ok(());
        }
        self.showing = line.is_some();
        self.progress(&format!("\r\x1b[2K{}", line.unwrap_or_default()))
    }

    /// Shows `line`, which says only that the command goes on, to a server that got no line for some seconds.
    pub fn working(&mut self, line: &str) -> Result<(), Failure> {
        let quiet = self.server.is_some_and(|last| last.elapsed() >= QUIET);
        if quiet { self.show(Some(line)) } else { Ok(()) }
    }
}

/// The time with no line for a server before `State::working` shows one.
const QUIET: Duration = Duration::from_secs(5);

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

/// What starts the code of an isolate.
pub struct Start {
    pub start: Instant,
    pub host: Box<dyn Host>,
    pub modules: Modules,
    pub project: Arc<OnceLock<Arc<Project>>>,
    pub isolates: Option<Isolates>,
    /// Why the run before this one ended (`State::wrong`).
    pub wrong: Option<Wrong>,
    pub kept: Arc<Kept>,
    /// The version of aula.
    pub version: Arc<str>,
}

/// Calls `code` in a new isolate, on this thread. It gives what the code made, and the host.
pub fn in_isolate<T>(
    own: &Own,
    start: Start,
    code: impl FnOnce(&mut v8::PinScope<'_, '_>) -> Result<T, String>,
) -> (Result<T, RunError>, Box<dyn Host>) {
    platform::start();
    let watch;
    let address;
    let step = Arc::<StepClock>::default();
    let (made, host) = {
        let params = v8::CreateParams::default()
            .allow_atomics_wait(false)
            .heap_limits_from_system_memory(own.memory, 0);
        let isolate = &mut v8::Isolate::new(params);
        address = address_of(isolate);
        watch = Watch::start(isolate, address, own, Arc::clone(&step));
        isolate.set_microtasks_policy(v8::MicrotasksPolicy::Explicit);
        isolate.set_host_import_module_dynamically_callback(modules::import_dynamically);
        isolate.set_host_initialize_import_meta_object_callback(modules::fill_import_meta);
        isolate.set_promise_reject_callback(keep_rejection);
        isolate.add_message_listener(keep_uncaught);
        let Start { start, host, modules, project, isolates, wrong, kept, version } = start;
        let env = host.env();
        isolate.set_slot(State {
            start,
            address,
            own: own.clone(),
            step,
            types: None,
            wrong,
            files: host.files(),
            jobs: Jobs::new(env.cores, own.run, Arc::clone(&kept)),
            isolates,
            printed: Vec::new(),
            kept,
            outside: Outside::new(address),
            hosted: Hosted::new(&*host),
            server: None,
            showing: false,
            version,
            notice: None,
            host,
            modules,
            project,
            timers: BTreeMap::new(),
            last_timer: 0,
            uncaught: None,
            rejected: Vec::new(),
        });
        let made = {
            v8::scope!(let scope, isolate);
            let context = v8::Context::new(scope, v8::ContextOptions::default());
            let scope = &mut v8::ContextScope::new(scope, context);
            web::install(scope);
            code(scope)
        };
        // What works for the run ends before the address of the isolate is free.
        let state = isolate.remove_slot::<State>().expect("the isolate of a run has its state");
        (made, state.host)
    };
    // The watch gives work to this address.
    drop(watch);
    platform::forget(address);
    let made = made.map_err(|error| match own.over() {
        Some(limit) => limit,
        None if own.stopped() => RunError::Stopped,
        None => RunError::Code(error),
    });
    (made, host)
}

/// Runs `program`. With a type error, its code does nothing outside the isolates and ends. The program then runs again, with
/// the errors and with no code of the project: it shows them as all other errors. Those of `aula draw` are shown here.
pub fn run(program: &Program<'_>, command: &Command, host: Box<dyn Host>) -> Result<i32, RunError> {
    let (made, wrong, mut host) = run_one(program, command, host, None);
    let Some(wrong) = wrong.filter(|_| made != Err(RunError::Stopped)) else { return made };
    if command.name != CommandName::Draw {
        return run_one(program, command, host, Some(wrong)).0;
    }
    let errors = wrong.unwrap_or_else(|failed| vec![Diagnostic::error(failed).code("thrown")]);
    host.stderr(&report::text(&errors))
        .map_err(|error| RunError::Code(Failure::of_file(&error, "write").message))?;
    Ok(1)
}

/// One run: what it made, why its types end it, and its host.
fn run_one(
    program: &Program<'_>,
    command: &Command,
    host: Box<dyn Host>,
    wrong: Option<Wrong>,
) -> (Result<i32, RunError>, Option<Wrong>, Box<dyn Host>) {
    let start = Instant::now();
    let own = Own::new(program.kept.new_run(), program.memory, program.step, program.stop.clone());
    let project = Arc::default();
    let first = Start {
        start,
        modules: Modules::new(program.modules, program.entry),
        isolates: Some(Isolates::new(program, &*host, start, &own, Arc::clone(&project))),
        project,
        wrong,
        kept: Arc::clone(&program.kept),
        version: program.version.into(),
        host,
    };
    let (made, host) = in_isolate(&own, first, |scope| {
        State::of(scope).step.start();
        let made = match command.name {
            CommandName::Draw => drawing::run(scope, program.entry, command),
            CommandName::Narrate => narrating::run(scope, command),
            CommandName::Check
            | CommandName::Timeline
            | CommandName::Preview
            | CommandName::Export
            | CommandName::Mix => checking::run(scope, program.entry, command),
            _ => code_of_run(scope, program, command),
        };
        // A type error is before each other end of the run.
        let state = State::of(scope);
        if !state.all_types_pass() {
            return Err(String::new());
        }
        state.write_kept().map_err(|failure| failure.message)?;
        if let Some(notice) = state.notice.take().filter(|_| made.is_ok()) {
            state.say(&format!("{notice}\n"), true).map_err(|failure| failure.message)?;
        }
        made
    });
    (made, own.types.take(), host)
}

/// Calls the function `run` of `program`: the exit code.
fn code_of_run(
    scope: &mut v8::PinScope<'_, '_>,
    program: &Program<'_>,
    command: &Command,
) -> Result<i32, String> {
    v8::tc_scope!(let tc, scope);
    let exports = load(tc, program.entry)?;
    let command = serde_json::to_string(command).map_err(|error| error.to_string())?;
    let command = string(tc, &command);
    let command = v8::json::parse(tc, command).ok_or("a command is JSON")?;
    let host = host::object(tc).into();
    let code = call(tc, exports, "run", &[command, host])?;
    v8::Local::<v8::Int32>::try_from(code)
        .map(|code| code.value())
        .map_err(|_| format!("run of {} gave no exit code", program.entry))
}

/// Compiles a module with the text `text`, and each function in it.
pub fn compile(text: &str) -> Result<Vec<u8>, RunError> {
    platform::start();
    let isolate = &mut v8::Isolate::new(v8::CreateParams::default());
    v8::scope!(let scope, isolate);
    let context = v8::Context::new(scope, v8::ContextOptions::default());
    let scope = &mut v8::ContextScope::new(scope, context);
    v8::tc_scope!(let tc, scope);
    let text = string(tc, text);
    // No name: V8 gives the script its URL when it loads the code.
    let Some(module) = modules::compile_text(tc, "", text, CompileOptions::EagerCompile) else {
        return Err(RunError::Code(thrown!(tc)));
    };
    let code = module.get_unbound_module_script(tc).create_code_cache();
    let code = code.ok_or_else(|| RunError::Code("V8 gives no code".to_owned()))?;
    Ok(code.to_vec())
}

/// The address of `isolate`: V8 names an isolate with it when it posts a task.
#[expect(unsafe_code, reason = "V8 gives the address of an isolate only as a raw pointer")]
fn address_of(isolate: &v8::Isolate) -> usize {
    // SAFETY: `UnsafeRawIsolatePtr` is a transparent pointer. It is only compared, never read.
    unsafe { std::mem::transmute::<v8::UnsafeRawIsolatePtr, usize>(isolate.as_raw_isolate_ptr()) }
}

/// Loads the module `entry` of the program: its exports. The code of a project runs only later, so it does not get what
/// `web::end_start` removes.
pub fn load<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    entry: &str,
) -> Result<v8::Local<'s, v8::Object>, String> {
    v8::tc_scope!(let tc, scope);
    let Some((module, loaded)) = modules::load(tc, &modules::url_of(entry)) else {
        return Err(thrown!(tc));
    };
    settle(tc, loaded)?;
    web::end_start(tc);
    Ok(module.get_module_namespace().cast::<v8::Object>())
}

/// Calls the function `name` of `exports`: its value.
pub fn call<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    exports: v8::Local<'s, v8::Object>,
    name: &str,
    args: &[v8::Local<'s, v8::Value>],
) -> Result<v8::Local<'s, v8::Value>, String> {
    let key = string(scope, name).into();
    let function = exports
        .get(scope, key)
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
        .ok_or_else(|| format!("the program exports no function {name}"))?;
    ended(scope, function, args)
}

/// The value of the call of `function` with `args`: the one of its promise when it gives a promise.
pub fn ended<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    function: v8::Local<'s, v8::Function>,
    args: &[v8::Local<'s, v8::Value>],
) -> Result<v8::Local<'s, v8::Value>, String> {
    v8::tc_scope!(let tc, scope);
    let nothing = v8::undefined(tc).into();
    let Some(result) = function.call(tc, nothing, args) else {
        return Err(thrown!(tc));
    };
    match v8::Local::<v8::Promise>::try_from(result) {
        Ok(promise) => settle(tc, promise),
        Err(_) => Ok(result),
    }
}

/// Runs the promises, the tasks of V8, the calls of other threads and the timers until `promise` has its value.
pub fn settle<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    promise: v8::Local<'s, v8::Promise>,
) -> Result<v8::Local<'s, v8::Value>, String> {
    let State { address, own, step, .. } = State::of(scope);
    let (address, own, step) = (*address, own.clone(), Arc::clone(step));
    let first = State::of(scope).isolates.is_some();
    loop {
        scope.perform_microtask_checkpoint();
        if ask_loading(scope) {
            continue;
        }
        if own.ended() {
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
        let State { jobs, outside, .. } = State::of(scope);
        let job = jobs.any();
        let working = job || outside.any();
        let working = working || scope.has_pending_background_tasks();
        let timer = State::of(scope).timers.keys().next().copied();
        let until = match timer {
            Some((due, _)) => Some(due),
            None if working => None,
            None => Some(Instant::now()),
        };
        if first {
            step.stop();
        } else if job {
            step.pause();
        }
        let arrived = platform::wait(address, until);
        if first {
            step.start();
        } else {
            step.go_on();
        }
        if !arrived.is_empty() {
            for work in arrived {
                match work {
                    Arrival::Task(task) => task.run(),
                    Arrival::Call(call) => {
                        v8::scope!(let scope, scope);
                        call(scope);
                    }
                }
            }
        } else if let Some(key) = timer {
            if key.0 <= Instant::now() {
                fire(scope, key);
            }
        } else if !working {
            return Err("the run waits for a promise that nothing settles".to_owned());
        }
    }
}

/// Calls the function of the timer `key`. No code calls it: an error of it is an error that no code
/// caught.
fn fire(scope: &mut v8::PinScope<'_, '_>, key: (Instant, u32)) {
    let Some(Timer { call, args }) = State::of(scope).timers.remove(&key) else {
        return;
    };
    v8::scope!(let scope, scope);
    let call = v8::Local::new(scope, call);
    let args: Vec<_> = args.iter().map(|arg| v8::Local::new(scope, arg)).collect();
    v8::tc_scope!(let tc, scope);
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
    text.map(|text| plain(&text.to_rust_string_lossy(tc))).unwrap_or_default()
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
