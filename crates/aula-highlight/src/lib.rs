//! Syntax highlighting of source code for `m.Code`, with syntect and its pure-Rust regex
//! engine (fancy-regex), so that it compiles to wasm32.
//!
//! The grammars are a syntax set that `build.rs` dumps from `syntaxes/`: TypeScript,
//! JavaScript, JSON, Rust, Python and Bash. The two [`Style`]s are the aula themes, a dark one
//! and a light one. Code that does not parse is not an error: the highlighter colours what
//! it parses and gives the rest as plain text.

use std::str::FromStr;
use std::sync::OnceLock;

use syntect::easy::HighlightLines;
use syntect::highlighting::{
    Color, ScopeSelectors, StyleModifier, Theme, ThemeItem, ThemeSettings,
};
use syntect::parsing::{SyntaxReference, SyntaxSet};
use syntect::util::LinesWithEndings;

/// An RGB colour.
pub type Rgb = [u8; 3];

/// One line of highlighted code: runs of text, each in one colour.
pub type Line = Vec<(String, Rgb)>;

/// The languages, as the names that [`language`] knows, for messages.
pub const LANGUAGES: &[&str] = &["typescript", "javascript", "json", "rust", "python", "bash"];

/// A colour theme of `m.Code` (Manim's `formatter_style`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Style {
    /// Light code on a dark panel, for the dark aula background.
    Dark,
    /// Dark code on a light panel.
    Light,
}

/// The colours of a [`Style`].
struct Palette {
    foreground: Rgb,
    gutter: Rgb,
    panel: Rgb,
    border: Rgb,
    /// Scope selectors and their colours, in theme order.
    scopes: [(&'static str, Rgb); 9],
}

const fn hex(v: u32) -> Rgb {
    [(v >> 16) as u8, (v >> 8) as u8, v as u8]
}

/// The scope rules of both themes, with the colour of each role: comments, keywords,
/// strings, numbers and constants, functions, types and errors.
const fn scopes(
    comment: u32,
    keyword: u32,
    string: u32,
    constant: u32,
    function: u32,
    kind: u32,
    error: u32,
) -> [(&'static str, Rgb); 9] {
    [
        ("comment, punctuation.definition.comment", hex(comment)),
        ("keyword, storage, variable.language", hex(keyword)),
        ("keyword.operator, punctuation.accessor", hex(comment)),
        ("string, punctuation.definition.string", hex(string)),
        (
            "constant.numeric, constant.language, constant.character, support.constant, constant.other",
            hex(constant),
        ),
        (
            "entity.name.function, support.function, variable.function, meta.function-call.identifier",
            hex(function),
        ),
        (
            "entity.name.type, entity.name.class, entity.name.struct, entity.name.enum, entity.name.trait, entity.name.interface, support.type, support.class, storage.type.numeric, storage.type.primitive, entity.other.inherited-class",
            hex(kind),
        ),
        ("constant.character.escape, string.regexp", hex(constant)),
        ("invalid", hex(error)),
    ]
}

/// The dark theme: the aula palette on a dark panel.
const DARK: Palette = Palette {
    foreground: hex(0xEEEAE2),
    gutter: hex(0x6B7682),
    panel: hex(0x1A2028),
    border: hex(0x3C4651),
    scopes: scopes(0x808C98, 0xAA8DE2, 0xA8DB7D, 0xEBB24C, 0x6FA0EA, 0x52B69C, 0xE4635D),
};

/// The light theme: darker tones of the same hues on a light panel.
const LIGHT: Palette = Palette {
    foreground: hex(0x1F2328),
    gutter: hex(0x8C959F),
    panel: hex(0xF6F3EC),
    border: hex(0xD0C9BC),
    scopes: scopes(0x6E7781, 0x7344C2, 0x3B7A2A, 0xA25E00, 0x2A5DB0, 0x17786A, 0xC2413B),
};

impl Style {
    fn palette(self) -> &'static Palette {
        match self {
            Style::Dark => &DARK,
            Style::Light => &LIGHT,
        }
    }
    /// The colour of plain code.
    pub fn foreground(self) -> Rgb {
        self.palette().foreground
    }
    /// The colour of the line numbers.
    pub fn gutter(self) -> Rgb {
        self.palette().gutter
    }
    /// The fill of the background panel.
    pub fn panel(self) -> Rgb {
        self.palette().panel
    }
    /// The border of the background panel.
    pub fn border(self) -> Rgb {
        self.palette().border
    }

    fn theme(self) -> &'static Theme {
        static THEMES: OnceLock<(Theme, Theme)> = OnceLock::new();
        let (dark, light) = THEMES.get_or_init(|| (theme(&DARK), theme(&LIGHT)));
        match self {
            Style::Dark => dark,
            Style::Light => light,
        }
    }
}

fn color([r, g, b]: Rgb) -> Color {
    Color { r, g, b, a: 0xFF }
}

fn theme(p: &Palette) -> Theme {
    Theme {
        settings: ThemeSettings {
            foreground: Some(color(p.foreground)),
            ..ThemeSettings::default()
        },
        scopes: p
            .scopes
            .iter()
            .map(|(selector, rgb)| ThemeItem {
                scope: ScopeSelectors::from_str(selector).expect("a scope selector of the theme"),
                style: StyleModifier {
                    foreground: Some(color(*rgb)),
                    background: None,
                    font_style: None,
                },
            })
            .collect(),
        ..Theme::default()
    }
}

fn syntaxes() -> &'static SyntaxSet {
    static SET: OnceLock<SyntaxSet> = OnceLock::new();
    SET.get_or_init(|| {
        syntect::dumps::from_binary(include_bytes!(concat!(env!("OUT_DIR"), "/syntaxes.packdump")))
    })
}

/// A grammar of the syntax set.
#[derive(Clone, Copy, Debug)]
pub struct Language(&'static SyntaxReference);

/// The grammar of `name`: a language name or a file extension, in any case (`"ts"`,
/// `"TypeScript"`, `"sh"`, `"shell"`), or `None` when the engine has no grammar for it.
pub fn language(name: &str) -> Option<Language> {
    let name = name.trim().to_lowercase();
    let token = match name.as_str() {
        "shell" | "console" => "bash",
        other => other,
    };
    syntaxes().find_syntax_by_token(token).filter(|s| s.name != "Plain Text").map(Language)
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
        assert!(language("cobol").is_none());
        assert!(language("plain text").is_none());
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
