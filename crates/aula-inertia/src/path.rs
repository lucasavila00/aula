//! The declaration of a page and of an action, the match of a path, and the links.

use std::marker::PhantomData;

use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, percent_decode_str, utf8_percent_encode};
use serde::Serialize;
use serde_json::Value;
use url::form_urlencoded;

use crate::page::{fields, number_text};

/// A page: its path, and the types of its path parameters, of its query and of its props.
pub struct Page<P, S, T> {
    pub(crate) path: &'static str,
    types: PhantomData<fn() -> (P, S, T)>,
}

impl<P, S, T> Page<P, S, T> {
    /// The page at `path`, for example `/projects/{repository}/drafts/{...branch}`.
    #[must_use]
    pub const fn new(path: &'static str) -> Self {
        Self { path, types: PhantomData }
    }
}

impl<P: Serialize, S: Serialize, T> Page<P, S, T> {
    /// The link of the page: its path and its query.
    ///
    /// # Panics
    ///
    /// When `params` has no value for a parameter of the path.
    pub fn href(&self, params: &P, search: &S) -> String {
        let params = texts(params);
        let path = parts(self.path).map(|part| {
            let text = |name| {
                let found = params.iter().find(|(field, _)| field == name);
                &found
                    .unwrap_or_else(|| panic!("the link of {} has no parameter {name}", self.path))
                    .1
            };
            match part {
                Part::Text(text) => text.to_owned(),
                Part::Param(name) => encode(text(name)),
                Part::Rest(name) => text(name).split('/').map(encode).collect::<Vec<_>>().join("/"),
            }
        });
        let path = path.collect::<Vec<_>>().join("/");
        let query =
            form_urlencoded::Serializer::new(String::new()).extend_pairs(texts(search)).finish();
        if query.is_empty() { format!("/{path}") } else { format!("/{path}?{query}") }
    }
}

/// An action: its path and the type of its body.
pub struct Action<B> {
    pub(crate) path: &'static str,
    body: PhantomData<fn() -> B>,
}

impl<B> Action<B> {
    /// The path of the action.
    #[must_use]
    pub const fn path(&self) -> &'static str {
        self.path
    }

    /// The action at `path`, which has only fixed segments.
    #[must_use]
    pub const fn new(path: &'static str) -> Self {
        Self { path, body: PhantomData }
    }
}

/// The texts and the numbers of `value`, as a link writes them.
fn texts(value: &impl Serialize) -> Vec<(String, String)> {
    let fields = fields(value).expect("the types of a link have fields of text and numbers");
    let texts =
        fields.0.into_iter().filter_map(|(name, json)| match serde_json::from_str(json.get()) {
            Ok(Value::String(text)) => Some((name, text)),
            Ok(Value::Number(number)) => Some((name, number_text(number.as_f64()?))),
            _ => None,
        });
    texts.collect()
}

enum Part {
    Text(&'static str),
    Param(&'static str),
    Rest(&'static str),
}

/// The segments of the pattern of a path. `/` has none.
fn parts(pattern: &'static str) -> impl Iterator<Item = Part> {
    pattern.split('/').filter(|segment| !segment.is_empty()).map(|segment| {
        match segment.strip_prefix('{').and_then(|name| name.strip_suffix('}')) {
            None => Part::Text(segment),
            Some(name) => name.strip_prefix("...").map_or(Part::Param(name), Part::Rest),
        }
    })
}

/// The names of the parameters of `pattern`.
pub(crate) fn names(pattern: &'static str) -> Vec<&'static str> {
    let names = parts(pattern).filter_map(|part| match part {
        Part::Text(_) => None,
        Part::Param(name) | Part::Rest(name) => Some(name),
    });
    names.collect()
}

/// The parameters of `pathname`, or `None` when it does not match `pattern`.
pub(crate) fn matches(
    pattern: &'static str,
    pathname: &str,
) -> Option<Vec<(&'static str, String)>> {
    let mut values = Vec::new();
    // What is left of the path: `None` after its last segment.
    let mut left = pathname.strip_prefix('/').filter(|path| !path.is_empty());
    for part in parts(pattern) {
        let path = left?;
        if let Part::Rest(name) = part {
            values.push((name, decode(path)?));
            return Some(values);
        }
        let segment;
        (segment, left) =
            path.split_once('/').map_or((path, None), |(segment, rest)| (segment, Some(rest)));
        match part {
            Part::Text(text) if text == segment => {}
            Part::Param(name) => values.push((name, decode(segment)?)),
            _ => return None,
        }
    }
    left.is_none().then_some(values)
}

/// `decodeURIComponent`: `None` for a text that is not valid, and for an empty text.
fn decode(text: &str) -> Option<String> {
    let hex = |after: &str| {
        after.len() >= 2 && after.bytes().take(2).all(|byte| byte.is_ascii_hexdigit())
    };
    if text.is_empty() || !text.split('%').skip(1).all(hex) {
        return None;
    }
    percent_decode_str(text).decode_utf8().ok().map(Into::into)
}

/// `encodeURIComponent`, but `@` and `:` stay, as a path allows them.
fn encode(text: &str) -> String {
    const ENCODED: &AsciiSet = &NON_ALPHANUMERIC
        .remove(b'-')
        .remove(b'_')
        .remove(b'.')
        .remove(b'!')
        .remove(b'~')
        .remove(b'*')
        .remove(b'\'')
        .remove(b'(')
        .remove(b')')
        .remove(b'@')
        .remove(b':');
    utf8_percent_encode(text, ENCODED).to_string()
}
