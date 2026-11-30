//! The spoken blocks of a Markdown script: prose, headings, list items, link labels and
//! table rows. The script is the spoken text: math in it is already words.

use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};
use serde::Serialize;

/// One spoken block: a cue of the narration.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Block {
    /// What is spoken.
    pub text: String,
    /// Whether the block is a heading.
    pub heading: bool,
    /// 1 for the title, 2 for a section, 0 for no heading.
    pub heading_level: u8,
    /// `title`, `heading`, `paragraph`, `list_item`, `table_header` or `table_row`.
    pub kind: &'static str,
    /// The first line of the block in the script, from 1.
    pub source_line: usize,
    /// The last line of the block in the script.
    pub source_end_line: usize,
    /// A table row's cells.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cells: Option<Vec<String>>,
    /// The table's column names.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub columns: Option<Vec<String>>,
}

fn line_of(text: &str, offset: usize) -> usize {
    text.as_bytes()[..offset].iter().filter(|&&b| b == b'\n').count()
}

/// Ends a sentence that has no final mark with a period.
fn with_stop(mut text: String) -> String {
    if !text.ends_with(['.', '!', '?']) {
        text.push('.');
    }
    text
}

/// What is open around the inline text being collected.
#[derive(PartialEq)]
enum Container {
    Item,
    Head,
    Other,
}

