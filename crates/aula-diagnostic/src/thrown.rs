//! A thrown JS value as a diagnostic: the frames of a stack (V8, SpiderMonkey, JavaScriptCore),
//! and the diagnostic of an error and its causes at its line in the chapter file.
//!
//! The host reads the stack of each error with [`stack_frames`], maps each frame (a bundle's
//! source map), names its file and leaves out the frames that are not user code. Then
//! [`thrown_diagnostic`] makes the diagnostic.

use crate::{Diagnostic, Frame, Location};

/// One value of a thrown chain, as the host gives it.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Thrown {
    /// True for an `Error`; false for any other thrown value (`message` is its text).
    pub error: bool,
    /// The `name` of the error (`TypeError`).
    pub name: String,
    /// Its `message`.
    pub message: String,
    /// Its `hint`, when it has one.
    pub hint: Option<String>,
    /// Its frames as the host maps and names them, the innermost first. Frames of files that
    /// are not user code are left out.
    pub frames: Vec<Frame>,
    /// The place that a module loader names on the first line of the stack (a syntax error of
    /// an imported module), named by the host ([`syntax_place`]).
    pub place: Option<Location>,
    /// The engine's own diagnostic: an engine rule or an `AulaError`.
    pub own: Option<Diagnostic>,
    /// The place of an `AulaError` with no place of its own: the caller of its define call, or
    /// the place that a module loader found.
    pub defined: Option<Location>,
}

/// The hint of a wrong name: `tsc` names the name and its line.
const TSC: &str = "run tsc: it finds wrong names before aula runs";

/// The path of a frame's file: a `file:` URL as its path.
fn frame_path(at: &str) -> String {
    let Some(rest) = at.strip_prefix("file:") else {
        return at.to_string();
    };
    // `file://host/path`: the path starts at the first `/` after the host.
    let path = match rest.strip_prefix("//") {
        Some(after) => after.find('/').map_or("", |i| &after[i..]),
        None => rest,
    };
    let path = path.split(['?', '#']).next().unwrap_or("");
    percent_decode(path)
}

