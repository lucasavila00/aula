//! Pango markup, as Manim's `MarkupText` takes it: `<b>`, `<i>`, `<span foreground="#…"
//! weight="…" style="…">` and Manim's `<gradient from="#…" to="#…">`, and the entities
//! `&lt; &gt; &amp; &quot; &apos;`.

use crate::color::channels;

/// The plain text of markup, and what its tags set. Each key is a slice `"[start:end]"` of the
/// text, counted in characters.
#[derive(Debug, Default, PartialEq)]
pub struct Marked {
    /// The text with no tags, its entities replaced.
    pub text: String,
    /// The colour of each `<span>` with a colour, as written.
    pub colors: Vec<(String, String)>,
    /// The weight of each `<b>`, and of each `<span>` with a weight, in capitals.
    pub weights: Vec<(String, String)>,
    /// The slant of each `<i>`, and of each `<span>` with a style, in capitals.
    pub slants: Vec<(String, String)>,
    /// The two colours of each `<gradient>`, as written.
    pub gradients: Vec<(String, [String; 2])>,
}

/// An error in markup: what is wrong, and how to fix it.
#[derive(Debug, PartialEq)]
pub struct MarkupError {
    /// What is wrong.
    pub message: String,
    /// How to fix it.
    pub hint: Option<&'static str>,
}

fn error(message: String, hint: Option<&'static str>) -> MarkupError {
    MarkupError { message, hint }
}

/// The tags of markup.
const TAGS: [&str; 4] = ["b", "i", "span", "gradient"];

/// A tag that is open: its name, its attributes, and the character where it starts.
struct Open {
    tag: String,
    attrs: Vec<(String, String)>,
    start: usize,
}

/// A tag at `i` of `s` (`<name …>` or `</name …>`): whether it closes, its name, its
/// attributes text, and the byte after it.
fn tag_at(s: &str, i: usize) -> Option<(bool, &str, &str, usize)> {
    let rest = s[i..].strip_prefix('<')?;
    let (close, rest) = match rest.strip_prefix('/') {
        Some(r) => (true, r),
        None => (false, rest),
    };
    let name_len = rest.bytes().take_while(u8::is_ascii_alphabetic).count();
    if name_len == 0 {
        return None;
    }
    let after = &rest[name_len..];
    let end = after.find('>')?;
    let next = i + 1 + usize::from(close) + name_len + end + 1;
    Some((close, &rest[..name_len], &after[..end], next))
}

/// An entity at `i` of `s` (`&name;`): its name and the byte after it.
fn entity_at(s: &str, i: usize) -> Option<(&str, usize)> {
    let rest = s[i..].strip_prefix('&')?;
    let len = rest.bytes().take_while(|c| c.is_ascii_alphanumeric() || *c == b'_').count();
    if len == 0 || rest.as_bytes().get(len) != Some(&b';') {
        return None;
    }
    Some((&rest[..len], i + 1 + len + 1))
}

/// The attributes `name="value"` or `name='value'` of the text of a tag.
fn attributes(text: &str) -> Vec<(String, String)> {
    let b = text.as_bytes();
    let word = |c: u8| c.is_ascii_alphanumeric() || c == b'_';
    let mut out: Vec<(String, String)> = vec![];
    let mut i = 0;
    while i < b.len() {
        let found = (|| {
            let n = b[i..].iter().take_while(|c| word(**c)).count();
            if n == 0 {
                return None;
            }
            let mut j = i + n;
            j += text[j..].len() - text[j..].trim_start().len();
            if b.get(j) != Some(&b'=') {
                return None;
            }
            j += 1;
            j += text[j..].len() - text[j..].trim_start().len();
            let quote = *b.get(j).filter(|q| matches!(q, b'"' | b'\''))?;
            let close = text[j + 1..].find(quote as char)?;
            let value = &text[j + 1..j + 1 + close];
            Some(((text[i..i + n].to_string(), value.to_string()), j + 1 + close + 1))
        })();
        match found {
            Some((pair, next)) => {
                match out.iter_mut().find(|(k, _)| *k == pair.0) {
                    Some(old) => old.1 = pair.1,
                    None => out.push(pair),
                }
                i = next;
            }
            None => i += text[i..].chars().next().map_or(1, char::len_utf8),
        }
    }
    out
}

fn attr<'a>(attrs: &'a [(String, String)], names: &[&str]) -> Option<&'a str> {
    names.iter().find_map(|n| attrs.iter().find(|(k, _)| k == n).map(|(_, v)| v.as_str()))
}

/// A colour of markup, as written: one of Manim's hex forms.
fn color(value: &str) -> Result<String, MarkupError> {
    channels(value, 1.0).map(|_| value.to_string()).map_err(|_| {
        error(format!("the colour {value:?} is not a hex colour"), Some("write it as #RRGGBB"))
    })
}

