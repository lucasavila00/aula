//! The declaration of a page, of an action and of an endpoint, the match of a path, and the links.

use std::marker::PhantomData;

use axum::http::Method;
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, percent_decode_str, utf8_percent_encode};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;
use url::form_urlencoded;

use crate::page::fields;
use crate::texts::{fields_of, read_texts};

/// The methods of a page.
pub(crate) const READ: &[Method] = &[Method::GET, Method::HEAD];

/// The parameters of a path as texts, by name.
#[derive(Clone)]
pub struct Params(Vec<(&'static str, String)>);

impl Params {
    /// The parameter `name`.
    #[must_use]
    pub fn get(&self, name: &str) -> Option<&str> {
        self.0.iter().find(|(own, _)| *own == name).map(|(_, text)| &**text)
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
        let read = read_texts(params.0.iter().map(|(name, text)| (*name, text))).ok()?;
        Some((params, read))
    }

    /// # Panics
    ///
    /// When the fields of `P` are not the parameters of the path.
    pub(crate) fn check(&self) {
        let (mut fields, mut params) = (fields_of::<P>().to_vec(), names(self.pattern));
        fields.sort_unstable();
        params.sort_unstable();
        assert_eq!(fields, params, "the parameters of {} are the fields of its type", self.pattern);
        let rests = parts(self.pattern).filter(|part| matches!(part, Part::Rest(_))).count();
        assert!(rests < 2, "{} has two rest parameters", self.pattern);
    }
}

/// A page: its path, the types of its path parameters, of its query and of its props, and who can ask.
pub struct Page<P, S, T, W> {
    pub(crate) path: Path<P>,
    pub(crate) who: W,
    types: PhantomData<fn() -> (S, T)>,
}

impl<P, S, T, W> Page<P, S, T, W> {
    /// The page at `path`, for example `/kitchens/{kitchen}/recipes/{...recipe}`, for `who`.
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

/// An action: its path, the types of its path parameters and of its body, and who can ask.
pub struct PageAction<P, B, W> {
    pub(crate) path: Path<P>,
    pub(crate) who: W,
    body: PhantomData<fn() -> B>,
}

impl<P, B, W> PageAction<P, B, W> {
    /// The action at `path` for `who`.
    #[must_use]
    pub const fn new(path: &'static str, who: W) -> Self {
        Self { path: Path::new(path), who, body: PhantomData }
    }
}

impl<P: Serialize, B, W> PageAction<P, B, W> {
    /// The link of the action.
    ///
    /// # Panics
    ///
    /// When `params` has no value for a parameter of the path.
    pub fn href(&self, params: &P) -> String {
        self.path.href(params)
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
    let texts = fields.into_iter().filter_map(|(name, value)| match value {
        Value::String(text) => Some((name, text)),
        Value::Number(number) => Some((name, number.to_string())),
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
        let name = segment.strip_prefix('{').and_then(|name| name.strip_suffix('}'));
        name.map_or(Part::Text(segment), |name| {
            name.strip_prefix("...").map_or(Part::Param(name), Part::Rest)
        })
    })
}

/// The names of the parameters of `pattern`.
fn names(pattern: &'static str) -> Vec<&'static str> {
    let names = parts(pattern).filter_map(|part| match part {
        Part::Text(_) => None,
        Part::Param(name) | Part::Rest(name) => Some(name),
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
        Part::Param(name) => encode(text(name)),
        Part::Rest(name) => text(name).split('/').map(encode).collect::<Vec<_>>().join("/"),
    });
    format!("/{}", path.collect::<Vec<_>>().join("/"))
}

/// The path of `pattern` with the parameters `params`.
pub(crate) fn path_of(pattern: &'static str, params: &Params) -> String {
    write(pattern, |name| params.get(name))
}

/// The parameters of `pathname`, or `None` when it does not match `pattern`.
fn matches(pattern: &'static str, pathname: &str) -> Option<Params> {
    let mut values = Vec::new();
    // The last segment is empty after a `/` at the end of the path.
    let path = pathname.strip_prefix('/').filter(|path| !path.is_empty());
    let segments: Vec<_> = path.into_iter().flat_map(|path| path.split('/')).collect();
    let parts: Vec<_> = parts(pattern).collect();
    let mut left = &*segments;
    for part in &parts {
        let count = match part {
            // The segments that no other part takes.
            Part::Rest(_) => (segments.len() + 1).checked_sub(parts.len())?,
            Part::Text(_) | Part::Param(_) => 1,
        };
        let own;
        (own, left) = left.split_at_checked(count)?;
        match part {
            Part::Text(text) if own == [*text] => {}
            Part::Param(name) | Part::Rest(name) => values.push((*name, decode(&own.join("/"))?)),
            Part::Text(_) => return None,
        }
    }
    left.is_empty().then_some(Params(values))
}

/// The text of a segment: `None` for one that is not UTF-8, and for an empty one.
fn decode(text: &str) -> Option<String> {
    let text = percent_decode_str(text).decode_utf8().ok()?;
    (!text.is_empty()).then(|| text.into_owned())
}

/// The text of a segment in a link, as `encodeSegment` of the package `aula-inertia` writes it.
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
