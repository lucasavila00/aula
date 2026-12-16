//! The one Markdown writer of aula: the text of a video (`<video>/index.md`), the list of the
//! videos of a site (`llms.txt`) and the script of a video for people to read. Every text that
//! goes in them has one escape rule ([`escape`]), and every document is blocks with one blank
//! line between them and a line break at its end.

use crate::text::{ChapterText, Place};

/// `text` with its Markdown marks escaped: the characters that would change how a Markdown reader
/// shows the words (`\`, `` ` ``, `*`, `_`, `[`, `]`, `#`, `>`, `|`, `~`), and a list or
/// ordered-list start of the text (`- `, `+ `, `1. `, `1) `).
pub fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        if matches!(c, '\\' | '`' | '*' | '_' | '[' | ']' | '#' | '>' | '|' | '~') {
            out.push('\\');
        }
        out.push(c);
    }
    let digits = out.chars().take_while(char::is_ascii_digit).count();
    let mut rest = out[digits..].chars();
    let starts_a_list = match (digits, rest.next(), rest.next()) {
        (0, Some('-' | '+'), Some(space)) => space.is_whitespace(),
        (1.., Some('.' | ')'), Some(space)) => space.is_whitespace(),
        _ => false,
    };
    if starts_a_list {
        out.insert(digits, '\\');
    }
    out
}

/// `text` as a YAML double-quoted string: `\` and `"` escaped, so a value with a `:` or a `#`
/// stays one string for a YAML reader.
fn yaml_quoted(text: &str) -> String {
    format!("\"{}\"", text.replace('\\', "\\\\").replace('"', "\\\""))
}

/// `text` as one segment of a URL, as `encodeURIComponent` writes it: each byte of its UTF-8 as
/// `%XX`, but the letters, the digits and `-_.!~*'()`.
fn url_segment(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for b in text.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) {
            out.push(char::from(b));
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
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

/// The Markdown of a video with the title `title` and the chapter texts `chapters` (chapter 1
/// first): when the video has a notice, a YAML front matter block with its `title` and `notice`
/// before its `#` title (no notice, no front matter), then per chapter its `##` heading with its
/// number and a paragraph for each paragraph of the chapter (its written words). No pictures, no
/// notes for the author.
pub fn video(title: &str, chapters: &[ChapterText], notice: Option<&str>) -> String {
    let mut doc = Document::default();
    if let Some(notice) = notice {
        doc.push(format!(
            "---\ntitle: {}\nnotice: {}\n---",
            yaml_quoted(title),
            yaml_quoted(notice)
        ));
    }
    doc.push(format!("# {}", escape(title)));
    for (at, chapter) in chapters.iter().enumerate() {
        doc.push(format!("## {}. {}", at + 1, escape(&chapter.heading)));
        for paragraph in &chapter.paragraphs {
            doc.push(escape(&paragraph.text()));
        }
    }
    doc.finish()
}

/// A video of `llms.txt`.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct LlmsVideo {
    /// The id of the video: the folder of its `index.md`.
    pub id: String,
    /// The title of the video.
    pub title: String,
    /// The notice of the video (`theme.picture.notice`), when it has one.
    pub notice: Option<String>,
}

/// A list of `llms.txt`: its `##` heading (the title of a series of a library; none in a site of
/// one series) and its videos, in list order.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct LlmsSection {
    /// The `##` heading of the section, when it has one.
    pub heading: Option<String>,
    /// The videos of the section, in list order.
    pub videos: Vec<LlmsVideo>,
}

/// `llms.txt` of a site with the title `title`: the title as `#`, then each section, its heading
/// as `##` and one row per video linking its `index.md`. A notice is marked as a notice, never as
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
        if let Some(heading) = &section.heading {
            doc.push(format!("## {}", escape(heading)));
        }
        let rows = section.videos.iter().map(|video| {
            let link = format!("- [{}]({}/index.md)", escape(&video.title), url_segment(&video.id));
            match (&video.notice, shared) {
                (Some(notice), None) => format!("{link}: Notice: {}", escape(notice)),
                _ => link,
            }
        });
        doc.push(rows.collect::<Vec<_>>().join("\n"));
    }
    doc.finish()
}

