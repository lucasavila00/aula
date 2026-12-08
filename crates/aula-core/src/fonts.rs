//! The font families of a text: the two built-in families and the font files that a project
//! gives (`defineProject({ fonts })`).
//!
//! - `"Nunito Sans"`, the house font: the default. A weight of 600 or more draws its semibold
//!   face, and a lighter weight its regular face, as Manim's weight names do.
//! - `"Monospace"` (also `"JetBrains Mono"`): the monospace face of `m.Code`, weight 400.
//! - A family of the project: one face for each file, with its weight and its slant. A text
//!   gets the face of its exact weight; a weight that the family does not have is an error.
//!
//! A slanted text uses the italic face of its weight when the family has one, and else a
//! faux italic (a shear of [`SLANT`]) of the upright face.
//!
//! The project's faces are set before each run of a chapter ([`set_fonts`]) and cleared
//! after it, so a run depends only on its own project. The bytes of each file are kept for
//! the life of the program, once for each distinct file, as the vendored faces are.

use std::cell::RefCell;
use std::fmt;
use std::sync::{Mutex, OnceLock};

use rustybuzz::Face;

/// The house font, the default family.
pub const HOUSE: &str = "Nunito Sans";
/// The built-in monospace family (Manim's `font="Monospace"`).
pub const MONOSPACE: &str = "Monospace";
/// Another name of [`MONOSPACE`]: the name of its font.
const MONOSPACE_FONT: &str = "JetBrains Mono";
/// The weight of a normal text (Manim's `NORMAL`, CSS's 400).
pub const NORMAL: u16 = 400;
/// The lightest weight of the house font's semibold face (Manim's `SEMIBOLD`).
const HOUSE_SEMIBOLD: u16 = 600;
/// The tangent of the shear of a faux italic.
pub const SLANT: f64 = 0.2;

static REGULAR: &[u8] = include_bytes!("../fonts/NunitoSans-Regular.ttf");
static SEMIBOLD: &[u8] = include_bytes!("../fonts/NunitoSans-SemiBold.ttf");
static MONO: &[u8] = include_bytes!("../fonts/JetBrainsMono-Regular.ttf");
static FALLBACK_REGULAR: &[u8] = include_bytes!("../fonts/NotoSans-Fallback-Regular.ttf");
static FALLBACK_SEMIBOLD: &[u8] = include_bytes!("../fonts/NotoSans-Fallback-SemiBold.ttf");

/// A face of the house font: the semibold face when `bold`.
pub(crate) fn house(bold: bool) -> &'static Face<'static> {
    static FACES: OnceLock<(Face<'static>, Face<'static>)> = OnceLock::new();
    let faces = FACES.get_or_init(|| {
        (
            Face::from_slice(REGULAR, 0).expect("Nunito Sans Regular"),
            Face::from_slice(SEMIBOLD, 0).expect("Nunito Sans SemiBold"),
        )
    });
    if bold { &faces.1 } else { &faces.0 }
}

/// The face for the characters that a face lacks, in the weight of `bold`: a subset of Noto
/// Sans.
pub(crate) fn fallback(bold: bool) -> &'static Face<'static> {
    static FACES: OnceLock<(Face<'static>, Face<'static>)> = OnceLock::new();
    let faces = FACES.get_or_init(|| {
        (
            Face::from_slice(FALLBACK_REGULAR, 0).expect("Noto Sans fallback Regular"),
            Face::from_slice(FALLBACK_SEMIBOLD, 0).expect("Noto Sans fallback SemiBold"),
        )
    });
    if bold { &faces.1 } else { &faces.0 }
}

/// The monospace face of `m.Code` and of the `"Monospace"` family.
pub(crate) fn mono() -> &'static Face<'static> {
    static FACE: OnceLock<Face<'static>> = OnceLock::new();
    FACE.get_or_init(|| Face::from_slice(MONO, 0).expect("JetBrains Mono Regular"))
}

/// A font file that a project gives: one face of a family.
#[derive(Clone, Debug)]
pub struct FontFile {
    /// The name of the family, as texts give it in `font`.
    pub family: String,
    /// The weight of the face: 100 to 1000 (400 is normal, 700 bold).
    pub weight: u16,
    /// True for an italic face.
    pub italic: bool,
    /// The path of the file, for messages.
    pub path: String,
    /// The bytes of the file: TrueType, OpenType or WOFF2.
    pub bytes: Vec<u8>,
}

/// A face of a family of the project.
struct ProjectFace {
    family: String,
    weight: u16,
    italic: bool,
    face: &'static Face<'static>,
}

/// The fonts of the project that runs.
#[derive(Default)]
struct Fonts {
    faces: Vec<ProjectFace>,
    /// The family of a text that gives no `font` (the theme's `bodyFont`).
    body: Option<String>,
    /// The problem of each file that was left out, by its family.
    broken: Vec<(String, String)>,
}

