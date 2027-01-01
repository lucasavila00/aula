//! The one Markdown writer of aula: the text of a video (the Markdown of its article view) and the list of the
//! videos of a site (`llms.txt`). Every text that
//! goes in them has one escape rule ([`escape`]), and every document is blocks with one blank
//! line between them and a line break at its end.

/// `text` as one line of Markdown that a CommonMark reader shows as the same words. Two sorts of marks have a `\` before
/// them:
///
/// - Everywhere: `\`, `` ` ``, `*`, `_`, `[`, `]`, `#`, `>`, `|`, `~`, `<` (a tag, a comment or a link) and `&` (an
///   entity such as `&lt;`).
/// - At the start: `-`, `+`, and the `.` or `)` after a number (a list or a line across the page).
///
/// Each run of spaces and line breaks is one space, as a reader shows it. So no line of the text can start a block.
pub fn escape(text: &str) -> String {
    let text = text.split_ascii_whitespace().collect::<Vec<_>>().join(" ");
    let digits = text.chars().take_while(char::is_ascii_digit).count();
    let mut out = String::with_capacity(text.len());
    for (at, c) in text.char_indices() {
        let starts_a_block = at == digits
            && match c {
                '-' | '+' => at == 0,
                '.' | ')' => at > 0,
                _ => false,
            };
        if starts_a_block
            || matches!(c, '\\' | '`' | '*' | '_' | '[' | ']' | '#' | '>' | '|' | '~' | '<' | '&')
        {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

/// `text` as a YAML double-quoted string, in one line: a JSON string is one. So a `:`, a `#` or a line break of the text
/// stays in the string.
fn yaml_quoted(text: &str) -> String {
    serde_json::Value::from(text).to_string()
}

/// A Markdown document: its blocks, in order.
#[derive(Default)]
struct Document {
    blocks: Vec<String>,
}

impl Document {
    fn push(&mut self, block: String) {
        self.blocks.push(block);
    }

    /// The blocks with one blank line between them, and a line break at the end.
    fn finish(self) -> String {
        format!("{}\n", self.blocks.join("\n\n"))
    }
}

/// The Markdown of a video with the chapters `chapters`, the intro first, each its
/// heading and its paragraphs: when the video has a notice, a YAML front matter block with its `title` and `notice`
/// before its `#` title (no notice, no front matter), then the paragraphs of the intro, then per chapter its `##` heading with its
/// number and a paragraph for each paragraph of the chapter (its written words). No pictures, no
/// notes for the author.
pub fn video(chapters: &[(String, Vec<String>)], notice: Option<&str>) -> String {
    let mut doc = Document::default();
    if let (Some(notice), Some((title, _))) = (notice, chapters.first()) {
        doc.push(format!(
            "---\ntitle: {}\nnotice: {}\n---",
            yaml_quoted(title),
            yaml_quoted(notice)
        ));
    }
    for (number, (heading, paragraphs)) in chapters.iter().enumerate() {
        doc.push(match number {
            0 => format!("# {}", escape(heading)),
            _ => format!("## {number}. {}", escape(heading)),
        });
        for paragraph in paragraphs {
            doc.push(escape(paragraph));
        }
    }
    doc.finish()
}

/// A video of `llms.txt`.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct LlmsVideo {
    /// The URL of the article page of the video, from the site root.
    pub href: String,
    /// The title of the video.
    pub title: String,
    /// The notice of the video (`theme.picture.notice`), when it has one.
    pub notice: Option<String>,
}

/// A list of `llms.txt`: a playlist, with its videos in list order.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct LlmsSection {
    /// The `##` heading of the section: the title of the playlist.
    pub heading: String,
    /// The videos of the section, in list order.
    pub videos: Vec<LlmsVideo>,
}

/// `llms.txt` of a site with the title `title`: the title as `#`, then each section, its heading
/// as `##` and one row per video linking its article page. A notice is marked as a notice, never as
/// the description of its link: when every video has the same notice, it is written once as a
/// `> Notice: …` blockquote under the title; when the notices differ, each video that has a
/// notice has `: Notice: …` after its link.
pub fn llms_txt(title: &str, sections: &[LlmsSection]) -> String {
    let mut notices = sections.iter().flat_map(|s| &s.videos).map(|v| v.notice.as_deref());
    let first = notices.next().flatten();
    let shared = first.filter(|first| notices.all(|n| n == Some(*first)));
    let mut doc = Document::default();
    doc.push(format!("# {}", escape(title)));
    if let Some(shared) = shared {
        doc.push(format!("> Notice: {}", escape(shared)));
    }
    for section in sections {
        doc.push(format!("## {}", escape(&section.heading)));
        let rows = section.videos.iter().map(|video| {
            let link = format!("- [{}]({})", escape(&video.title), video.href);
            match (&video.notice, shared) {
                (Some(notice), None) => format!("{link}: Notice: {}", escape(notice)),
                _ => link,
            }
        });
        doc.push(rows.collect::<Vec<_>>().join("\n"));
    }
    doc.finish()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A chapter of a video with the heading `heading` and the paragraphs `paragraphs`.
    fn written(heading: &str, paragraphs: &[&str]) -> (String, Vec<String>) {
        (heading.into(), paragraphs.iter().map(|text| (*text).into()).collect())
    }

    fn video_of(id: &str, title: &str, notice: Option<&str>) -> LlmsVideo {
        LlmsVideo {
            href: format!("{id}/article/"),
            title: title.into(),
            notice: notice.map(str::to_string),
        }
    }

    /// The sections of a site of one playlist with the videos `videos`.
    fn course(videos: Vec<LlmsVideo>) -> Vec<LlmsSection> {
        vec![LlmsSection { heading: "Basics".into(), videos }]
    }

    #[test]
    fn a_video_has_its_title_a_numbered_heading_per_chapter_and_its_paragraphs() {
        let chapters = [
            written("Start Here", &["A dot has no size."]),
            written("A dot appears", &["A dot appears.", "Then it moves."]),
            written("Empty", &[]),
        ];
        assert_eq!(
            video(&chapters, None),
            "# Start Here\n\nA dot has no size.\n\n## 1. A dot appears\n\nA dot appears.\n\nThen it moves.\n\n## 2. Empty\n"
        );
    }

    #[test]
    fn the_notice_of_a_video_is_in_its_front_matter() {
        let title = written("A video with a notice", &[]);
        let chapters = [title, written("A dot appears", &["A dot appears."])];
        assert_eq!(
            video(&chapters, Some("Confidential — do not share")),
            "---\ntitle: \"A video with a notice\"\nnotice: \"Confidential — do not share\"\n---\n\n# A video with a notice\n\n## 1. A dot appears\n\nA dot appears.\n"
        );
        // Each value is a double-quoted YAML string with `\` and `"` escaped.
        let title = "A \"quoted\": title #1 \\ draft";
        let notice = "Internal: do \"not\" share #1 \\copy";
        let chapters = [written(title, &[]), written("A dot appears", &["A dot appears."])];
        assert!(video(&chapters, Some(notice)).starts_with(
            "---\ntitle: \"A \\\"quoted\\\": title #1 \\\\ draft\"\nnotice: \"Internal: do \\\"not\\\" share #1 \\\\copy\"\n---\n\n"
        ));
        // No notice: no front matter, the file starts with the `#` title.
        assert_eq!(
            video(&chapters, None),
            "# A \"quoted\": title \\#1 \\\\ draft\n\n## 1. A dot appears\n\nA dot appears.\n"
        );
    }

    #[test]
    fn a_notice_that_every_video_shares_is_a_blockquote_under_the_title() {
        let videos = vec![
            video_of("start-here", "Start Here", Some("Confidential — do not share")),
            video_of("next", "Next", Some("Confidential — do not share")),
        ];
        assert_eq!(
            llms_txt("My Course", &course(videos)),
            "# My Course\n\n> Notice: Confidential — do not share\n\n## Basics\n\n- [Start Here](start-here/article/)\n- [Next](next/article/)\n"
        );
    }

    #[test]
    fn notices_that_differ_are_marked_after_their_link() {
        let videos = vec![
            video_of("start-here", "Start Here", Some("Confidential — do not share")),
            video_of("next", "Next", None),
            video_of("third", "Third", Some("Draft *1*")),
        ];
        assert_eq!(
            llms_txt("My Course", &course(videos)),
            "# My Course\n\n## Basics\n\n- [Start Here](start-here/article/): Notice: Confidential — do not share\n- [Next](next/article/)\n- [Third](third/article/): Notice: Draft \\*1\\*\n"
        );
    }

    #[test]
    fn each_text_has_its_marks_escaped() {
        for (text, escaped) in [
            ("Vec<T> <b>x</b> <!-- y -->", r"Vec\<T\> \<b\>x\</b\> \<!-- y --\>"),
            ("&lt; is <, R&D", r"\&lt; is \<, R\&D"),
            ("2 * 3 = 6", r"2 \* 3 = 6"),
            ("#tag _x_ ![a](b) `c` \\d |p| ~s~", r"\#tag \_x\_ !\[a\](b) \`c\` \\d \|p\| \~s\~"),
            // The start of a list, and a line across the page.
            ("- one", r"\- one"),
            ("+ one", r"\+ one"),
            ("---", r"\---"),
            ("-", r"\-"),
            ("1. one", r"1\. one"),
            ("12) one", r"12\) one"),
            ("1.", r"1\."),
            // Only at the start.
            ("a - b + c 1. d", "a - b + c 1. d"),
            // One line: a second line can be the mark of a heading or of a list, and four spaces are code.
            ("    a\n===\n- b\n\nc  ", "a === - b c"),
        ] {
            assert_eq!(
                video(&[written(text, &[]), written(text, &[text])], None),
                format!("# {escaped}\n\n## 1. {escaped}\n\n{escaped}\n")
            );
            let site = [LlmsSection {
                heading: text.into(),
                videos: vec![video_of("a", text, Some(text)), video_of("b", text, None)],
            }];
            assert_eq!(
                llms_txt(text, &site),
                format!(
                    "# {escaped}\n\n## {escaped}\n\n- [{escaped}](a/article/): Notice: {escaped}\n- [{escaped}](b/article/)\n"
                )
            );
        }
    }

    #[test]
    fn a_line_break_of_a_notice_does_not_end_the_front_matter() {
        assert_eq!(
            video(&[written("T", &[])], Some("a\n---\nb")),
            "---\ntitle: \"T\"\nnotice: \"a\\n---\\nb\"\n---\n\n# T\n"
        );
    }
}