/// The script of a video for people to read: `# title`, then per chapter its `##` heading and
/// each paragraph, each after a comment with its chapter line, and each embed of a paragraph as
/// a `> embed:` line after it. No tool parses it.
pub fn script(title: &str, chapters: &[ChapterText]) -> String {
    let at = |place: &Option<Place>| match place {
        Some(p) => format!("<!-- {p} -->\n"),
        None => String::new(),
    };
    let mut doc = Document::default();
    doc.push(format!("# {}", escape(title)));
    for chapter in chapters {
        doc.push(format!("{}## {}", at(&chapter.place), escape(&chapter.heading)));
        for p in &chapter.paragraphs {
            doc.push(format!("{}{}", at(&p.place), escape(&p.text())));
            for e in &p.embeds {
                doc.push(format!(
                    "> embed: {} ({}, {})",
                    escape(&e.note),
                    escape(&e.path),
                    e.length()
                ));
            }
        }
    }
    doc.finish()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::text::{ParagraphText, Say};

    fn at() -> Place {
        Place::new("chapter.js", 3, 5)
    }

    /// A paragraph with the `say` rows `says`.
    fn paragraph(says: &[&str]) -> ParagraphText {
        ParagraphText {
            says: says.iter().map(|s| Say::plain(at(), s)).collect(),
            ..ParagraphText::default()
        }
    }

    /// A chapter with the heading `heading` and the paragraphs `paragraphs`.
    fn chapter(heading: &str, paragraphs: Vec<ParagraphText>) -> ChapterText {
        ChapterText { heading: heading.into(), paragraphs, ..ChapterText::default() }
    }

    fn video_of(id: &str, title: &str, notice: Option<&str>) -> LlmsVideo {
        LlmsVideo { id: id.into(), title: title.into(), notice: notice.map(str::to_string) }
    }

    /// The sections of a site of one series with the videos `videos`.
    fn course(videos: Vec<LlmsVideo>) -> Vec<LlmsSection> {
        vec![LlmsSection { heading: None, videos }]
    }

    #[test]
    fn a_video_has_its_title_a_numbered_heading_per_chapter_and_its_paragraphs() {
        let chapters = [
            chapter(
                "A dot appears",
                vec![paragraph(&["A dot", "appears."]), paragraph(&["Then it moves."])],
            ),
            chapter("Empty", vec![]),
        ];
        assert_eq!(
            video("Start Here", &chapters, None),
            "# Start Here\n\n## 1. A dot appears\n\nA dot appears.\n\nThen it moves.\n\n## 2. Empty\n"
        );
    }

    #[test]
    fn the_notice_of_a_video_is_in_its_front_matter() {
        let chapters = [chapter("A dot appears", vec![paragraph(&["A dot appears."])])];
        assert_eq!(
            video("A video with a notice", &chapters, Some("Confidential — do not share")),
            "---\ntitle: \"A video with a notice\"\nnotice: \"Confidential — do not share\"\n---\n\n# A video with a notice\n\n## 1. A dot appears\n\nA dot appears.\n"
        );
        // Each value is a double-quoted YAML string with `\` and `"` escaped.
        let title = "A \"quoted\": title #1 \\ draft";
        let notice = "Internal: do \"not\" share #1 \\copy";
        assert!(video(title, &chapters, Some(notice)).starts_with(
            "---\ntitle: \"A \\\"quoted\\\": title #1 \\\\ draft\"\nnotice: \"Internal: do \\\"not\\\" share #1 \\\\copy\"\n---\n\n"
        ));
        // No notice: no front matter, the file starts with the `#` title.
        assert_eq!(
            video(title, &chapters, None),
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
            "# My Course\n\n> Notice: Confidential — do not share\n\n- [Start Here](start-here/index.md)\n- [Next](next/index.md)\n"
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
            "# My Course\n\n- [Start Here](start-here/index.md): Notice: Confidential — do not share\n- [Next](next/index.md)\n- [Third](third/index.md): Notice: Draft \\*1\\*\n"
        );
    }

    #[test]
    fn the_markdown_marks_of_the_words_are_escaped() {
        assert_eq!(escape("2 * 3 = 6"), "2 \\* 3 = 6");
        assert_eq!(
            escape("#tag _x_ [a](b) `c` \\d >q |p| ~s~"),
            "\\#tag \\_x\\_ \\[a\\](b) \\`c\\` \\\\d \\>q \\|p\\| \\~s\\~"
        );
        // A list or ordered-list start of the text would not read as words.
        assert_eq!(escape("- one"), "\\- one");
        assert_eq!(escape("+ one"), "\\+ one");
        assert_eq!(escape("1. one"), "1\\. one");
        assert_eq!(escape("12) one"), "12\\) one");
        // Only at the start, and only before a space.
        assert_eq!(escape("a - b 1. c"), "a - b 1. c");
        assert_eq!(escape("-1 and 1.5"), "-1 and 1.5");
        assert_eq!(
            video("T *x*", &[chapter("H [y]", vec![paragraph(&["a_b."])])], None),
            "# T \\*x\\*\n\n## 1. H \\[y\\]\n\na\\_b.\n"
        );
    }

    #[test]
    fn each_mark_is_escaped_in_a_title_and_in_a_paragraph() {
        for mark in ["\\", "`", "*", "_", "[", "]", "#", ">", "|", "~"] {
            let text = format!("a {mark} b");
            let chapters = [chapter("H", vec![paragraph(&[&text])])];
            assert_eq!(
                video(&text, &chapters, None),
                format!("# a \\{mark} b\n\n## 1. H\n\na \\{mark} b\n"),
                "{mark}"
            );
        }
        for start in ["- a", "+ a", "1. a", "1) a"] {
            let chapters = [chapter("H", vec![paragraph(&[start])])];
            let escaped = escape(start);
            assert_ne!(escaped, start);
            assert_eq!(
                video(start, &chapters, None),
                format!("# {escaped}\n\n## 1. H\n\n{escaped}\n")
            );
        }
    }

    #[test]
    fn llms_txt_links_the_index_md_of_each_video_in_list_order() {
        let videos = vec![
            video_of("start-here", "Start Here", None),
            video_of("next steps", "Next *Steps*", None),
        ];
        assert_eq!(
            llms_txt("My Course", &course(videos)),
            "# My Course\n\n- [Start Here](start-here/index.md)\n- [Next \\*Steps\\*](next%20steps/index.md)\n"
        );
        assert_eq!(url_segment("é/a?b"), "%C3%A9%2Fa%3Fb");
    }

    #[test]
    fn llms_txt_of_a_library_has_the_videos_under_the_title_of_each_series() {
        let sections = [
            LlmsSection { heading: Some("Basics".into()), videos: vec![video_of("a", "A", None)] },
            LlmsSection {
                heading: Some("More *x*".into()),
                videos: vec![video_of("b", "B", None)],
            },
        ];
        assert_eq!(
            llms_txt("My Course", &sections),
            "# My Course\n\n## Basics\n\n- [A](a/index.md)\n\n## More \\*x\\*\n\n- [B](b/index.md)\n"
        );
    }

    #[test]
    fn the_script_has_the_chapter_lines() {
        let text = ChapterText {
            place: Some(at()),
            heading: "A line".into(),
            paragraphs: vec![
                paragraph(&["A line ends there."]),
                ParagraphText { place: Some(at()), ..paragraph(&["So."]) },
            ],
            ..ChapterText::default()
        };
        assert_eq!(
            script("T", &[text]),
            "# T\n\n<!-- chapter.js:3 -->\n## A line\n\nA line ends there.\n\n<!-- chapter.js:3 -->\nSo.\n"
        );
    }

    #[test]
    fn the_script_escapes_its_words() {
        let text = chapter("A *b*", vec![paragraph(&["c_d."])]);
        assert_eq!(script("T #1", &[text]), "# T \\#1\n\n## A \\*b\\*\n\nc\\_d.\n");
    }
}
