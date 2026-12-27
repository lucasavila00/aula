//! The functions of the web that the code of aula uses. Each is as the web has it, or it is an
//! error: a part that no code uses is not here. The code of a project has only `console`.

use std::time::{Duration, Instant};

use aula_diagnostic::plain;
use url::Url;

use crate::entropy;
use crate::host::settled;
use crate::run::{State, Timer, string, text_of};

type Scope<'a, 's, 'i> = &'a mut v8::PinScope<'s, 'i>;
type Args<'s> = v8::FunctionCallbackArguments<'s>;
type Return<'s> = v8::ReturnValue<'s>;

/// The largest array that V8 keeps in its heap (`v8::TYPED_ARRAY_MAX_SIZE_IN_HEAP`).
pub const IN_HEAP: usize = 64;

/// The names that the code of aula takes when it starts (`packages/aula-cli/scripts/build-bare.ts`).
const OF_AULA: [&str; 7] = [
    "WebAssembly",
    "setTimeout",
    "clearTimeout",
    "queueMicrotask",
    "TextEncoder",
    "TextDecoder",
    "URL",
];

/// The names of V8 that no code gets. The first two share memory between isolates. The others are newer than ES2024, the
/// language of a video.
const OF_NOBODY: [&str; 8] = [
    "Atomics",
    "SharedArrayBuffer",
    "AsyncDisposableStack",
    "DisposableStack",
    "Float16Array",
    "Iterator",
    "SuppressedError",
    "Temporal",
];

/// Puts the functions on the global object of the context of `scope`.
pub fn install(scope: &mut v8::PinScope<'_, '_>) {
    v8::scope!(let scope, scope);
    let context = scope.get_current_context();
    let global = context.global(scope);
    // A module is the only code: no text becomes code.
    context.set_allow_generation_from_strings(false);
    remove(scope, global, &OF_NOBODY);
    entropy::remove(scope, global);

    let console = v8::Object::new(scope);
    for name in ["debug", "info", "log"] {
        method(scope, console, name, log);
    }
    for name in ["error", "warn"] {
        method(scope, console, name, warn);
    }
    put(scope, global, "console", console.into());

    method(scope, global, "setTimeout", set_timeout);
    method(scope, global, "clearTimeout", clear_timeout);
    method(scope, global, "queueMicrotask", queue_microtask);

    let encoder = class(scope, global, "TextEncoder", new_encoder);
    method(scope, encoder, "encode", encode);
    method(scope, encoder, "encodeInto", encode_into);
    let decoder = class(scope, global, "TextDecoder", new_decoder);
    method(scope, decoder, "decode", decode);
    let url = class(scope, global, "URL", new_url);
    method(scope, url, "toString", href);
    method(scope, url, "toJSON", href);
}

/// Removes the names of aula from the global object, before any code of a project runs. The code of aula keeps their
/// values.
pub fn end_start(scope: &v8::PinScope<'_, '_>) {
    let global = scope.get_current_context().global(scope);
    remove(scope, global, &OF_AULA);
}

/// Removes `names` from `global`.
fn remove(scope: &v8::PinScope<'_, '_>, global: v8::Local<'_, v8::Object>, names: &[&str]) {
    for name in names {
        global.delete(scope, string(scope, name).into());
    }
}

/// Gives `on` the property `name`, which a loop over it does not see.
pub fn put(
    scope: &v8::PinScope<'_, '_>,
    on: v8::Local<'_, v8::Object>,
    name: &str,
    value: v8::Local<'_, v8::Value>,
) {
    let key = string(scope, name).into();
    on.define_own_property(scope, key, value, v8::PropertyAttribute::DONT_ENUM);
}

/// A property that the code cannot change.
fn put_fixed(
    scope: &v8::PinScope<'_, '_>,
    on: v8::Local<'_, v8::Object>,
    name: &str,
    value: v8::Local<'_, v8::Value>,
) {
    let key = string(scope, name).into();
    on.define_own_property(scope, key, value, v8::PropertyAttribute::READ_ONLY);
}

/// Gives `on` the function `name`.
pub fn method(
    scope: &v8::PinScope<'_, '_>,
    on: v8::Local<'_, v8::Object>,
    name: &str,
    call: impl v8::MapFnTo<v8::FunctionCallback>,
) {
    let function = v8::Function::builder(call)
        .constructor_behavior(v8::ConstructorBehavior::Throw)
        .build(scope);
    if let Some(function) = function {
        function.set_name(string(scope, name));
        put(scope, on, name, function.into());
    }
}

/// Makes the class `name`: its prototype.
fn class<'s>(
    scope: &v8::PinScope<'s, '_>,
    global: v8::Local<'_, v8::Object>,
    name: &str,
    new: impl v8::MapFnTo<v8::FunctionCallback>,
) -> v8::Local<'s, v8::Object> {
    let template = v8::FunctionTemplate::new(scope, new);
    template.set_class_name(string(scope, name));
    let made = template.get_function(scope).expect("a new class has a function");
    put(scope, global, name, made.into());
    let key = string(scope, "prototype").into();
    made.get(scope, key)
        .and_then(|prototype| prototype.try_into().ok())
        .expect("a class has a prototype")
}

