//! The font resolver: the one place where a text gets its face. Every text that the engine
//! shapes or measures (`m.Text` and the texts made of it, `m.Code`, `m.DecimalNumber`, the
//! cards and the docked heading) asks [`choose`] for its face, in this order:
//!
//! 1. the family that the text names (`font`);
//! 2. else the project's family for the role of the text ([`Role`]: body, heading or mono,
//!    the theme's `bodyFont`, `headingFont` and `monoFont`);
//! 3. else the built-in face of the role: the house font for body and heading, JetBrains
//!    Mono for mono.
//!
//! No other code reads the built-in faces: [`builtin_face_uses`] counts each time the resolver
//! gives one, so a test can prove that a project with its own fonts never reaches them. The
//! fallback face (Noto Sans) draws only the characters that the chosen face lacks.
//!
//! The families:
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
/// The weight of Manim's `BOLD` (CSS's 700): the weight of a heading.
pub const BOLD: u16 = 700;
/// The lightest weight of the house font's semibold face (Manim's `SEMIBOLD`).
const HOUSE_SEMIBOLD: u16 = 600;
/// The tangent of the shear of a faux italic.
pub const SLANT: f64 = 0.2;

static REGULAR: &[u8] = include_bytes!("../fonts/NunitoSans-Regular.ttf");
static SEMIBOLD: &[u8] = include_bytes!("../fonts/NunitoSans-SemiBold.ttf");
static MONO: &[u8] = include_bytes!("../fonts/JetBrainsMono-Regular.ttf");
static FALLBACK_REGULAR: &[u8] = include_bytes!("../fonts/NotoSans-Fallback-Regular.ttf");
static FALLBACK_SEMIBOLD: &[u8] = include_bytes!("../fonts/NotoSans-Fallback-SemiBold.ttf");

thread_local! {
    static BUILTIN_USES: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
}

/// The number of times that the resolver gave a built-in face (the house font or JetBrains
/// Mono) since the program started.
pub fn builtin_face_uses() -> u64 {
    BUILTIN_USES.with(std::cell::Cell::get)
}

/// Counts one use of a built-in face.
fn builtin_used() {
    BUILTIN_USES.with(|n| n.set(n.get() + 1));
}

/// A face of the house font: the semibold face when `bold`.
fn house(bold: bool) -> &'static Face<'static> {
    builtin_used();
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

/// The built-in monospace face: JetBrains Mono.
fn mono() -> &'static Face<'static> {
    builtin_used();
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
    /// The family of a heading (the theme's `headingFont`).
    heading: Option<String>,
    /// The family of `m.Code` and of the name `"Monospace"` (the theme's `monoFont`); none
    /// for JetBrains Mono.
    mono: Option<String>,
    /// The problem of each file that was left out, by its family.
    broken: Vec<(String, String)>,
}

thread_local! {
    static FONTS: RefCell<Fonts> = RefCell::new(Fonts::default());
}

/// The role of a text: which project family it gets when it names none.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Role {
    /// Every text but the headings and code: the theme's `bodyFont`, else the house font.
    #[default]
    Body,
    /// The cards and the docked heading: the theme's `headingFont`, else the house font.
    Heading,
    /// `m.Code` and the name `"Monospace"`: the theme's `monoFont`, else JetBrains Mono.
    Mono,
}