thread_local! {
    static FONTS: RefCell<Fonts> = RefCell::new(Fonts::default());
}

/// The face of the font file `bytes`, kept for the life of the program: the same bytes give
/// the same face.
fn keep(bytes: Vec<u8>) -> Result<&'static Face<'static>, String> {
    static KEPT: Mutex<Vec<(&'static [u8], &'static Face<'static>)>> = Mutex::new(Vec::new());
    let mut kept = KEPT.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((_, face)) = kept.iter().find(|(b, _)| **b == bytes[..]) {
        return Ok(face);
    }
    let decoded = sfnt(&bytes)?;
    // Parse a copy first: a file that is not a font is not kept.
    if Face::from_slice(decoded.as_deref().unwrap_or(&bytes), 0).is_none() {
        return Err("is not a font file that aula can read".to_string());
    }
    let given: &'static [u8] = Box::leak(bytes.into_boxed_slice());
    let data: &'static [u8] = match decoded {
        Some(d) => Box::leak(d.into_boxed_slice()),
        None => given,
    };
    let face = Face::from_slice(data, 0).ok_or_else(|| "is not a font file".to_string())?;
    let face: &'static Face<'static> = Box::leak(Box::new(face));
    kept.push((given, face));
    Ok(face)
}

/// The TrueType or OpenType bytes of a WOFF2 file, or none for a TrueType or OpenType file.
fn sfnt(bytes: &[u8]) -> Result<Option<Vec<u8>>, String> {
    match bytes.get(..4) {
        Some(b"wOF2") => woff2_patched::convert_woff2_to_ttf(&mut &bytes[..])
            .map(Some)
            .map_err(|e| format!("is not a WOFF2 file that aula can read ({e})")),
        Some(b"wOFF") => {
            Err("is a WOFF 1 file: give the TTF, OTF or WOFF2 file of the font".to_string())
        }
        Some([0, 1, 0, 0] | b"OTTO" | b"true") => Ok(None),
        Some(b"ttcf") => {
            Err("is a font collection (TTC): give one TTF or OTF file for each face".to_string())
        }
        _ => Err("is not a font file: aula reads TTF, OTF and WOFF2 files".to_string()),
    }
}

/// True when `name` names the built-in family `builtin` (case is not significant).
fn is(name: &str, builtin: &str) -> bool {
    name.eq_ignore_ascii_case(builtin)
}

/// True when `name` is a built-in family.
fn builtin(name: &str) -> bool {
    is(name, HOUSE) || is(name, MONOSPACE) || is(name, MONOSPACE_FONT)
}

/// Sets the fonts of the project that runs: its font files, and the family of a text that
/// gives no `font` (`body`, none for the house font). It replaces the fonts set before. Each
/// problem is a message that starts with the path of its file; a file with a problem is left
/// out. A `body` that is not a family is a problem too, and the house font stays the default.
pub fn set_fonts(files: Vec<FontFile>, body: Option<String>) -> Vec<String> {
    let mut problems = Vec::new();
    let mut faces: Vec<ProjectFace> = Vec::new();
    let mut broken: Vec<(String, String)> = Vec::new();
    for file in files {
        let FontFile { family, weight, italic, path, bytes } = file;
        let at = format!("{path:?}");
        if family.trim().is_empty() {
            problems.push(format!("{at}: the family name is empty"));
            continue;
        }
        if builtin(&family) {
            problems.push(format!(
                "{at}: {family:?} is the name of a built-in family: give the font another name"
            ));
            continue;
        }
        if !(1..=1000).contains(&weight) {
            problems.push(format!("{at}: the weight {weight} is not from 1 to 1000"));
            continue;
        }
        if let Some(same) = faces.iter().find(|f| {
            f.family.eq_ignore_ascii_case(&family) && f.weight == weight && f.italic == italic
        }) {
            problems.push(format!(
                "{at}: {family:?} weight {weight}{} has two files: keep one",
                if same.italic { " italic" } else { "" }
            ));
            continue;
        }
        match keep(bytes) {
            Ok(face) => faces.push(ProjectFace { family, weight, italic, face }),
            Err(problem) => {
                broken.push((family, format!("{at} {problem}")));
                problems.push(format!("{at} {problem}"));
            }
        }
    }
    // A text with no `font` has the normal weight: the body family has it.
    let body = body.filter(|name| {
        if builtin(name) {
            return true;
        }
        let family: Vec<&ProjectFace> =
            faces.iter().filter(|f| f.family.eq_ignore_ascii_case(name)).collect();
        if family.is_empty() {
            problems.push(format!("bodyFont: no font family {name:?}"));
            return false;
        }
        if !family.iter().any(|f| f.weight == NORMAL && !f.italic) {
            problems.push(format!(
                "bodyFont: {name:?} has no upright face of weight 400, the weight of a text that gives none"
            ));
            return false;
        }
        true
    });
    FONTS.with(|f| *f.borrow_mut() = Fonts { faces, body, broken });
    problems
}

