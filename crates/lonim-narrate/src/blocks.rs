//! The spoken blocks of a Markdown script: prose, headings, list items, link labels,
//! table rows and equations, with math read from reviewed readings.

use std::collections::HashMap;

use pulldown_cmark::{CodeBlockKind, Event, Options, Parser, Tag, TagEnd};
use serde::Serialize;

/// Inline math replaced by its reading.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct InlineMath {
    /// The original notation.
    pub latex: String,
    /// What is spoken.
    pub speech: String,
    /// The 1-based line of the script.
    pub source_line: usize,
}

/// One spoken block: a cue of the narration.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Block {
    /// What is spoken.
    pub text: String,
    /// Whether the block is a heading.
    pub heading: bool,
    /// 1 for the title, 2 for a section, 0 for no heading.
    pub heading_level: u8,
    /// `title`, `heading`, `paragraph`, `list_item`, `equation`, `table_header` or `table_row`.
    pub kind: &'static str,
    /// The first line of the block in the script, from 1.
    pub source_line: usize,
    /// The last line of the block in the script.
    pub source_end_line: usize,
    /// An equation's original notation.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latex: Option<String>,
    /// The inline math the text reads.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inline_math: Option<Vec<InlineMath>>,
    /// A table row's cells.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cells: Option<Vec<String>>,
    /// The table's column names.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub columns: Option<Vec<String>>,
}

/// Spoken readings of math: normalized LaTeX to English.
pub type Readings = HashMap<String, String>;

