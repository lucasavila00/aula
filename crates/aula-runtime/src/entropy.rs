//! The code of a video gets no time of now and no random number: two builds of the same code give the same video.
//!
//! These are all the ways of ES2024 and of `Intl`: `Math.random`, `Date.now`, `Date` as a function, `new Date` with no
//! argument (also of a class that extends `Date`, and with `Reflect.construct`), and `format` and `formatToParts` of an
//! `Intl.DateTimeFormat` with no date. `formatRange` and `formatRangeToParts` refuse a missing date by themselves.
//! `Temporal` is not there (`OF_NOBODY` of `web.rs`).

use crate::run::string;
use crate::web::{method, put};

type Scope<'a, 's, 'i> = &'a mut v8::PinScope<'s, 'i>;
type Args<'s> = v8::FunctionCallbackArguments<'s>;
type Return<'s> = v8::ReturnValue<'s>;

const NO_NUMBERS: &str = "a video has no random numbers: each build must give the same video. \
    Write the numbers, or use m.randomColor(), m.RandomColorGenerator(7) or group.shuffle()";
const NO_CLOCK: &str = "a video has no clock: each build must give the same video. \
    Write the date: new Date(\"2026-01-31\")";

/// Makes each of these functions throw an error when code calls it.
pub fn remove(scope: &mut v8::PinScope<'_, '_>, global: v8::Local<'_, v8::Object>) {
    v8::scope!(let scope, scope);
    let math = object(scope, global, "Math");
    method(scope, math, "random", no_numbers);

    let date = object(scope, global, "Date");
    method(scope, date, "now", no_clock);
    let reflect = object(scope, global, "Reflect");
    let traps = v8::Object::new(scope);
    let null = v8::null(scope).into();
    traps.set_prototype(scope, null);
    method(scope, traps, "apply", no_clock);
    let make = object(scope, reflect, "construct");
    let make = with(scope, new_date, make.into());
    put(scope, traps, "construct", make.into());
    let steady = v8::Proxy::new(scope, date, traps).expect("the global Date is an object");
    let prototype = object(scope, date, "prototype");
    put(scope, prototype, "constructor", steady.into());
    put(scope, global, "Date", steady.into());

    let intl = object(scope, global, "Intl");
    let format = object(scope, intl, "DateTimeFormat");
    let format = object(scope, format, "prototype");
    let parts = object(scope, format, "formatToParts");
    let parts = with(scope, of_a_date, parts.into());
    parts.set_name(string(scope, "formatToParts"));
    put(scope, format, "formatToParts", parts.into());
    // `format` is a getter. It gives a function that has its `Intl.DateTimeFormat`.
    let name = string(scope, "format").into();
    let getter = format.get_own_property_descriptor(scope, name).expect("Intl has format");
    let getter = object(scope, getter.cast(), "get");
    let getter = with(scope, format_of, getter.into());
    let none = v8::undefined(scope).into();
    let mut getter = v8::PropertyDescriptor::new_from_get_set(getter.into(), none);
    getter.set_enumerable(false);
    getter.set_configurable(true);
    format.define_property(scope, name, &getter);
}

/// The property `name` of `of`, which each context of V8 has.
fn object<'s>(
    scope: &v8::PinScope<'s, '_>,
    of: v8::Local<'_, v8::Object>,
    name: &str,
) -> v8::Local<'s, v8::Object> {
    let value = of.get(scope, string(scope, name).into());
    value.and_then(|value| value.try_into().ok()).expect("V8 has the objects of ES2024 and Intl")
}

/// The function `call`, which gets the function `own` of V8 as its data.
fn with<'s>(
    scope: &v8::PinScope<'s, '_>,
    call: impl v8::MapFnTo<v8::FunctionCallback>,
    own: v8::Local<'s, v8::Value>,
) -> v8::Local<'s, v8::Function> {
    v8::Function::builder(call)
        .data(own)
        .length(1)
        .constructor_behavior(v8::ConstructorBehavior::Throw)
        .build(scope)
        .expect("V8 makes a function")
}

fn throw(scope: &v8::PinScope<'_, '_>, message: &str) {
    let error = v8::Exception::error(scope, string(scope, message));
    scope.throw_exception(error);
}

fn no_numbers(scope: Scope<'_, '_, '_>, _: Args<'_>, _: Return<'_>) {
    throw(scope, NO_NUMBERS);
}

fn no_clock(scope: Scope<'_, '_, '_>, _: Args<'_>, _: Return<'_>) {
    throw(scope, NO_CLOCK);
}

/// Calls the function of V8 of `args` on `this`. An error of it goes on to the caller.
fn call_own(
    scope: Scope<'_, '_, '_>,
    args: &Args<'_>,
    this: v8::Local<'_, v8::Value>,
    mut given: Return<'_>,
) {
    let own = args.data().cast::<v8::Function>();
    let all: Vec<_> = (0..args.length()).map(|i| args.get(i)).collect();
    if let Some(value) = own.call(scope, this, &all) {
        given.set(value);
    }
}

/// `new Date(…)`, as the trap `construct` gets it: the class, the list of the arguments, and the class after `new`.
fn new_date(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    if args.get(1).cast::<v8::Array>().length() == 0 {
        return throw(scope, NO_CLOCK);
    }
    let nothing = v8::undefined(scope).into();
    call_own(scope, &args, nothing, given);
}

/// `format(date)` or `formatToParts(date)`.
fn of_a_date(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    if args.get(0).is_undefined() {
        return throw(scope, NO_CLOCK);
    }
    call_own(scope, &args, args.this().into(), given);
}

/// The getter `format`: the function of V8, which then needs a date.
fn format_of(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let own = args.data().cast::<v8::Function>();
    if let Some(format) = own.call(scope, args.this().into(), &[]) {
        given.set(with(scope, of_a_date, format).into());
    }
}