/// Throws a `TypeError`.
pub fn throw_type(scope: &v8::PinScope<'_, '_>, message: &str) {
    let error = v8::Exception::type_error(scope, string(scope, message));
    scope.throw_exception(error);
}

/// A JavaScript number.
#[expect(clippy::cast_precision_loss, reason = "a size in bytes is less than 2^53")]
pub fn number<'s>(scope: &v8::PinScope<'s, '_>, number: u64) -> v8::Local<'s, v8::Number> {
    v8::Number::new(scope, number as f64)
}

fn throw_range(scope: &v8::PinScope<'_, '_>, message: &str) {
    let error = v8::Exception::range_error(scope, string(scope, message));
    scope.throw_exception(error);
}

/// A `Uint8Array` that owns `bytes`. V8 copies them into memory of its own, which it counts.
pub fn bytes<'s>(
    scope: &v8::PinScope<'s, '_>,
    bytes: &[u8],
) -> Option<v8::Local<'s, v8::Uint8Array>> {
    let buffer = v8::ArrayBuffer::maybe_new(scope, bytes.len())?;
    let array = v8::Uint8Array::new(scope, buffer, 0, bytes.len())?;
    write(array.into(), bytes);
    Some(array)
}

/// `console.log(…)`: one line of the output.
fn log(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    print(scope, &args, false);
}

/// `console.warn(…)`: one line of the messages.
fn warn(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    print(scope, &args, true);
}

/// Writes the line of a call of `console`. The run ends when its project writes more than `PRINTED`.
fn print(scope: Scope<'_, '_, '_>, args: &Args<'_>, message: bool) {
    let line = plain(&line_of(scope, args));
    let state = State::of(scope);
    if state.own.prints(line.len()) {
        let written = state.say(&line, message);
        settled(scope, written);
    } else {
        scope.terminate_execution();
    }
}

/// The line of a call of `console`. An object is its JSON.
fn line_of(scope: Scope<'_, '_, '_>, args: &Args<'_>) -> String {
    let parts: Vec<String> = (0..args.length())
        .map(|i| {
            let value = args.get(i);
            let json = if value.is_object() && !value.is_native_error() {
                // The code of the object can throw, and an object with a loop has no JSON.
                v8::tc_scope!(let tc, scope);
                v8::json::stringify(tc, value).map(|json| json.to_rust_string_lossy(tc))
            } else {
                None
            };
            json.unwrap_or_else(|| text_of(scope, value))
        })
        .collect();
    parts.join(" ") + "\n"
}

/// The bytes of `data`: an `ArrayBuffer`, or a view of one.
fn view<'s>(
    scope: &v8::PinScope<'s, '_>,
    data: v8::Local<'s, v8::Value>,
) -> Option<v8::Local<'s, v8::ArrayBufferView>> {
    if let Ok(buffer) = v8::Local::<v8::ArrayBuffer>::try_from(data) {
        return v8::Uint8Array::new(scope, buffer, 0, buffer.byte_length()).map(Into::into);
    }
    data.try_into().ok()
}

/// The bytes of `array`, a `Uint8Array`.
pub fn contents(array: v8::Local<'_, v8::Value>) -> Option<Vec<u8>> {
    let array = v8::Local::<v8::Uint8Array>::try_from(array).ok()?;
    Some(array.get_contents(&mut [0; IN_HEAP]).to_vec())
}

/// Writes `bytes` at the start of `view`, which has the room for them.
#[expect(unsafe_code, reason = "V8 gives the memory of an array as a raw pointer")]
fn write(view: v8::Local<'_, v8::ArrayBufferView>, bytes: &[u8]) {
    assert!(bytes.len() <= view.byte_length());
    if !bytes.is_empty() {
        // SAFETY: `data` is the start of the `byte_length` bytes of the view, which no code reads or
        // writes during the copy: the isolate is on this thread and its memory is not shared.
        unsafe {
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), view.data().cast::<u8>(), bytes.len());
        }
    }
}

/// `setTimeout(call, milliseconds, …args)`: the id of the timer.
fn set_timeout(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let Ok(call) = v8::Local::<v8::Function>::try_from(args.get(0)) else {
        return throw_type(scope, "setTimeout: give a function");
    };
    let wait = args.get(1).number_value(scope).unwrap_or(0.0).max(0.0);
    let timer = Timer {
        call: v8::Global::new(scope, call),
        args: (2..args.length()).map(|i| v8::Global::new(scope, args.get(i))).collect(),
    };
    // As the web has it, a time that does not fit 32 bits is 0.
    let wait = if wait > f64::from(i32::MAX) { 0.0 } else { wait };
    let due = Instant::now() + Duration::from_secs_f64(wait / 1000.0);
    let state = State::of(scope);
    state.last_timer += 1;
    let id = state.last_timer;
    state.timers.insert((due, id), timer);
    given.set_uint32(id);
}