/// The plain text of `markup` and what its tags set.
pub fn markup(markup: &str) -> Result<Marked, MarkupError> {
    let mut out = Marked::default();
    let mut length = 0;
    let mut open: Vec<Open> = vec![];
    // The closed tags, in the order in which they opened.
    let mut closed: Vec<(usize, Open, String)> = vec![];
    let mut opened = 0;
    let mut slots: Vec<usize> = vec![];
    let mut i = 0;
    let push = |out: &mut Marked, chunk: &str, length: &mut usize| {
        out.text.push_str(chunk);
        *length += chunk.chars().count();
    };
    while i < markup.len() {
        if let Some((close, tag, attr_text, next)) = tag_at(markup, i) {
            let name = tag.to_lowercase();
            if !TAGS.contains(&name.as_str()) {
                return Err(error(
                    format!("the tag <{name}> is not available"),
                    Some("use <b>, <i>, <span> or <gradient>"),
                ));
            }
            if close {
                let top = open.pop().filter(|t| t.tag == name);
                let Some(top) = top else {
                    return Err(error(format!("</{name}> closes no open <{name}>"), None));
                };
                let slot = slots.pop().unwrap_or(0);
                let key = format!("[{}:{length}]", top.start);
                closed.push((slot, top, key));
            } else {
                open.push(Open { tag: name, attrs: attributes(attr_text), start: length });
                slots.push(opened);
                opened += 1;
            }
            i = next;
            continue;
        }
        if let Some((entity, next)) = entity_at(markup, i) {
            let chunk = match entity {
                "lt" => "<",
                "gt" => ">",
                "amp" => "&",
                "quot" => "\"",
                "apos" => "'",
                _ => return Err(error(format!("unknown entity &{entity};"), None)),
            };
            push(&mut out, chunk, &mut length);
            i = next;
            continue;
        }
        let rest = &markup[i..];
        let len = match rest.find(['<', '&']) {
            Some(0) => 1,
            Some(n) => n,
            None => rest.len(),
        };
        push(&mut out, &rest[..len], &mut length);
        i += len;
    }
    if let Some(unclosed) = open.last() {
        return Err(error(format!("<{}> is not closed", unclosed.tag), None));
    }
    closed.sort_by_key(|(slot, _, _)| *slot);
    for (_, tag, key) in closed {
        let a = &tag.attrs;
        match tag.tag.as_str() {
            "b" => out.weights.push((key, "BOLD".into())),
            "i" => out.slants.push((key, "ITALIC".into())),
            "gradient" => {
                let from = color(attr(a, &["from"]).unwrap_or(""))?;
                let to = color(attr(a, &["to"]).unwrap_or(""))?;
                out.gradients.push((key, [from, to]));
            }
            _ => {
                if let Some(c) = attr(a, &["foreground", "fgcolor", "color"]) {
                    out.colors.push((key.clone(), color(c)?));
                }
                if let Some(w) = attr(a, &["weight", "font_weight"]) {
                    out.weights.push((key.clone(), w.to_uppercase()));
                }
                if let Some(s) = attr(a, &["style", "font_style"]) {
                    out.slants.push((key, s.to_uppercase()));
                }
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pair(k: &str, v: &str) -> (String, String) {
        (k.into(), v.into())
    }

    #[test]
    fn nested_tags_give_their_slices() {
        let m = markup(
            "a <b>bold <span foreground=\"#FF0000\" style='italic'>red</span></b> &amp; é<i>x</i>",
        )
        .unwrap();
        assert_eq!(m.text, "a bold red & éx");
        // The tags in the order in which they open.
        assert_eq!(m.weights, [pair("[2:10]", "BOLD")]);
        assert_eq!(m.colors, [pair("[7:10]", "#FF0000")]);
        assert_eq!(m.slants, [pair("[7:10]", "ITALIC"), pair("[14:15]", "ITALIC")]);
        let g = markup("<gradient from=\"#fff\" to=\"#000000\">ab</gradient>").unwrap();
        assert_eq!(
            g.gradients,
            [("[0:2]".to_string(), ["#fff".to_string(), "#000000".to_string()])]
        );
    }

    #[test]
    fn a_lone_angle_bracket_is_text() {
        assert_eq!(markup("1 < 2 & 3").unwrap().text, "1 < 2 & 3");
    }

    #[test]
    fn bad_markup_is_an_error() {
        for bad in
            ["<u>x</u>", "<b>x", "x</b>", "<b>x</i>", "&nbsp;", "<span color=\"red\">x</span>"]
        {
            assert!(markup(bad).is_err(), "{bad}");
        }
    }
}