fn normalize(latex: &str) -> String {
    latex.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// The readings of a `readings.json` text (`inline` and `equations`).
pub fn readings(text: &str) -> Result<Readings, String> {
    let mut readings = Readings::new();
    let data: serde_json::Value = serde_json::from_str(text).map_err(|e| e.to_string())?;
    if let Some(inline) = data.get("inline").and_then(|v| v.as_object()) {
        for (latex, speech) in inline {
            let speech = speech.as_str().ok_or("inline readings must be strings")?;
            readings.insert(latex.clone(), speech.to_string());
        }
    }
    for entry in data.get("equations").and_then(|v| v.as_array()).into_iter().flatten() {
        let (Some(latex), Some(speech)) = (entry["latex"].as_str(), entry["speech"].as_str())
        else {
            return Err("each equation reading needs latex and speech".into());
        };
        readings.insert(latex.to_string(), speech.to_string());
    }
    Ok(readings)
}

fn line_of(text: &str, offset: usize) -> usize {
    text.as_bytes()[..offset].iter().filter(|&&b| b == b'\n').count()
}

/// Replaces each `` $`latex`$ `` with its reading.
fn replace_inline_math(
    markdown: &str,
    readings: &Readings,
) -> Result<(String, Vec<InlineMath>), String> {
    let mut output = String::with_capacity(markdown.len());
    let mut found = Vec::new();
    let mut rest = 0;
    let mut search = 0;
    while let Some(at) = markdown[search..].find("$`").map(|i| i + search) {
        let body = at + 2;
        let end = markdown[body..].find('`').map(|i| i + body);
        match end {
            Some(end) if end > body && markdown[end + 1..].starts_with('$') => {
                let latex = &markdown[body..end];
                let speech = read_math(latex, readings)?;
                output.push_str(&markdown[rest..at]);
                output.push_str(&speech);
                found.push(InlineMath {
                    latex: latex.to_string(),
                    speech,
                    source_line: line_of(markdown, at) + 1,
                });
                rest = end + 2;
                search = rest;
            }
            _ => search = at + 1,
        }
    }
    output.push_str(&markdown[rest..]);
    Ok((output, found))
}

fn read_math(latex: &str, readings: &Readings) -> Result<String, String> {
    let key = normalize(latex);
    readings
        .iter()
        .find(|(k, _)| normalize(k) == key)
        .map(|(_, v)| v.clone())
        .ok_or_else(|| format!("Add an explicit spoken reading for math: {key}"))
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
pub fn blocks(markdown: &str, readings: &Readings) -> Result<Vec<Block>, String> {
    let (markdown, inline_math) = replace_inline_math(markdown, readings)?;
    let markdown = markdown.as_str();
    let mut blocks = Vec::new();
    let mut containers: Vec<Container> = Vec::new();
    // The inline text being collected and the byte span of its content.
    let mut text = String::new();
    let mut span: Option<(usize, usize)> = None;
    let mut image_depth = 0;
    let mut in_code = false;
    let mut heading: Option<u8> = None;
    let mut fence: Option<(String, usize, usize)> = None;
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
        let math: Vec<InlineMath> = inline_math
            .iter()
            .filter(|m| first < m.source_line && m.source_line <= last)
            .cloned()
            .collect();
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
            latex: None,
            inline_math: (!math.is_empty()).then_some(math),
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
            Event::Start(Tag::CodeBlock(CodeBlockKind::Fenced(info))) => {
                let in_item = containers.contains(&Container::Item);
                finish(&mut text, &mut span, None, in_item, &mut blocks);
                let first = line_of(markdown, range.start) + 1;
                let last = line_of(markdown, range.end.max(range.start + 1) - 1) + 1;
                fence = (info.trim() == "math").then(|| (String::new(), first, last));
                in_code = true;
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
            Event::End(TagEnd::CodeBlock) => {
                in_code = false;
                if let Some((latex, first, last)) = fence.take() {
                    blocks.push(Block {
                        text: read_math(&latex, readings)?,
                        heading: false,
                        heading_level: 0,
                        kind: "equation",
                        source_line: first,
                        source_end_line: last,
                        latex: Some(latex.trim().to_string()),
                        inline_math: None,
                        cells: None,
                        columns: None,
                    });
                }
            }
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
                        latex: None,
                        inline_math: None,
                        cells: Some(cells),
                        columns: Some(columns.clone()),
                    });
                }
            }
            Event::Text(content) => {
                if let Some((latex, _, _)) = fence.as_mut() {
                    latex.push_str(&content);
                } else if in_code {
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
        blocks(markdown, &Readings::new()).unwrap().into_iter().map(|b| b.text).collect()
    }

    #[test]
    fn keeps_prose_link_labels_and_list_items() {
        let markdown = "# Title\n\nAn **important** [claim](other.md)\ncontinued here.\n\n\
            - First point.\n- Second with `AI`.\n\n```python\nprivate_code()\n```\n";
        assert_eq!(
            texts(markdown),
            ["Title.", "An important claim continued here.", "First point.", "Second with AI."]
        );
        let found = blocks(markdown, &Readings::new()).unwrap();
        assert_eq!(found[0].heading_level, 1);
        assert_eq!(found[0].kind, "title");
        assert_eq!(found[1].source_line, 3);
        assert_eq!(found[1].source_end_line, 4);
        assert_eq!(found[2].kind, "list_item");
        assert_eq!(found[2].source_line, 6);
        let levels: Vec<u8> = blocks("# Title\n\n## Chapter\n\nWords.", &Readings::new())
            .unwrap()
            .iter()
            .map(|b| b.heading_level)
            .collect();
        assert_eq!(levels, [1, 2, 0]);
    }

    #[test]
    fn empty_document_fails() {
        let error = blocks("<!-- empty -->", &Readings::new()).unwrap_err();
        assert!(error.contains("no speakable text"));
    }

    #[test]
    fn table_rows_keep_relationships_without_delimiters() {
        let found = blocks(
            "# Money\n\n| Arrangement | Holder rights |\n|---|---|\n\
             | Bitcoin | No conventional reserves. |\n| Deposit | A bank liability. |\n",
            &Readings::new(),
        )
        .unwrap();
        assert_eq!(found[1].kind, "table_header");
        assert_eq!(found[1].text, "Arrangement. Holder rights.");
        assert_eq!(found[2].text, "Bitcoin: No conventional reserves.");
        assert_eq!(found[2].columns.as_deref().unwrap(), ["Arrangement", "Holder rights"]);
        assert_eq!(found[2].source_line, 5);
        assert!(found.iter().all(|b| !b.text.contains('|')));
    }

    #[test]
    fn math_is_read_explicitly_and_keeps_its_notation() {
        let markdown = "# Formula\n\nLet $`P_t`$ mean price.\n\n```math\nR=P_1/P_0-1\n```\n";
        let error = blocks(markdown, &Readings::new()).unwrap_err();
        assert!(error.contains("explicit spoken reading"));
        let readings = Readings::from([
            ("P_t".to_string(), "P at time t".to_string()),
            (
                "R=P_1/P_0-1".to_string(),
                "Return equals final price divided by initial price, minus one.".to_string(),
            ),
        ]);
        let found = blocks(markdown, &readings).unwrap();
        assert_eq!(found[1].text, "Let P at time t mean price.");
        assert_eq!(found[1].inline_math.as_ref().unwrap()[0].latex, "P_t");
        assert_eq!(found[2].kind, "equation");
        assert_eq!(found[2].latex.as_deref(), Some("R=P_1/P_0-1"));
        assert_eq!(found[2].source_line, 5);
        assert_eq!(found[2].source_end_line, 7);
        assert!(found[2].text.contains("Return equals final price"));
    }
}
