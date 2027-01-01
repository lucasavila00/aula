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

/// An error in markup. `message` says what is wrong, with the names of the tags that take part in
/// it, and `hint` says what to write: the author can fix each one with no other text.
#[derive(Debug, PartialEq)]
pub struct MarkupError {
    /// What is wrong.
    pub message: String,
    /// How to fix it: what to write.
    pub hint: &'static str,
}

fn error(message: String, hint: &'static str) -> MarkupError {
    MarkupError { message, hint }
}

/// The tags of markup.
const TAGS: [&str; 4] = ["b", "i", "span", "gradient"];

/// A tag that is open: its name, its attributes, and the character where it starts.
struct Open {
    tag: String,
    attrs: Vec<(&'static str, String)>,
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

/// The attributes that `tag` can have. Each group is the names of one attribute, and its first name is the one of the
/// messages.
fn attributes_of(tag: &str) -> &'static [&'static [&'static str]] {
    match tag {
        "span" => &[
            &["foreground", "fgcolor", "color"],
            &["weight", "font_weight"],
            &["style", "font_style"],
        ],
        "gradient" => &[&["from"], &["to"]],
        _ => &[],
    }
}

/// How to write the attributes of `tag`.
fn written(tag: &str) -> &'static str {
    match tag {
        "span" => "use foreground, weight or style, for example <span foreground=\"#FF0000\">",
        "gradient" => "write <gradient from=\"#RRGGBB\" to=\"#RRGGBB\">",
        _ => "write the tag with no attribute, or use <span>",
    }
}

/// The attributes `name="value"` or `name='value'` of the text of an opening `tag`, each with the first name of its
/// group. All of the text must be attributes that the tag has, and `<gradient>` has `from` and `to`.
fn attributes(tag: &str, text: &str) -> Result<Vec<(&'static str, String)>, MarkupError> {
    let mut out: Vec<(&'static str, String, &str)> = vec![];
    let mut rest = text.trim_start();
    while !rest.is_empty() {
        let end = rest.find(|c: char| c == '=' || c.is_whitespace()).unwrap_or(rest.len());
        let name = &rest[..end];
        let Some(group) = attributes_of(tag).iter().find(|group| group.contains(&name)) else {
            return Err(error(format!("<{tag}> has no attribute {name:?}"), written(tag)));
        };
        let value = rest[end..].trim_start().strip_prefix('=').map(str::trim_start);
        let quoted = value.and_then(|value| {
            let quote = value.chars().next().filter(|c| matches!(c, '"' | '\''))?;
            value[1..].split_once(quote)
        });
        let Some((value, after)) = quoted else {
            let given = value.unwrap_or("").split_whitespace().next().unwrap_or("");
            return Err(error(
                format!("the value of {name} in <{tag}> has no quotes: {name}={given}"),
                "write the value between two quotes, for example foreground=\"#FF0000\"",
            ));
        };
        if let Some((_, _, first)) = out.iter().find(|(one, _, _)| *one == group[0]) {
            let message = if *first == name {
                format!("<{tag}> has the attribute {name} two times")
            } else {
                format!("<{tag}> has {first} and {name}, which are two names of one attribute")
            };
            return Err(error(message, "write it one time"));
        }
        out.push((group[0], value.to_string(), name));
        rest = after.trim_start();
    }
    let out: Vec<(&'static str, String)> =
        out.into_iter().map(|(group, value, _)| (group, value)).collect();
    // A colour that is not there is not a colour that is wrong: the error names the attribute.
    if tag == "gradient" {
        for name in ["from", "to"] {
            if attr(&out, name).is_none() {
                return Err(error(format!("<{tag}> has no attribute {name:?}"), written(tag)));
            }
        }
    }
    Ok(out)
}

/// The value of the attribute whose group starts with `name`.
fn attr<'a>(attrs: &'a [(&'static str, String)], name: &str) -> Option<&'a str> {
    attrs.iter().find(|(one, _)| *one == name).map(|(_, value)| value.as_str())
}

/// A slant of markup, in capitals.
fn slant(value: &str) -> Result<String, MarkupError> {
    let name = value.to_uppercase();
    if matches!(name.as_str(), "NORMAL" | "ITALIC" | "OBLIQUE") {
        return Ok(name);
    }
    Err(error(format!("the style {value:?} is not a slant"), "use normal, italic or oblique"))
}

/// A colour of markup, as written: one of Manim's hex forms.
fn color(value: &str) -> Result<String, MarkupError> {
    channels(value, 1.0).map(|_| value.to_string()).map_err(|_| {
        error(format!("the colour {value:?} is not a hex colour"), "write it as #RRGGBB")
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
                    "use <b>, <i>, <span> or <gradient>",
                ));
            }
            if close {
                if !attr_text.trim().is_empty() {
                    let given = attr_text.trim();
                    return Err(error(
                        format!("</{name}> has the text {given:?}, and a closing tag has none"),
                        "write the attributes in the opening tag",
                    ));
                }
                let top = match open.pop() {
                    Some(top) if top.tag == name => top,
                    // A tag opened inside `<name>` and is still open: it closes first, and the author must
                    // know which one. With no `<name>` below it, none is open.
                    Some(top) if open.iter().any(|t| t.tag == name) => {
                        return Err(error(
                            format!(
                                "</{name}> closes no open <{name}>: <{}> is still open and must close first",
                                top.tag
                            ),
                            "close the tags in the reverse order in which they opened",
                        ));
                    }
                    _ => {
                        return Err(error(
                            format!("</{name}> closes no open <{name}>"),
                            "write the opening tag before it, or remove the closing tag",
                        ));
                    }
                };
                let slot = slots.pop().unwrap_or(0);
                let key = format!("[{}:{length}]", top.start);
                closed.push((slot, top, key));
            } else {
                let attrs = attributes(&name, attr_text)?;
                open.push(Open { tag: name, attrs, start: length });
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
                _ => {
                    return Err(error(
                        format!("unknown entity &{entity};"),
                        "use &lt; &gt; &amp; &quot; or &apos;, or write the character itself",
                    ));
                }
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
        return Err(error(
            format!("<{}> is not closed", unclosed.tag),
            "write its closing tag: </b> closes <b>",
        ));
    }
    closed.sort_by_key(|(slot, _, _)| *slot);
    for (_, tag, key) in closed {
        let a = &tag.attrs;
        match tag.tag.as_str() {
            "b" => out.weights.push((key, "BOLD".into())),
            "i" => out.slants.push((key, "ITALIC".into())),
            "gradient" => {
                // `attributes` refused a gradient without one of them.
                let both = |name| attr(a, name).expect("a gradient has `from` and `to`");
                let (from, to) = (color(both("from"))?, color(both("to"))?);
                out.gradients.push((key, [from, to]));
            }
            _ => {
                if let Some(c) = attr(a, "foreground") {
                    out.colors.push((key.clone(), color(c)?));
                }
                if let Some(w) = attr(a, "weight") {
                    out.weights.push((key.clone(), w.to_uppercase()));
                }
                if let Some(s) = attr(a, "style") {
                    out.slants.push((key, slant(s)?));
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

    #[test]
    fn an_attribute_that_is_not_read_is_an_error() {
        for (bad, message) in [
            (
                "<span color=#FF0000>x</span>",
                "the value of color in <span> has no quotes: color=#FF0000",
            ),
            ("<span color>x</span>", "the value of color in <span> has no quotes: color="),
            (
                "<span color=\"#FF0000>x</span>",
                "the value of color in <span> has no quotes: color=\"#FF0000",
            ),
            ("<span colr=\"#FF0000\">x</span>", "<span> has no attribute \"colr\""),
            ("<b color=\"#FF0000\">x</b>", "<b> has no attribute \"color\""),
            (
                "<gradient from=\"#fff\" to=\"#000\" offset=\"1\">x</gradient>",
                "<gradient> has no attribute \"offset\"",
            ),
            (
                "<span color=\"#FF0000\" color=\"#00FF00\">x</span>",
                "<span> has the attribute color two times",
            ),
            (
                "<span color=\"#FF0000\" foreground=\"#00FF00\">x</span>",
                "<span> has color and foreground, which are two names of one attribute",
            ),
            (
                "<span weight=\"bold\">x</span weight=\"bold\">",
                "</span> has the text \"weight=\\\"bold\\\"\", and a closing tag has none",
            ),
            ("<span style=\"italics\">x</span>", "the style \"italics\" is not a slant"),
        ] {
            let error = markup(bad).unwrap_err();
            assert_eq!(error.message, message, "{bad}");
            assert!(!error.hint.is_empty(), "{bad}");
        }
        let two = "<span font_weight = 'bold'\n  fgcolor=\"#FF0000\">x</span>";
        let read = markup(two).unwrap();
        assert_eq!(
            (read.weights, read.colors),
            (vec![pair("[0:1]", "BOLD")], vec![pair("[0:1]", "#FF0000")],)
        );
    }

    #[test]
    fn an_error_says_what_is_wrong_and_what_to_write() {
        for (bad, message, hint) in [
            (
                "a &nbsp; b",
                "unknown entity &nbsp;",
                "use &lt; &gt; &amp; &quot; or &apos;, or write the character itself",
            ),
            (
                "x</b>",
                "</b> closes no open <b>",
                "write the opening tag before it, or remove the closing tag",
            ),
            (
                "<b><i>x</b></i>",
                "</b> closes no open <b>: <i> is still open and must close first",
                "close the tags in the reverse order in which they opened",
            ),
            (
                "<i>x</b>",
                "</b> closes no open <b>",
                "write the opening tag before it, or remove the closing tag",
            ),
            ("<b>x<i>y", "<i> is not closed", "write its closing tag: </b> closes <b>"),
            (
                "<gradient to=\"#FF0000\">x</gradient>",
                "<gradient> has no attribute \"from\"",
                "write <gradient from=\"#RRGGBB\" to=\"#RRGGBB\">",
            ),
            (
                "<gradient from=\"#FF0000\">x</gradient>",
                "<gradient> has no attribute \"to\"",
                "write <gradient from=\"#RRGGBB\" to=\"#RRGGBB\">",
            ),
        ] {
            let error = markup(bad).unwrap_err();
            assert_eq!((error.message, error.hint), (message.to_owned(), hint), "{bad}");
        }
    }
}