fn clear_timeout(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    if let Some(id) = args.get(0).uint32_value(scope) {
        State::of(scope).timers.retain(|(_, timer), _| *timer != id);
    }
}

fn queue_microtask(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    match v8::Local::<v8::Function>::try_from(args.get(0)) {
        Ok(call) => scope.enqueue_microtask(call),
        Err(_) => throw_type(scope, "queueMicrotask: give a function"),
    }
}

fn new_encoder(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    if !args.is_construct_call() {
        return throw_type(scope, "TextEncoder: use new");
    }
    put_fixed(scope, args.this(), "encoding", string(scope, "utf-8").into());
}

/// `encoder.encode(text)`: its UTF-8 bytes.
fn encode(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let text = args.get(0);
    let text = if text.is_undefined() { String::new() } else { text.to_rust_string_lossy(scope) };
    match bytes(scope, text.as_bytes()) {
        Some(array) => given.set(array.into()),
        None => throw_range(scope, "TextEncoder.encode: the text is too long"),
    }
}

/// `encoder.encodeInto(text, array)`: writes the characters that fit in `array`.
fn encode_into(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let (Some(text), Ok(view)) =
        (args.get(0).to_string(scope), v8::Local::<v8::Uint8Array>::try_from(args.get(1)))
    else {
        return throw_type(scope, "TextEncoder.encodeInto: give a string and a Uint8Array");
    };
    // A character of V8 (UTF-16) is at most 3 bytes of UTF-8.
    let mut buffer = vec![0; view.byte_length().min(text.length() * 3)];
    let mut read = 0;
    let written = text.write_utf8_v2(
        scope,
        &mut buffer,
        v8::WriteFlags::kReplaceInvalidUtf8,
        Some(&mut read),
    );
    write(view.into(), &buffer[..written]);
    let result = v8::Object::new(scope);
    for (name, count) in [("read", read), ("written", written)] {
        let count = number(scope, count as u64).into();
        let key = string(scope, name).into();
        result.create_data_property(scope, key, count);
    }
    given.set(result.into());
}

/// `new TextDecoder("utf-8", { fatal, ignoreBOM })`.
fn new_decoder(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    if !args.is_construct_call() {
        return throw_type(scope, "TextDecoder: use new");
    }
    let encoding = args.get(0);
    if !encoding.is_undefined() && encoding.to_rust_string_lossy(scope) != "utf-8" {
        return throw_range(scope, "TextDecoder: there is only utf-8");
    }
    for name in ["fatal", "ignoreBOM"] {
        let value = v8::Boolean::new(scope, option(scope, args.get(1), name)).into();
        put_fixed(scope, args.this(), name, value);
    }
}

/// Whether the property `name` of `options` is true.
fn option(scope: &v8::PinScope<'_, '_>, options: v8::Local<'_, v8::Value>, name: &str) -> bool {
    v8::Local::<v8::Object>::try_from(options)
        .ok()
        .and_then(|options| options.get(scope, string(scope, name).into()))
        .is_some_and(|value| value.boolean_value(scope))
}

/// `decoder.decode(bytes)`: the text of UTF-8 bytes.
fn decode(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let input = args.get(0);
    if input.is_undefined() {
        return given.set_empty_string();
    }
    let Some(view) = view(scope, input) else {
        return throw_type(scope, "TextDecoder.decode: give an ArrayBuffer or a view of one");
    };
    if option(scope, args.get(1), "stream") {
        return throw_type(scope, "TextDecoder.decode: there is no option stream");
    }
    let this = args.this();
    let (fatal, keep_mark) =
        (option(scope, this.into(), "fatal"), option(scope, this.into(), "ignoreBOM"));
    let mut storage = [0; IN_HEAP];
    let mut bytes = view.get_contents(&mut storage);
    if !keep_mark {
        bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes);
    }
    if fatal && std::str::from_utf8(bytes).is_err() {
        return throw_type(scope, "TextDecoder.decode: the bytes are not UTF-8");
    }
    // V8 replaces the bytes that are not UTF-8 as the web does.
    match v8::String::new_from_utf8(scope, bytes, v8::NewStringType::Normal) {
        Some(text) => given.set(text.into()),
        None => throw_range(scope, "TextDecoder.decode: the text is too long"),
    }
}

/// `new URL(url, base)`: its `href`, which the code cannot change.
fn new_url(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    if !args.is_construct_call() {
        return throw_type(scope, "URL: use new");
    }
    let text = args.get(0).to_rust_string_lossy(scope);
    let base = args.get(1);
    let parsed = if base.is_undefined() {
        Url::parse(&text)
    } else {
        Url::parse(&base.to_rust_string_lossy(scope)).and_then(|base| base.join(&text))
    };
    let Ok(url) = parsed else {
        return throw_type(scope, &format!("Invalid URL: {text}"));
    };
    put_fixed(scope, args.this(), "href", string(scope, url.as_str()).into());
}

/// `url.toString()`.
fn href(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let key = string(scope, "href").into();
    if let Some(href) = args.this().get(scope, key) {
        given.set(href);
    }
}
