//! The pages of a long list, for the web app and the MCP server: `docs/adr/52-a-long-list-is-in-pages.md`.

use std::ops::Range;
use std::str::FromStr;

use crate::answer::Reply;
use aula_cloud_contract::{PageAfter, PageOf, Refusal};
use aula_inertia::{Request, failure, redirect};
use axum::http::StatusCode;
use url::{Position, form_urlencoded};

/// What says why `cursor` is not one of the list.
fn not_of_list(cursor: &str) -> String {
    format!(
        "the cursor \"{cursor}\" is not of this list: give no cursor for the first page, and then the nextCursor of each answer"
    )
}

/// The cursor of the page that has the item at `index`.
pub fn cursor_of(index: usize, size: usize) -> String {
    (index / size * size).to_string()
}

/// The page at `cursor` of a list of `total` items. No cursor is the first page. `read` gives the items of
/// a range of the list. `Err` says why the cursor is not one of this list.
pub fn page<T>(
    cursor: Option<&str>,
    size: usize,
    total: usize,
    read: impl FnOnce(Range<usize>) -> Vec<T>,
) -> Result<PageOf<T>, String> {
    let start = match cursor {
        None => 0,
        Some(cursor) => {
            // A cursor is the index of the first item of a page.
            let start = (0..total).step_by(size).find(|start| start.to_string() == cursor);
            start.ok_or_else(|| not_of_list(cursor))?
        }
    };
    let end = total.min(start + size);
    Ok(PageOf {
        items: read(start..end),
        total,
        start,
        size,
        previous_cursor: start.checked_sub(size).map(|previous| cursor_of(previous, size)),
        next_cursor: (end < total).then(|| cursor_of(end, size)),
    })
}

/// The name of the cursor in the query of a page of the web app.
const CURSOR: &str = "cursor";

/// The page of a list for the cursor in the URL of `request`. The first page has no cursor in its URL. So a cursor of the first
/// page and one that is not of the list go to the same URL with no cursor. `previous` gives the `previousCursor`.
pub fn at_url<T>(
    request: &Request,
    page: Result<T, String>,
    previous: impl FnOnce(&T) -> Option<&String>,
) -> Result<T, Reply> {
    if !request.url.query_pairs().any(|(name, _)| name == CURSOR) {
        return page.map_err(|_| failure(StatusCode::BAD_REQUEST, Refusal::WrongRequest));
    }
    page.ok().filter(|page| previous(page).is_some()).ok_or_else(|| {
        let others = request.url.query_pairs().filter(|(name, _)| name != CURSOR);
        let query = form_urlencoded::Serializer::new(String::new()).extend_pairs(others).finish();
        let mut url = request.url.clone();
        url.set_query(Some(&query).filter(|query| !query.is_empty()).map(|query| &**query));
        redirect(&url[Position::BeforePath..])
    })
}

/// The start of the cursor of the page after an item, and of the page before one.
const AFTER: &str = "after:";
const BEFORE: &str = "before:";

/// Where a page of a [`PageAfter`] is. `K` is the key of an item.
pub enum Asked<K> {
    First,
    /// The page has the items after this one.
    After(K),
    /// The page ends right before this one.
    Before(K),
}

/// What the cursor of a [`PageAfter`] says, or why it is not one of its list. No cursor is the first page.
pub fn asked<K: FromStr>(cursor: Option<&str>) -> Result<Asked<K>, String> {
    let Some(cursor) = cursor else { return Ok(Asked::First) };
    let key = |start: &str| cursor.strip_prefix(start)?.parse().ok();
    let asked = key(AFTER).map(Asked::After).or_else(|| key(BEFORE).map(Asked::Before));
    asked.ok_or_else(|| not_of_list(cursor))
}

/// The page of `size` items or less. `items` are those after the item `after`, or the first ones: one more than `size` when
/// there is a next page. `key` gives the key of an item. A page with no item has no cursor: the web app then shows the first
/// page.
pub fn page_after<T, K: ToString>(
    mut items: Vec<T>,
    size: usize,
    after: Option<&K>,
    key: impl Fn(&T) -> K,
) -> PageAfter<T> {
    let more = items.len() > size;
    items.truncate(size);
    let cursor = |start: &str, key: String| format!("{start}{key}");
    let first = items.first().map(|item| key(item).to_string());
    PageAfter {
        previous_cursor: first.filter(|_| after.is_some()).map(|key| cursor(BEFORE, key)),
        next_cursor: items.last().filter(|_| more).map(|item| cursor(AFTER, key(item).to_string())),
        items,
    }
}