/// Why a text cannot have the face that it asks for.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum FontError {
    /// No family has this name.
    Family {
        /// The name that the text gives.
        name: String,
        /// The families that a text can use.
        known: Vec<String>,
        /// The problems of the files of this family that were left out.
        broken: Vec<String>,
    },
    /// The family has no face of this weight.
    Weight {
        /// The family.
        family: String,
        /// The weight that the text asks for.
        weight: u16,
        /// The weights that the family has.
        have: Vec<u16>,
        /// The problems of the files of this family that were left out.
        broken: Vec<String>,
    },
}

impl fmt::Display for FontError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let broken = match self {
            FontError::Family { name, broken, .. } => {
                write!(f, "no font family {name:?}")?;
                broken
            }
            FontError::Weight { family, weight, have, broken } => {
                let have: Vec<String> = have.iter().map(u16::to_string).collect();
                write!(
                    f,
                    "the font family {family:?} has no weight {weight} (it has {})",
                    have.join(", ")
                )?;
                broken
            }
        };
        if !broken.is_empty() {
            write!(f, "; a file of it was left out: {}", broken.join("; "))?;
        }
        Ok(())
    }
}

impl FontError {
    /// What to do: the names or the weights that exist.
    pub fn hint(&self) -> String {
        match self {
            FontError::Family { known, .. } => format!(
                "use one of these families: {}; give other font files to defineProject({{ fonts }})",
                known.iter().map(|k| format!("{k:?}")).collect::<Vec<_>>().join(", ")
            ),
            FontError::Weight { family, .. } => format!(
                "use a weight that {family:?} has, or give the file of this weight to defineProject({{ fonts }})"
            ),
        }
    }
    /// The stable code of the error.
    pub fn code(&self) -> &'static str {
        match self {
            FontError::Family { .. } => "unknown-font",
            FontError::Weight { .. } => "missing-font-weight",
        }
    }
}

/// Why an upright text in `font` and `weight` cannot be drawn, or none.
pub fn problem(font: &str, weight: u16) -> Option<FontError> {
    choose(Some(font), weight, false).err()
}

/// The face that a text uses for `font` (none: the default family), `weight` and `italic`,
/// with the slant to shear its glyphs, and its fallback face.
#[derive(Clone, Copy)]
pub(crate) struct Chosen {
    pub(crate) face: &'static Face<'static>,
    pub(crate) slant: f64,
    pub(crate) fallback: &'static Face<'static>,
}