/// The spoken blocks of `markdown`, in order.
pub fn blocks(markdown: &str) -> Result<Vec<Block>, String> {
    let mut blocks = Vec::new();
    let mut containers: Vec<Container> = Vec::new();
    // The inline text being collected and the byte span of its content.
    let mut text = String::new();
    let mut span: Option<(usize, usize)> = None;
    let mut image_depth = 0;
    let mut in_code = false;
    let mut heading: Option<u8> = None;
    let mut row: Option<(Vec<String>, bool, usize)> = None;
    let mut columns: Vec<String> = Vec::new();

    let finish = |text: &mut String,
                  span: &mut Option<(usize, usize)>,
                  heading: Option<u8>,
                  in_item: bool,
                  blocks: &mut Vec<Block>| {
        let collected = text.split_whitespace().collect::<Vec<_>>().join(" ");
        text.clear();
        let Some((start, end)) = span.take() else { return };
        if collected.is_empty() {
            return;
        }
        let first = line_of(markdown, start);
        let last = line_of(markdown, end.max(start + 1) - 1) + 1;
        let level = heading.unwrap_or(0);
        blocks.push(Block {
            text: if heading.is_some() { with_stop(collected) } else { collected },
            heading: heading.is_some(),
            heading_level: level,
            kind: match level {
                1 => "title",
                2.. => "heading",
                _ if in_item => "list_item",
                _ => "paragraph",
            },
            source_line: first + 1,
            source_end_line: last,
            cells: None,
            columns: None,
        });
    };

    for (event, range) in Parser::new_ext(markdown, Options::ENABLE_TABLES).into_offset_iter() {
        let extend = |span: &mut Option<(usize, usize)>| {
            *span =
                Some(span.map_or((range.start, range.end), |(s, e)| {
                    (s.min(range.start), e.max(range.end))
                }));
        };
        match event {
            Event::Start(Tag::Image { .. }) => image_depth += 1,
            Event::End(TagEnd::Image) => {
                image_depth -= 1;
                extend(&mut span);
            }
            Event::Start(Tag::Heading { level, .. }) => heading = Some(level as u8),
            Event::Start(Tag::Item) => {
                let in_item = containers.contains(&Container::Item);
                finish(&mut text, &mut span, None, in_item, &mut blocks);
                containers.push(Container::Item);
            }
            Event::Start(Tag::TableHead) => {
                containers.push(Container::Head);
                row = Some((Vec::new(), true, line_of(markdown, range.start) + 1));
            }
            Event::Start(Tag::TableRow) => {
                row = Some((Vec::new(), false, line_of(markdown, range.start) + 1));
            }
            Event::Start(Tag::List(_) | Tag::BlockQuote(_) | Tag::Table(_)) => {
                let in_item = containers.contains(&Container::Item);
                finish(&mut text, &mut span, None, in_item, &mut blocks);
                containers.push(Container::Other);
            }
            Event::Start(Tag::CodeBlock(_)) => {
                let in_item = containers.contains(&Container::Item);
                finish(&mut text, &mut span, None, in_item, &mut blocks);
                in_code = true;
            }
            Event::End(TagEnd::CodeBlock) => in_code = false,
            Event::End(TagEnd::Paragraph) => {
                let in_item = containers.contains(&Container::Item);
                finish(&mut text, &mut span, None, in_item, &mut blocks);
            }
            Event::End(TagEnd::Heading(_)) => {
                let in_item = containers.contains(&Container::Item);
                finish(&mut text, &mut span, heading.take(), in_item, &mut blocks);
            }
            Event::End(TagEnd::Item) => {
                containers.pop();
                let in_item = true;
                finish(&mut text, &mut span, None, in_item, &mut blocks);
            }
            Event::End(TagEnd::List(_) | TagEnd::BlockQuote(_) | TagEnd::Table) => {
                containers.pop();
            }
            Event::End(TagEnd::TableCell) => {
                if let Some((cells, _, _)) = row.as_mut() {
                    cells.push(text.split_whitespace().collect::<Vec<_>>().join(" "));
                }
                text.clear();
                span = None;
            }
            Event::End(TagEnd::TableHead | TagEnd::TableRow) => {
                if matches!(event, Event::End(TagEnd::TableHead)) {
                    containers.pop();
                }
                if let Some((cells, header, line)) = row.take() {
                    if header {
                        columns = cells.clone();
                    }
                    let spoken = if header {
                        cells.join(". ")
                    } else {
                        let rest = cells.get(1..).unwrap_or_default().join("; ");
                        format!("{}: {rest}", cells.first().map_or("", String::as_str))
                    };
                    blocks.push(Block {
                        text: with_stop(spoken),
                        heading: false,
                        heading_level: 0,
                        kind: if header { "table_header" } else { "table_row" },
                        source_line: line,
                        source_end_line: line,
                        cells: Some(cells),
                        columns: Some(columns.clone()),
                    });
                }
            }
            Event::Text(content) => {
                if in_code {
                } else if image_depth == 0 {
                    text.push_str(&content);
                    extend(&mut span);
                } else {
                    extend(&mut span);
                }
            }
            Event::Code(content) => {
                if image_depth == 0 {
                    text.push_str(&content);
                }
                extend(&mut span);
            }
            Event::SoftBreak | Event::HardBreak => {
                text.push(' ');
                extend(&mut span);
            }
            Event::InlineHtml(_) => extend(&mut span),
            _ => {}
        }
    }
    let in_item = containers.contains(&Container::Item);
    finish(&mut text, &mut span, None, in_item, &mut blocks);
    if blocks.is_empty() {
        return Err("The Markdown file contains no speakable text".into());
    }
    Ok(blocks)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn texts(markdown: &str) -> Vec<String> {
        blocks(markdown).unwrap().into_iter().map(|b| b.text).collect()
    }

    #[test]
    fn keeps_prose_link_labels_and_list_items() {
        let markdown = "# Title\n\nAn **important** [claim](other.md)\ncontinued here.\n\n\
            - First point.\n- Second with `AI`.\n\n```python\nprivate_code()\n```\n";
        assert_eq!(
            texts(markdown),
            ["Title.", "An important claim continued here.", "First point.", "Second with AI."]
        );
        let found = blocks(markdown).unwrap();
        assert_eq!(found[0].heading_level, 1);
        assert_eq!(found[0].kind, "title");
        assert_eq!(found[1].source_line, 3);
        assert_eq!(found[1].source_end_line, 4);
        assert_eq!(found[2].kind, "list_item");
        assert_eq!(found[2].source_line, 6);
        let levels: Vec<u8> = blocks("# Title\n\n## Chapter\n\nWords.")
            .unwrap()
            .iter()
            .map(|b| b.heading_level)
            .collect();
        assert_eq!(levels, [1, 2, 0]);
    }

    #[test]
    fn empty_document_fails() {
        let error = blocks("<!-- empty -->").unwrap_err();
        assert!(error.contains("no speakable text"));
    }

    #[test]
    fn table_rows_keep_relationships_without_delimiters() {
        let found = blocks(
            "# Money\n\n| Arrangement | Holder rights |\n|---|---|\n\
             | Bitcoin | No conventional reserves. |\n| Deposit | A bank liability. |\n",
        )
        .unwrap();
        assert_eq!(found[1].kind, "table_header");
        assert_eq!(found[1].text, "Arrangement. Holder rights.");
        assert_eq!(found[2].text, "Bitcoin: No conventional reserves.");
        assert_eq!(found[2].columns.as_deref().unwrap(), ["Arrangement", "Holder rights"]);
        assert_eq!(found[2].source_line, 5);
        assert!(found.iter().all(|b| !b.text.contains('|')));
    }
}
