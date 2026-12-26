//! Syntax highlighting of the source code that `m.Code` shows. It uses syntect with the syntaxes
//! and themes of bat, and Oniguruma, the regex engine of bat.
//!
//! It runs in the `aula` program, in native code: `aula-runtime` gives it to `m.Code` (`host.highlight`), and
//! `m.Code` gives the coloured lines to the engine, which draws them. The first use of a language compiles the
//! regular expressions of its grammar. The process keeps them, and all its isolates use them.
//!
//! Oniguruma stops a match after 10 million steps back, and syntect then takes it as no match. So a text that is
//! made to be slow can lose colours, but it is no error.

use std::sync::OnceLock;

use serde::Deserialize;
use syntect::easy::HighlightLines;
use syntect::highlighting::{Color, Theme};
use syntect::parsing::{SyntaxReference, SyntaxSet};
use syntect::util::LinesWithEndings;
use two_face::theme::EmbeddedThemeName;

/// An RGB colour.
pub type Rgb = [u8; 3];

/// One line of highlighted code: runs of text, each in one colour.
pub type Line = Vec<(String, Rgb)>;

/// A colour theme of `m.Code` (Manim's `formatter_style`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Style {
    /// bat's One Half Dark: light code on a dark panel.
    Dark,
    /// bat's One Half Light: dark code on a light panel.
    Light,
}

fn rgb(c: Option<Color>, default: Rgb) -> Rgb {
    c.map_or(default, |c| [c.r, c.g, c.b])
}

/// `a` moved `t` of the way to `b`.
fn mix(a: Rgb, b: Rgb, t: f64) -> Rgb {
    std::array::from_fn(|i| (a[i] as f64 + (b[i] as f64 - a[i] as f64) * t).round() as u8)
}

impl Style {
    fn theme(self) -> &'static Theme {
        static THEMES: OnceLock<(Theme, Theme)> = OnceLock::new();
        let (dark, light) = THEMES.get_or_init(|| {
            let set = two_face::theme::extra();
            (
                set.get(EmbeddedThemeName::OneHalfDark).clone(),
                set.get(EmbeddedThemeName::OneHalfLight).clone(),
            )
        });
        match self {
            Style::Dark => dark,
            Style::Light => light,
        }
    }
    /// The colour of plain code.
    pub fn foreground(self) -> Rgb {
        rgb(self.theme().settings.foreground, [0x80; 3])
    }
    /// The fill of the background panel: the theme's background.
    pub fn panel(self) -> Rgb {
        rgb(self.theme().settings.background, [0x80; 3])
    }
    /// The colour of the line numbers: the theme's gutter colour.
    pub fn gutter(self) -> Rgb {
        let fallback = mix(self.foreground(), self.panel(), 0.5);
        rgb(self.theme().settings.gutter_foreground, fallback)
    }
    /// The border of the background panel: between the panel and the code colour.
    pub fn border(self) -> Rgb {
        mix(self.panel(), self.foreground(), 0.2)
    }
}

fn syntaxes() -> &'static SyntaxSet {
    static SET: OnceLock<SyntaxSet> = OnceLock::new();
    SET.get_or_init(two_face::syntax::extra_newlines)
}

/// A grammar of the syntax set.
#[derive(Clone, Copy, Debug)]
pub struct Language(&'static SyntaxReference);

/// The grammar of `name`: a language name or a file extension that bat knows, in any case
/// (`"ts"`, `"TypeScript"`, `"sh"`, `"shell"`), or `None` when there is none.
pub fn language(name: &str) -> Option<Language> {
    let name = name.trim().to_lowercase();
    let token = match name.as_str() {
        "shell" | "console" => "bash",
        other => other,
    };
    syntaxes().find_syntax_by_token(token).filter(|s| s.name != "Plain Text").map(Language)
}

/// The names of the grammars, in the order of the syntax set.
pub fn languages() -> Vec<&'static str> {
    syntaxes().syntaxes().iter().map(|s| s.name.as_str()).filter(|n| *n != "Plain Text").collect()
}

/// The lines of `code` as runs of coloured text, in `language` (plain text when `None`).
/// Lines end at `\n`; the runs have no line ends. After a grammar error the rest is plain.
pub fn highlight(code: &str, language: Option<Language>, style: Style) -> Vec<Line> {
    let plain = |line: &str| -> Line {
        let line = line.trim_end_matches(['\n', '\r']);
        if line.is_empty() { vec![] } else { vec![(line.to_string(), style.foreground())] }
    };
    let Some(Language(syntax)) = language else {
        return code.split('\n').map(plain).collect();
    };
    let set = syntaxes();
    let mut lines = HighlightLines::new(syntax, style.theme());
    let mut parsing = true;
    let mut out: Vec<Line> = LinesWithEndings::from(code)
        .map(|line| {
            if parsing && let Ok(runs) = lines.highlight_line(line, set) {
                return runs
                    .into_iter()
                    .map(|(s, text)| {
                        let c = s.foreground;
                        (text.trim_end_matches(['\n', '\r']).to_string(), [c.r, c.g, c.b])
                    })
                    .filter(|(text, _)| !text.is_empty())
                    .collect();
            }
            parsing = false;
            plain(line)
        })
        .collect();
    // As `split('\n')`: a final line end starts an empty last line.
    if code.is_empty() || code.ends_with('\n') {
        out.push(vec![]);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(line: &Line) -> String {
        line.iter().map(|(t, _)| t.as_str()).collect()
    }

    #[test]
    fn every_language_is_found_and_colours_its_keywords() {
        for (name, code, keyword) in [
            ("typescript", "const x: number = 1;", "const"),
            ("ts", "let y = 2;", "let"),
            ("javascript", "function f() {}", "function"),
            ("rust", "fn main() {}", "fn"),
            ("python", "def f():\n    return 1", "def"),
            ("json", "{\"a\": 1}", "1"),
            ("shell", "if true; then echo hi; fi", "if"),
            ("bash", "for x in a; do :; done", "for"),
        ] {
            let l = language(name).unwrap_or_else(|| panic!("no grammar for {name}"));
            let lines = highlight(code, Some(l), Style::Dark);
            assert_eq!(lines.iter().map(text).collect::<Vec<_>>().join("\n"), code, "{name}");
            let run = lines[0].iter().find(|(t, _)| t.trim() == keyword);
            let c = run.unwrap_or_else(|| panic!("{name}: no run {keyword:?} in {:?}", lines[0])).1;
            assert_ne!(c, Style::Dark.foreground(), "{name}: {keyword} is not coloured");
        }
    }

    #[test]
    fn unknown_languages_are_none_and_plain_text_keeps_the_lines() {
        assert!(language("klingon").is_none());
        assert!(language("plain text").is_none());
        assert!(languages().contains(&"TypeScript") && !languages().contains(&"Plain Text"));
        let lines = highlight("a\n\n  b\n", None, Style::Light);
        assert_eq!(lines.len(), 4);
        assert_eq!(lines[2], vec![("  b".to_string(), Style::Light.foreground())]);
        assert!(lines[1].is_empty() && lines[3].is_empty());
    }

    #[test]
    fn code_that_does_not_parse_keeps_its_text() {
        let code = "const = = {{ \"unterminated\nfn ((";
        let lines = highlight(code, language("typescript"), Style::Dark);
        assert_eq!(lines.iter().map(text).collect::<Vec<_>>().join("\n"), code);
    }
}
