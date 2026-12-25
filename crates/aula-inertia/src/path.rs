//! The declaration of a page, of an action and of an endpoint, the match of a path, and the links.

use std::marker::PhantomData;

use axum::http::Method;
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, percent_decode_str, utf8_percent_encode};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;
use url::form_urlencoded;

use crate::page::{fields, number_text};
use crate::read::{needed, read_texts};

/// The methods of a page.
pub(crate) const READ: &[Method] = &[Method::GET, Method::HEAD];
/// The methods of an endpoint that takes each one: its handler gives the refusal.
pub const ANY: &[Method] = &[];

/// The parameters of a path as texts, by name.
#[derive(Clone)]
pub struct Params(Vec<(&'static str, String)>);

impl Params {
    /// The parameter `name`.
    #[must_use]
    pub fn get(&self, name: &str) -> Option<&str> {
        self.0.iter().find(|(own, _)| *own == name).map(|(_, text)| &**text)
    }

    /// No parameters.
    pub(crate) const fn none() -> Self {
        Self(Vec::new())
    }

    /// The same parameters, with the text `text` for `name`.
    pub(crate) fn with(mut self, name: &str, text: String) -> Self {
        self.0.iter_mut().filter(|(own, _)| *own == name).for_each(|own| own.1.clone_from(&text));
        self
    }
}

/// A path with typed parameters. Its pattern is the one text of the path: it makes the link and reads it.
pub(crate) struct Path<P> {
    pub(crate) pattern: &'static str,
    params: PhantomData<fn() -> P>,
}

impl<P> Path<P> {
    const fn new(pattern: &'static str) -> Self {
        Self { pattern, params: PhantomData }
    }
}

impl<P: Serialize> Path<P> {
    fn href(&self, params: &P) -> String {
        let params = texts(params);
        write(self.pattern, |name| Some(&*params.iter().find(|(field, _)| field == name)?.1))
    }
}

impl<P: DeserializeOwned> Path<P> {
    /// The parameters of `pathname`, or `None` when it is another path.
    pub(crate) fn find(&self, pathname: &str) -> Option<(Params, P)> {
        let params = matches(self.pattern, pathname)?;
        let texts = params.0.iter().map(|(name, text)| ((*name).to_owned(), text.clone()));
        let read = read_texts(texts).ok()?;
        Some((params, read))
    }

    /// # Panics
    ///
    /// When the fields of `P` are not the parameters of the path, or have a type that a link cannot have.
    pub(crate) fn check(&self) {
        let (mut fields, mut params) = (needed::<P>(), names(self.pattern));
        fields.sort();
        params.sort_unstable();
        assert_eq!(fields, params, "the parameters of {} are the fields of its type", self.pattern);
    }
}

/// A page: its path, the types of its path parameters, of its query and of its props, and who can ask.
pub struct Page<P, S, T, W> {
    pub(crate) path: Path<P>,
    pub(crate) who: W,
    types: PhantomData<fn() -> (S, T)>,
}

impl<P, S, T, W> Page<P, S, T, W> {
    /// The page at `path`, for example `/projects/{repository}/drafts/{...branch}`, for `who`.
    #[must_use]
    pub const fn new(path: &'static str, who: W) -> Self {
        Self { path: Path::new(path), who, types: PhantomData }
    }
}

impl<P: Serialize, S: Serialize, T, W> Page<P, S, T, W> {
    /// The link of the page: its path and its query.
    ///
    /// # Panics
    ///
    /// When `params` has no value for a parameter of the path.
    pub fn href(&self, params: &P, search: &S) -> String {
        let path = self.path.href(params);
        let query =
            form_urlencoded::Serializer::new(String::new()).extend_pairs(texts(search)).finish();
        if query.is_empty() { path } else { format!("{path}?{query}") }
    }
}

impl<P: DeserializeOwned, S, T, W> Page<P, S, T, W> {
    /// The parameters of the path `pathname`, or `None` when it is not one of the page.
    pub fn read(&self, pathname: &str) -> Option<P> {
        self.path.find(pathname).map(|(_, params)| params)
    }
}

/// An action: its path, the type of its body, and who can ask.
pub struct Action<B, W> {
    pub(crate) path: &'static str,
    pub(crate) who: W,
    body: PhantomData<fn() -> B>,
}

impl<B, W> Action<B, W> {
    /// The action at `path`, which has only fixed segments, for `who`.
    #[must_use]
    pub const fn new(path: &'static str, who: W) -> Self {
        Self { path, who, body: PhantomData }
    }

    /// The path of the action.
    #[must_use]
    pub const fn path(&self) -> &'static str {
        self.path
    }
}

/// A path that is no page and no action. Its handler gets the HTTP request, and gives the HTTP answer.
pub struct Endpoint<P, W> {
    pub(crate) methods: &'static [Method],
    pub(crate) path: Path<P>,
    pub(crate) who: W,
    most: usize,
}

impl<P, W> Endpoint<P, W> {
    /// The endpoint at `path` for `who`. `most` is the most bytes of the body that its handler reads.
    #[must_use]
    pub const fn new(methods: &'static [Method], path: &'static str, who: W, most: usize) -> Self {
        Self { methods, path: Path::new(path), who, most }
    }

    /// The most bytes of a body. With 0, the handler gets no body.
    #[must_use]
    pub const fn most(&self) -> usize {
        self.most
    }
}

impl<P: Serialize, W> Endpoint<P, W> {
    /// The link of the endpoint.
    ///
    /// # Panics
    ///
    /// When `params` has no value for a parameter of the path.
    pub fn href(&self, params: &P) -> String {
        self.path.href(params)
    }
}

impl<P: DeserializeOwned, W> Endpoint<P, W> {
    /// The parameters of the path `pathname`, or `None` when it is not one of the endpoint.
    pub fn read(&self, pathname: &str) -> Option<P> {
        self.path.find(pathname).map(|(_, params)| params)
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
    /// A parameter, with the text before and after it.
    Param(&'static str, &'static str, &'static str),
    Rest(&'static str),
}

/// The segments of the pattern of a path. `/` has none.
fn parts(pattern: &'static str) -> impl Iterator<Item = Part> {
    pattern.split('/').filter(|segment| !segment.is_empty()).map(|segment| {
        let named = segment.split_once('{').and_then(|(before, rest)| {
            let (name, after) = rest.split_once('}')?;
            Some((before, name, after))
        });
        match named {
            None => Part::Text(segment),
            Some((before, name, after)) => {
                name.strip_prefix("...").map_or(Part::Param(before, name, after), Part::Rest)
            }
        }
    })
}

/// Whether a path of `pattern` ends with `/`.
fn is_folder(pattern: &str) -> bool {
    pattern.len() > 1 && pattern.ends_with('/')
}

/// The names of the parameters of `pattern`.
fn names(pattern: &'static str) -> Vec<&'static str> {
    let names = parts(pattern).filter_map(|part| match part {
        Part::Text(_) => None,
        Part::Param(_, name, _) | Part::Rest(name) => Some(name),
    });
    names.collect()
}

/// The path of `pattern` with the parameters that `value` gives.
fn write<'a>(pattern: &'static str, value: impl Fn(&str) -> Option<&'a str>) -> String {
    let text = |name| {
        value(name).unwrap_or_else(|| panic!("the link of {pattern} has no parameter {name}"))
    };
    let path = parts(pattern).map(|part| match part {
        Part::Text(text) => text.to_owned(),
        Part::Param(before, name, after) => format!("{before}{}{after}", encode(text(name))),
        Part::Rest(name) => text(name).split('/').map(encode).collect::<Vec<_>>().join("/"),
    });
    let path = path.collect::<Vec<_>>().join("/");
    format!("/{path}{}", if is_folder(pattern) { "/" } else { "" })
}

/// The path of `pattern` with the parameters `params`.
pub(crate) fn path_of(pattern: &'static str, params: &Params) -> String {
    write(pattern, |name| params.get(name))
}

/// The parameters of `pathname`, or `None` when it does not match `pattern`.
fn matches(pattern: &'static str, pathname: &str) -> Option<Params> {
    let mut values = Vec::new();
    // What is left of the path: `None` after its last segment, and an empty text after a `/` at its end.
    let mut left = pathname.strip_prefix('/').filter(|path| !path.is_empty());
    for part in parts(pattern) {
        let path = left?;
        if let Part::Rest(name) = part {
            values.push((name, decode(path)?));
            return Some(Params(values));
        }
        let segment;
        (segment, left) =
            path.split_once('/').map_or((path, None), |(segment, rest)| (segment, Some(rest)));
        match part {
            Part::Text(text) if text == segment => {}
            Part::Param(before, name, after) => {
                let segment = decode(segment)?;
                let value = segment.strip_prefix(before)?.strip_suffix(after)?;
                values.push((name, Some(value.to_owned()).filter(|value| !value.is_empty())?));
            }
            _ => return None,
        }
    }
    (left == is_folder(pattern).then_some("")).then_some(Params(values))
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