/// The face of `font` (none: the default family) for `weight` and `italic`.
pub(crate) fn choose(font: Option<&str>, weight: u16, italic: bool) -> Result<Chosen, FontError> {
    FONTS.with(|fonts| {
        let fonts = fonts.borrow();
        let name = font.map(str::to_string).or_else(|| fonts.body.clone());
        let bold = weight >= HOUSE_SEMIBOLD;
        let faux = if italic { SLANT } else { 0.0 };
        let fallback = fallback(bold);
        let Some(name) = name.filter(|n| !is(n, HOUSE)) else {
            return Ok(Chosen { face: house(bold), slant: faux, fallback });
        };
        if is(&name, MONOSPACE) || is(&name, MONOSPACE_FONT) {
            if weight != NORMAL {
                return Err(FontError::Weight {
                    family: MONOSPACE.to_string(),
                    weight,
                    have: vec![NORMAL],
                    broken: vec![],
                });
            }
            return Ok(Chosen { face: mono(), slant: faux, fallback });
        }
        let family: Vec<&ProjectFace> =
            fonts.faces.iter().filter(|f| f.family.eq_ignore_ascii_case(&name)).collect();
        let broken: Vec<String> = fonts
            .broken
            .iter()
            .filter(|(b, _)| b.eq_ignore_ascii_case(&name))
            .map(|(_, p)| p.clone())
            .collect();
        if family.is_empty() {
            let mut known = vec![HOUSE.to_string(), MONOSPACE.to_string()];
            for f in &fonts.faces {
                if !known.contains(&f.family) {
                    known.push(f.family.clone());
                }
            }
            return Err(FontError::Family { name, known, broken });
        }
        let at = |slanted: bool| family.iter().find(|f| f.weight == weight && f.italic == slanted);
        match (italic, at(italic), at(false)) {
            (_, Some(f), _) => Ok(Chosen { face: f.face, slant: 0.0, fallback }),
            (true, None, Some(f)) => Ok(Chosen { face: f.face, slant: SLANT, fallback }),
            _ => {
                let mut have: Vec<u16> = family.iter().map(|f| f.weight).collect();
                have.sort_unstable();
                have.dedup();
                Err(FontError::Weight { family: family[0].family.clone(), weight, have, broken })
            }
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    static SERIF: &[u8] =
        include_bytes!("../../../examples/project-fonts/fonts/NotoSerif-Regular.ttf");
    static SERIF_BOLD: &[u8] =
        include_bytes!("../../../examples/project-fonts/fonts/NotoSerif-Bold.ttf");
    static SERIF_ITALIC: &[u8] =
        include_bytes!("../../../examples/project-fonts/fonts/NotoSerif-Italic.woff2");

    fn file(weight: u16, italic: bool, bytes: &[u8]) -> FontFile {
        FontFile {
            family: "Serif".into(),
            weight,
            italic,
            path: "fonts/serif.ttf".into(),
            bytes: bytes.to_vec(),
        }
    }

    #[test]
    fn faces_by_family_weight_and_slant() {
        let problems = set_fonts(
            vec![
                file(400, false, SERIF),
                file(700, false, SERIF_BOLD),
                file(400, true, SERIF_ITALIC),
            ],
            None,
        );
        assert_eq!(problems, Vec::<String>::new());
        let regular = choose(Some("serif"), 400, false).ok().unwrap();
        let bold = choose(Some("Serif"), 700, false).ok().unwrap();
        let italic = choose(Some("Serif"), 400, true).ok().unwrap();
        let faux = choose(Some("Serif"), 700, true).ok().unwrap();
        assert!(!std::ptr::eq(regular.face, bold.face));
        assert!(!std::ptr::eq(regular.face, italic.face));
        assert_eq!(italic.slant, 0.0);
        assert!(std::ptr::eq(faux.face, bold.face));
        assert_eq!(faux.slant, SLANT);
        assert_eq!(
            choose(Some("Serif"), 500, false).err().unwrap().to_string(),
            "the font family \"Serif\" has no weight 500 (it has 400, 700)"
        );
        let unknown = choose(Some("Poppins"), 400, false).err().unwrap();
        assert_eq!(unknown.to_string(), "no font family \"Poppins\"");
        assert!(unknown.hint().contains("\"Serif\""), "{}", unknown.hint());
        assert!(choose(Some("Monospace"), 700, false).is_err());
        assert!(std::ptr::eq(choose(Some("monospace"), 400, false).ok().unwrap().face, mono()));
        set_fonts(vec![], None);
        assert!(choose(Some("Serif"), 400, false).is_err());
    }

    #[test]
    fn the_body_font_is_the_default() {
        assert_eq!(
            set_fonts(vec![file(400, false, SERIF)], Some("Serif".into())),
            Vec::<String>::new()
        );
        let default = choose(None, 400, false).ok().unwrap();
        assert!(std::ptr::eq(default.face, choose(Some("Serif"), 400, false).ok().unwrap().face));
        assert!(std::ptr::eq(choose(Some(HOUSE), 400, false).ok().unwrap().face, house(false)));
        set_fonts(vec![], None);
        assert!(std::ptr::eq(choose(None, 400, false).ok().unwrap().face, house(false)));
    }

    #[test]
    fn bad_files_are_named() {
        let problems = set_fonts(
            vec![
                FontFile { path: "a.ttf".into(), ..file(400, false, b"not a font at all") },
                FontFile { path: "b.woff".into(), ..file(400, false, b"wOFF\0\0\0\0") },
                FontFile { path: "c.woff2".into(), ..file(400, false, b"wOF2\0\0\0\0") },
                file(400, false, SERIF),
                FontFile { path: "d.ttf".into(), ..file(400, false, SERIF) },
                FontFile { family: "Monospace".into(), ..file(400, false, SERIF) },
                FontFile { path: "e.ttf".into(), ..file(0, false, SERIF) },
            ],
            Some("Missing".into()),
        );
        assert_eq!(problems.len(), 7, "{problems:#?}");
        assert!(problems[0].starts_with("\"a.ttf\" is not a font file"), "{}", problems[0]);
        assert!(problems[1].contains("WOFF 1"), "{}", problems[1]);
        assert!(problems[2].contains("WOFF2"), "{}", problems[2]);
        assert!(problems[3].contains("has two files"), "{}", problems[3]);
        assert!(problems[4].contains("built-in"), "{}", problems[4]);
        assert!(problems[5].contains("not from 1 to 1000"), "{}", problems[5]);
        assert_eq!(problems[6], "bodyFont: no font family \"Missing\"");
        let left_out = choose(Some("Serif"), 700, false).err().unwrap().to_string();
        assert!(
            left_out.contains("a file of it was left out: \"a.ttf\" is not a font"),
            "{left_out}"
        );
        assert!(std::ptr::eq(choose(None, 400, false).ok().unwrap().face, house(false)));
        set_fonts(vec![], None);
    }
}
