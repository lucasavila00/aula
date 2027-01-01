//! A thrown JS value as a diagnostic: the frames of a stack of V8,
//! and the diagnostic of an error and its causes at its line in the chapter file.
//!
//! The host reads the stack of each error with [`stack_frames`], maps each frame to its
//! file, names the file and leaves out the frames that are not user code. Then
//! [`thrown_diagnostic`] makes the diagnostic.

use crate::bindings::aula::engine::types::{CallFrame, Diagnostic, Location, Related};
use crate::bindings::exports::aula::engine::engine::Thrown;
use crate::convert::err_code;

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

/// One line of a stack as a frame (`at f (url:1:2)`), with `file:` URLs as paths. None for a line that is not a frame.
fn parse_frame(raw: &str) -> Option<CallFrame> {
    let body = raw.trim().strip_prefix("at ")?;
    let (function, at) =
        body.strip_suffix(')').and_then(|b| b.rsplit_once(" (")).unwrap_or(("", body));
    let (file, line, col) = split_place(at)?;
    let function = function
        .strip_prefix("async ")
        .or_else(|| function.strip_prefix("new "))
        .unwrap_or(function);
    Some(CallFrame {
        function: function.to_string(),
        location: Location { file: frame_path(file), line, col },
    })
}

/// The frames of the text of a stack of V8, the innermost first, with `file:` URLs as paths. Lines that are not frames are left out.
pub(crate) fn stack_frames(stack: &str) -> Vec<CallFrame> {
    stack.lines().filter_map(parse_frame).collect()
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
pub(crate) fn thrown_diagnostic(chain: &[Thrown], chapter_file: &str) -> Diagnostic {
    let Some(thrown) = chain.first() else {
        return err_code("threw nothing".to_string(), None, "thrown");
    };
    let mut d = if thrown.error {
        error_diagnostic(thrown, chapter_file)
    } else {
        err_code(
            format!("threw {}, not an Error", thrown.message),
            Some("throw an Error: throw new Error(message)"),
            "thrown",
        )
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
    let own = thrown.diagnostic.as_ref();
    let at = match primary {
        Some(i) => Some(all[i].location.clone()),
        None if own.is_some() => thrown.defined.clone(),
        None => all.first().map(|f| f.location.clone()),
    };
    let kit: Vec<CallFrame> = match primary {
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
                related.push(Related { label: "called at".to_string(), location: at.clone() });
            }
            location = Some(place.clone());
        }
        related.extend(own.related.iter().cloned());
    } else {
        match thrown.name.as_str() {
            "SyntaxError" => {
                code = "syntax-error".into();
                if !message.contains("does not provide an export named") {
                    message = format!("syntax error: {message}");
                }
            }
            "ReferenceError" => {
                code = "reference-error".into();
            }
            "TypeError" => {
                code = "type-error".into();
                if message.starts_with("Cannot read properties of") {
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
            _ => {}
        }
    }
    Diagnostic { location, stack: kit, related, ..err_code(message, hint.as_deref(), &code) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frame(function: &str, file: &str, line: u32, col: u32) -> CallFrame {
        CallFrame { function: function.into(), location: Location { file: file.into(), line, col } }
    }

    fn place(l: &Location) -> (&str, u32, u32) {
        (&l.file, l.line, l.col)
    }

    #[test]
    fn reads_a_v8_stack() {
        let stack = "Error: boom\n    at draw (/work/chapter.ts:12:3)\n    at async run (file:///work/my%20kit.ts:4:9)\n    at /work/main.ts:1:1\n    at native";
        let frames = stack_frames(stack);
        let read: Vec<_> =
            frames.iter().map(|f| (f.function.as_str(), place(&f.location))).collect();
        assert_eq!(
            read,
            [
                ("draw", ("/work/chapter.ts", 12, 3)),
                ("run", ("/work/my kit.ts", 4, 9)),
                ("", ("/work/main.ts", 1, 1)),
            ]
        );
    }

    #[test]
    fn a_line_that_is_not_a_frame_is_left_out() {
        assert!(stack_frames("Error: something failed\n    at native\nnot a frame").is_empty());
    }

    /// A thrown value that is not an error.
    fn value(message: &str) -> Thrown {
        Thrown {
            error: false,
            name: String::new(),
            message: message.into(),
            hint: None,
            frames: vec![],
            diagnostic: None,
            defined: None,
        }
    }

    fn error(name: &str, message: &str, frames: Vec<CallFrame>) -> Thrown {
        Thrown { error: true, name: name.into(), frames, ..value(message) }
    }

    #[test]
    fn an_error_with_two_causes_names_each_cause() {
        let chain = [
            error("Error", "read a.json failed: boom", vec![frame("load", "chapter.ts", 4, 1)]),
            error("SyntaxError", "boom", vec![]),
            value("lost"),
        ];
        let d = thrown_diagnostic(&chain, "chapter.ts");
        assert_eq!(d.code.as_deref(), Some("thrown"));
        assert_eq!(
            d.message,
            "read a.json failed: boom\ncaused by: SyntaxError: boom\ncaused by: lost"
        );
        assert_eq!(d.location.as_ref().map(place), Some(("chapter.ts", 4, 1)));
    }

    #[test]
    fn a_value_that_is_not_an_error_says_so() {
        let d = thrown_diagnostic(&[value("oops")], "");
        assert_eq!(d.message, "threw oops, not an Error");
        assert_eq!(d.code.as_deref(), Some("thrown"));
    }
}