/// `%xx` escapes as their bytes (`decodeURIComponent`).
fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = |b: u8| (b as char).to_digit(16);
        if bytes[i] == b'%'
            && let (Some(Some(h)), Some(Some(l))) =
                (bytes.get(i + 1).map(|&b| hex(b)), bytes.get(i + 2).map(|&b| hex(b)))
        {
            out.push((h * 16 + l) as u8);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// `text` split as `file:line:col`, the last two numbers of its end.
fn split_place(text: &str) -> Option<(&str, u32, u32)> {
    let (rest, col) = text.rsplit_once(':')?;
    let (file, line) = rest.rsplit_once(':')?;
    let number = |s: &str| {
        (!s.is_empty() && s.bytes().all(|b| b.is_ascii_digit())).then(|| s.parse::<u32>().ok())?
    };
    Some((file, number(line)?, number(col)?))
}

/// One line of a stack as a frame: V8 (`at f (url:1:2)`) or SpiderMonkey and JavaScriptCore
/// (`f@url:1:2`), with `file:` URLs as paths. None for a line that is not a frame.
fn parse_frame(raw: &str) -> Option<Frame> {
    let text = raw.trim();
    let (function, at) = if let Some(body) = text.strip_prefix("at ") {
        match body.strip_suffix(')').and_then(|b| b.rsplit_once(" (")) {
            Some((function, at)) => (function, at),
            None => ("", body),
        }
    } else {
        let (file, _, _) = split_place(text)?;
        let sign = file.rfind('@')?;
        (&text[..sign], &text[sign + 1..])
    };
    let (file, line, col) = split_place(at)?;
    let function = function
        .strip_prefix("async ")
        .or_else(|| function.strip_prefix("new "))
        .unwrap_or(function);
    Some(Frame {
        function: function.to_string(),
        location: Location::new(frame_path(file), line, col),
    })
}

/// The frames of the text of a stack of V8, SpiderMonkey or JavaScriptCore, the innermost
/// first, with `file:` URLs as paths. Lines that are not frames are left out.
pub fn stack_frames(stack: &str) -> Vec<Frame> {
    stack.lines().filter_map(parse_frame).collect()
}

/// The place of a syntax error in an imported module: V8 and Node's TypeScript parser start
/// the stack with `file:line` (a `file:` URL or an absolute path). Column 0.
pub fn syntax_place(stack: &str) -> Option<Location> {
    let first = stack.split('\n').next().unwrap_or("");
    if !(first.starts_with("file:") || first.starts_with('/'))
        || first.chars().any(char::is_whitespace)
    {
        return None;
    }
    let number = |s: &str| {
        (!s.is_empty() && s.bytes().all(|b| b.is_ascii_digit())).then(|| s.parse::<u32>().ok())?
    };
    // `file:line:col`, else `file:line`. The file has at least one character.
    let (file, line) = match split_place(first) {
        Some((file, line, _)) if !file.is_empty() && file != "file" => (file, line),
        _ => {
            let (file, line) = first.rsplit_once(':')?;
            (file, number(line)?)
        }
    };
    if file.is_empty() || file == "file" {
        return None;
    }
    Some(Location::new(frame_path(file), line, 0))
}

/// The text of one value of the chain after the first: `caused by: <Name>: <message>`.
fn cause_text(t: &Thrown) -> String {
    if !t.error || t.name.is_empty() || t.name == "Error" {
        format!("caused by: {}", t.message)
    } else {
        format!("caused by: {}: {}", t.name, t.message)
    }
}

/// The diagnostic of `chain` (the thrown value first, then each cause): the first frame in the
/// chapter file `chapter_file` (as the host names it) is the location, and the frames before it
/// are the stack. An engine diagnostic keeps its own code, message, hint and place, and the
/// chapter line becomes "called at". A JS error gets the code of its kind and the hint of a
/// wrong name. The message ends with one `caused by:` line for each cause.
pub fn thrown_diagnostic(chain: &[Thrown], chapter_file: &str) -> Diagnostic {
    let Some(thrown) = chain.first() else {
        return Diagnostic::error("threw nothing").code("thrown");
    };
    let mut d = if thrown.error {
        error_diagnostic(thrown, chapter_file)
    } else {
        Diagnostic::error(format!("threw {}, not an Error", thrown.message))
            .code("thrown")
            .hint("throw an Error: throw new Error(message)")
    };
    for cause in &chain[1..] {
        d.message.push('\n');
        d.message.push_str(&cause_text(cause));
    }
    d
}

fn error_diagnostic(thrown: &Thrown, chapter_file: &str) -> Diagnostic {
    let all = &thrown.frames;
    let primary = all.iter().position(|f| f.location.file == chapter_file);
    let own = thrown.own.as_ref();
    let at = match primary {
        Some(i) => Some(all[i].location.clone()),
        None if own.is_some() => thrown.defined.clone(),
        None => all.first().map(|f| f.location.clone()),
    };
    let kit: Vec<Frame> = match primary {
        Some(i) => all[..i].to_vec(),
        None => all.iter().skip(1).cloned().collect(),
    };
    let mut location = at;
    let mut message = thrown.message.clone();
    let mut hint = thrown.hint.clone();
    let mut code = "thrown".to_string();
    let mut related = vec![];
    if let Some(own) = own {
        message = own.message.clone();
        hint = own.hint.clone();
        code = own.code.clone().unwrap_or_else(|| "engine-error".into());
        if let Some(place) = &own.location {
            if let Some(at) = &location
                && (place.line != at.line || place.file != at.file)
            {
                related.push(("called at".to_string(), at.clone()));
            }
            location = Some(place.clone());
        }
        related.extend(own.related.iter().cloned());
    } else {
        match thrown.name.as_str() {
            "SyntaxError" => {
                code = "syntax-error".into();
                if let Some(place) = &thrown.place {
                    location = Some(place.clone());
                }
                if message.contains("does not provide an export named") {
                    hint = Some(TSC.into());
                } else {
                    message = format!("syntax error: {message}");
                }
            }
            "ReferenceError" => {
                code = "reference-error".into();
                hint = Some(TSC.into());
            }
            "TypeError" => {
                code = "type-error".into();
                if message.contains(" is not a function") {
                    hint = Some(TSC.into());
                } else if message.starts_with("Cannot read properties of") {
                    hint = Some(
                        "the value before the dot is undefined or null: check that it was made, or returned by the function that made it"
                            .into(),
                    );
                }
            }
            "RangeError" => {
                code = "range-error".into();
                if message.contains("call stack") {
                    hint = Some("too much recursion or a loop that never ends".into());
                }
            }
            _ if message.starts_with("unreachable") => {
                code = "unreachable".into();
                hint = Some(
                    "an engine bug, not a chapter error: report it with the chapter line".into(),
                );
            }
            _ => {}
        }
    }
    let mut d = Diagnostic::error(message).code(code).at_opt(location);
    d.stack = kit;
    d.hint = hint;
    d.related = related;
    d
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frame(function: &str, file: &str, line: u32, col: u32) -> Frame {
        Frame { function: function.into(), location: Location::new(file, line, col) }
    }

    #[test]
    fn reads_a_v8_stack() {
        let stack = "Error: boom\n    at draw (/work/chapter.ts:12:3)\n    at async run (file:///work/my%20kit.ts:4:9)\n    at /work/main.ts:1:1\n    at native";
        assert_eq!(
            stack_frames(stack),
            [
                frame("draw", "/work/chapter.ts", 12, 3),
                frame("run", "/work/my kit.ts", 4, 9),
                frame("", "/work/main.ts", 1, 1),
            ]
        );
    }

    #[test]
    fn reads_a_spidermonkey_stack() {
        let stack =
            "draw@http://localhost:5173/bundle.js:12:3\n@http://localhost:5173/bundle.js:40:1\n";
        assert_eq!(
            stack_frames(stack),
            [
                frame("draw", "http://localhost:5173/bundle.js", 12, 3),
                frame("", "http://localhost:5173/bundle.js", 40, 1),
            ]
        );
    }

    #[test]
    fn reads_a_javascriptcore_stack() {
        let stack =
            "draw@file:///work/chapter.ts:12:3\nnew Shape@file:///work/kit.ts:7:15\nglobal code";
        assert_eq!(
            stack_frames(stack),
            [frame("draw", "/work/chapter.ts", 12, 3), frame("Shape", "/work/kit.ts", 7, 15)]
        );
    }

    #[test]
    fn a_line_that_is_not_a_frame_is_left_out() {
        assert_eq!(stack_frames("Error: something failed\n    at native\nnot a frame"), []);
    }

    #[test]
    fn reads_the_place_of_a_syntax_error() {
        assert_eq!(
            syntax_place("file:///work/chapter.ts:7\n  bad code\nSyntaxError: x"),
            Some(Location::new("/work/chapter.ts", 7, 0))
        );
        assert_eq!(syntax_place("/work/kit.ts:3:9\n"), Some(Location::new("/work/kit.ts", 3, 0)));
        assert_eq!(syntax_place("SyntaxError: x\n    at f (/a.ts:1:1)"), None);
    }

    fn error(name: &str, message: &str, frames: Vec<Frame>) -> Thrown {
        Thrown {
            error: true,
            name: name.into(),
            message: message.into(),
            frames,
            ..Thrown::default()
        }
    }

    #[test]
    fn an_error_is_at_its_first_frame_in_the_chapter_file_with_the_kit_frames_before_it() {
        let thrown = error(
            "TypeError",
            "shape.part is not a function",
            vec![frame("part", "kit/b.ts", 3, 5), frame("draw", "chapter.ts", 58, 9)],
        );
        let d = thrown_diagnostic(&[thrown], "chapter.ts");
        assert_eq!(d.code.as_deref(), Some("type-error"));
        assert_eq!(d.location, Some(Location::new("chapter.ts", 58, 9)));
        assert_eq!(d.stack, [frame("part", "kit/b.ts", 3, 5)]);
        assert_eq!(d.hint.as_deref(), Some(TSC));
    }

    #[test]
    fn an_engine_diagnostic_keeps_its_place_and_names_the_call() {
        let own = Diagnostic::error("show: no paragraph")
            .code("show-before-say")
            .at(Location::new("chapter.ts", 20, 3));
        let thrown = Thrown {
            own: Some(own),
            ..error("ComponentError", "x", vec![frame("draw", "chapter.ts", 58, 9)])
        };
        let d = thrown_diagnostic(&[thrown], "chapter.ts");
        assert_eq!(d.code.as_deref(), Some("show-before-say"));
        assert_eq!(d.location, Some(Location::new("chapter.ts", 20, 3)));
        assert_eq!(d.related, [("called at".to_string(), Location::new("chapter.ts", 58, 9))]);
    }

    #[test]
    fn an_error_with_two_causes_names_each_cause() {
        let chain = [
            error("Error", "read a.json failed: boom", vec![frame("load", "chapter.ts", 4, 1)]),
            error("SyntaxError", "boom", vec![]),
            Thrown { message: "lost".into(), ..Thrown::default() },
        ];
        let d = thrown_diagnostic(&chain, "chapter.ts");
        assert_eq!(d.code.as_deref(), Some("thrown"));
        assert_eq!(
            d.message,
            "read a.json failed: boom\ncaused by: SyntaxError: boom\ncaused by: lost"
        );
        assert_eq!(d.location, Some(Location::new("chapter.ts", 4, 1)));
    }

    #[test]
    fn a_syntax_error_is_at_the_place_of_its_module() {
        let thrown = Thrown {
            place: Some(Location::new("kit.ts", 3, 0)),
            ..error("SyntaxError", "Unexpected token", vec![])
        };
        let d = thrown_diagnostic(&[thrown], "chapter.ts");
        assert_eq!(d.code.as_deref(), Some("syntax-error"));
        assert_eq!(d.message, "syntax error: Unexpected token");
        assert_eq!(d.location, Some(Location::new("kit.ts", 3, 0)));
    }

    #[test]
    fn a_value_that_is_not_an_error_says_so() {
        let d = thrown_diagnostic(&[Thrown { message: "oops".into(), ..Thrown::default() }], "");
        assert_eq!(d.message, "threw oops, not an Error");
        assert_eq!(d.code.as_deref(), Some("thrown"));
    }
}
