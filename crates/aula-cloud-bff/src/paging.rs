//! The pages of a long list, for the web app and the MCP server: `docs/adr/52-a-long-list-is-in-pages.md`.

use std::ops::Range;

use aula_cloud_contract::Page;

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
) -> Result<Page<T>, String> {
    let start = match cursor {
        None => 0,
        Some(cursor) => {
            // A cursor is the index of the first item of a page.
            let start = (0..total).step_by(size).find(|start| start.to_string() == cursor);
            start.ok_or_else(|| {
                format!(
                    "the cursor \"{cursor}\" is not of this list: give no cursor for the first page, and then the nextCursor of each answer"
                )
            })?
        }
    };
    let end = total.min(start + size);
    Ok(Page {
        items: read(start..end),
        total,
        start,
        size,
        previous_cursor: start.checked_sub(size).map(|previous| cursor_of(previous, size)),
        next_cursor: (end < total).then(|| cursor_of(end, size)),
    })
}