/// The project's family of each role; none for the built-in face.
#[derive(Clone, Debug, Default)]
pub struct Defaults {
    /// The theme's `bodyFont`.
    pub body: Option<String>,
    /// The theme's `headingFont`.
    pub heading: Option<String>,
    /// The theme's `monoFont`.
    pub mono: Option<String>,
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

/// Sets the fonts of the project that runs: its font files and its family for each role. It
/// replaces the fonts set before. Each problem is a message that starts with the path of its
/// file, or with the theme field; a file with a problem is left out. A role family that is not
/// a family with the face that the role needs (an upright face of weight 400; for a heading,
/// 700) is a problem too. The role keeps that family, so a text of the role is an error: no
/// text falls back to a built-in face.
pub fn set_fonts(files: Vec<FontFile>, defaults: Defaults) -> Vec<String> {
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
    // A text with no `font` has the normal weight, and a heading is bold: the family has it.
    // A role whose family has a problem keeps the family: its texts are errors, and never
    // fall back to a built-in face.
    let mut role = |label: &str, name: &Option<String>, weight: u16| {
        let Some(name) = name else { return };
        if builtin(name) {
            return;
        }
        let family: Vec<&ProjectFace> =
            faces.iter().filter(|f| f.family.eq_ignore_ascii_case(name)).collect();
        if family.is_empty() {
            problems.push(format!("{label}: no font family {name:?}"));
        } else if !family.iter().any(|f| f.weight == weight && !f.italic) {
            problems.push(format!(
                "{label}: {name:?} has no upright face of weight {weight}, the weight that it needs"
            ));
        }
    };
    role("bodyFont", &defaults.body, NORMAL);
    role("headingFont", &defaults.heading, BOLD);
    role("monoFont", &defaults.mono, NORMAL);
    let Defaults { body, heading, mono } = defaults;
    let mono = mono.filter(|m| !is(m, MONOSPACE) && !is(m, MONOSPACE_FONT));
    FONTS.with(|f| *f.borrow_mut() = Fonts { faces, body, heading, mono, broken });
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

/// The face of `m.Code`: the mono role.
pub(crate) fn code_face() -> Result<&'static Face<'static>, FontError> {
    choose(None, Role::Mono, NORMAL, false).map(|c| c.face)
}

/// The face that a text uses for `font` (none: the default family), `weight` and `italic`,
/// with the slant to shear its glyphs, and its fallback face.
#[derive(Clone, Copy)]
pub struct Chosen {
    pub(crate) face: &'static Face<'static>,
    pub(crate) slant: f64,
    pub(crate) fallback: &'static Face<'static>,
}

/// The face of a text of `role` that names `font` (none: the family of its role), for
/// `weight` and `italic`: the resolver (see the module).
pub fn choose(
    font: Option<&str>,
    role: Role,
    weight: u16,
    italic: bool,
) -> Result<Chosen, FontError> {
    FONTS.with(|fonts| {
        let fonts = fonts.borrow();
        // The name `"Monospace"` is the mono role.
        let role = match font {
            Some(n) if is(n, MONOSPACE) || is(n, MONOSPACE_FONT) => Role::Mono,
            Some(_) => role,
            None => role,
        };
        let default = match role {
            Role::Body => fonts.body.clone(),
            Role::Heading => fonts.heading.clone(),
            Role::Mono => fonts.mono.clone(),
        };
        let name = match font {
            Some(n) if !(is(n, MONOSPACE) || is(n, MONOSPACE_FONT)) => Some(n.to_string()),
            _ => default,
        };
        let bold = weight >= HOUSE_SEMIBOLD;
        let faux = if italic { SLANT } else { 0.0 };
        let fallback = fallback(bold);
        let name = match (name, role) {
            (Some(n), _) => n,
            (None, Role::Mono) => MONOSPACE.to_string(),
            (None, _) => HOUSE.to_string(),
        };
        if is(&name, HOUSE) {
            return Ok(Chosen { face: house(bold), slant: faux, fallback });
        }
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
            Defaults::default(),
        );
        assert_eq!(problems, Vec::<String>::new());
        let regular = choose(Some("serif"), Role::Body, 400, false).ok().unwrap();
        let bold = choose(Some("Serif"), Role::Body, 700, false).ok().unwrap();
        let italic = choose(Some("Serif"), Role::Body, 400, true).ok().unwrap();
        let faux = choose(Some("Serif"), Role::Body, 700, true).ok().unwrap();
        assert!(!std::ptr::eq(regular.face, bold.face));
        assert!(!std::ptr::eq(regular.face, italic.face));
        assert_eq!(italic.slant, 0.0);
        assert!(std::ptr::eq(faux.face, bold.face));
        assert_eq!(faux.slant, SLANT);
        assert_eq!(
            choose(Some("Serif"), Role::Body, 500, false).err().unwrap().to_string(),
            "the font family \"Serif\" has no weight 500 (it has 400, 700)"
        );
        let unknown = choose(Some("Poppins"), Role::Body, 400, false).err().unwrap();
        assert_eq!(unknown.to_string(), "no font family \"Poppins\"");
        assert!(unknown.hint().contains("\"Serif\""), "{}", unknown.hint());
        assert!(choose(Some("Monospace"), Role::Body, 700, false).is_err());
        assert!(std::ptr::eq(
            choose(Some("monospace"), Role::Body, 400, false).ok().unwrap().face,
            mono()
        ));
        set_fonts(vec![], Defaults::default());
        assert!(choose(Some("Serif"), Role::Body, 400, false).is_err());
    }

    #[test]
    fn the_body_font_is_the_default() {
        assert_eq!(
            set_fonts(
                vec![file(400, false, SERIF)],
                Defaults { body: Some("Serif".into()), ..Defaults::default() }
            ),
            Vec::<String>::new()
        );
        let default = choose(None, Role::Body, 400, false).ok().unwrap();
        assert!(std::ptr::eq(
            default.face,
            choose(Some("Serif"), Role::Body, 400, false).ok().unwrap().face
        ));
        assert!(std::ptr::eq(
            choose(Some(HOUSE), Role::Body, 400, false).ok().unwrap().face,
            house(false)
        ));
        set_fonts(vec![], Defaults::default());
        assert!(std::ptr::eq(
            choose(None, Role::Body, 400, false).ok().unwrap().face,
            house(false)
        ));
    }

    #[test]
    fn the_mono_font_takes_the_place_of_monospace() {
        assert_eq!(
            set_fonts(
                vec![file(400, false, SERIF)],
                Defaults { mono: Some("Serif".into()), ..Defaults::default() }
            ),
            Vec::<String>::new()
        );
        let serif = choose(Some("Serif"), Role::Body, 400, false).ok().unwrap().face;
        assert!(std::ptr::eq(
            choose(Some("Monospace"), Role::Body, 400, false).ok().unwrap().face,
            serif
        ));
        assert!(std::ptr::eq(code_face().ok().unwrap(), serif));
        set_fonts(vec![], Defaults::default());
        assert!(std::ptr::eq(code_face().ok().unwrap(), mono()));
    }

    /// With a project family for each role, no text that names no family, or the name
    /// "Monospace", reaches a built-in face.
    #[test]
    fn project_roles_never_reach_a_builtin_face() {
        let all = Defaults {
            body: Some("Serif".into()),
            heading: Some("Serif".into()),
            mono: Some("Serif".into()),
        };
        let files = vec![file(400, false, SERIF), file(700, false, SERIF_BOLD)];
        assert_eq!(set_fonts(files, all), Vec::<String>::new());
        let before = builtin_face_uses();
        for role in [Role::Body, Role::Heading, Role::Mono] {
            for font in [None, Some("Monospace")] {
                assert!(choose(font, role, 400, false).is_ok());
            }
            assert!(choose(None, role, 700, true).is_ok());
        }
        assert!(code_face().is_ok());
        assert_eq!(builtin_face_uses(), before);
        choose(Some(HOUSE), Role::Body, 400, false).ok().unwrap();
        assert_eq!(builtin_face_uses(), before + 1);
        set_fonts(vec![], Defaults::default());
    }

    #[test]
    fn a_heading_family_needs_the_bold_face() {
        let problems = set_fonts(
            vec![file(400, false, SERIF)],
            Defaults { heading: Some("Serif".into()), ..Defaults::default() },
        );
        assert_eq!(
            problems,
            vec![
                "headingFont: \"Serif\" has no upright face of weight 700, the weight that it needs"
            ]
        );
        set_fonts(vec![], Defaults::default());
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
            Defaults { body: Some("Missing".into()), ..Defaults::default() },
        );
        assert_eq!(problems.len(), 7, "{problems:#?}");
        assert!(problems[0].starts_with("\"a.ttf\" is not a font file"), "{}", problems[0]);
        assert!(problems[1].contains("WOFF 1"), "{}", problems[1]);
        assert!(problems[2].contains("WOFF2"), "{}", problems[2]);
        assert!(problems[3].contains("has two files"), "{}", problems[3]);
        assert!(problems[4].contains("built-in"), "{}", problems[4]);
        assert!(problems[5].contains("not from 1 to 1000"), "{}", problems[5]);
        assert_eq!(problems[6], "bodyFont: no font family \"Missing\"");
        let left_out = choose(Some("Serif"), Role::Body, 700, false).err().unwrap().to_string();
        assert!(
            left_out.contains("a file of it was left out: \"a.ttf\" is not a font"),
            "{left_out}"
        );
        // The body role keeps its family: a text of it is an error, not the house font.
        assert_eq!(choose(None, Role::Body, 400, false).err().unwrap().code(), "unknown-font");
        set_fonts(vec![], Defaults::default());
    }
}
