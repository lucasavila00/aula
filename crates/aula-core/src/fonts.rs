//! The font resolver: the one place where a text gets its face. Every text that the engine
//! shapes or measures (`m.Text` and the texts made of it, the text parts of `m.Tex`,
//! `m.Code`, `m.DecimalNumber`, the cards and the docked heading) asks [`choose`] for its
//! face, in this order:
//!
//! 1. the family that the text names (`font`);
//! 2. else the project's family for the role of the text ([`Role`]: body, heading or mono,
//!    the theme's `bodyFont`, `headingFont` and `monoFont`);
//! 3. else the built-in face of the role: the house font for body and heading, JetBrains
//!    Mono for mono.
//!
//! A text that gives no weight has the weight of its role (the theme's `bodyWeight`,
//! `headingWeight` and `monoWeight`: 400, 700 and 400 when the theme gives none).
//!
//! The built-in faces are private to this module: no other code can read them. A face of the
//! project never falls back to a built-in face: a character that it has no glyph for is
//! listed in [`crate::mobject::Mob::missing_glyphs`] (a warning of `aula check`). Only the
//! built-in faces draw the characters that they lack (IPA letters, Greek letters, arrows)
//! with the built-in fallback face, a subset of Noto Sans.
//!
//! The families:
//!
//! - `"Nunito Sans"`, the house font: a weight of 600 or more draws its semibold face, and a
//!   lighter weight its regular face, as Manim's weight names do.
//! - `"JetBrains Mono"`: the built-in monospace face, weight 400.
//! - `"Monospace"` is not a family but the name of the mono role: the theme's `monoFont`,
//!   else JetBrains Mono.
//! - A family of the project: one face for each file, with its weight and its style. A
//!   variable file (a `wght` axis) gives each weight of its axis, unless the project pins its
//!   weight. A text gets the face of its exact weight; a weight that the family does not have
//!   is an error.
//!
//! An italic text uses the italic face of its weight (an italic file, or the `ital` or
//! `slnt` axis of a variable file). A project family with no italic face is an error; an
//! oblique text ([`Slant::Oblique`]) asks for a faux italic, a shear of [`SLANT`] of the
//! upright face. The built-in families have no italic face, so their italic is the faux
//! italic.
//!
//! The project's faces are set before each run of a chapter ([`set_fonts`]) and cleared
//! after it, so a run depends only on its own project. Each set of fonts has an identity
//! ([`fonts_id`]); a text keeps the identity of the set it was made with, and a chapter
//! refuses a text of another set. The bytes of each file are kept for the life of the
//! program, once for each distinct file, as the vendored faces are.

use std::cell::RefCell;
use std::fmt;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::sync::{Mutex, OnceLock};

use rustybuzz::ttf_parser::Tag;
use rustybuzz::{Face, Variation};

/// The house font, the default family.
pub const HOUSE: &str = "Nunito Sans";
/// The name of the mono role (Manim's `font="Monospace"`).
pub const MONOSPACE: &str = "Monospace";
/// The built-in monospace family.
pub const MONOSPACE_FONT: &str = "JetBrains Mono";
/// The weight of a normal text (Manim's `NORMAL`, CSS's 400).
pub const NORMAL: u16 = 400;
/// The weight of Manim's `BOLD` (CSS's 700): the default weight of a heading.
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

#[cfg(test)]
thread_local! {
    /// In tests: true when a use of a built-in face must fail.
    static FORBIDDEN: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// Fails the test that forbids the built-in faces.
fn builtin_used(name: &str) {
    #[cfg(test)]
    assert!(!FORBIDDEN.with(std::cell::Cell::get), "a text reached the built-in face {name}");
    #[cfg(not(test))]
    let _ = name;
}

/// A face of the house font: the semibold face when `bold`.
fn house(bold: bool) -> &'static Face<'static> {
    builtin_used(HOUSE);
    static FACES: OnceLock<(Face<'static>, Face<'static>)> = OnceLock::new();
    let faces = FACES.get_or_init(|| {
        (
            Face::from_slice(REGULAR, 0).expect("Nunito Sans Regular"),
            Face::from_slice(SEMIBOLD, 0).expect("Nunito Sans SemiBold"),
        )
    });
    if bold { &faces.1 } else { &faces.0 }
}

/// The face for the characters that a built-in face lacks, in the weight of `bold`: a subset
/// of Noto Sans.
fn fallback(bold: bool) -> &'static Face<'static> {
    builtin_used("Noto Sans (fallback)");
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
    builtin_used(MONOSPACE_FONT);
    static FACE: OnceLock<Face<'static>> = OnceLock::new();
    FACE.get_or_init(|| Face::from_slice(MONO, 0).expect("JetBrains Mono Regular"))
}

/// A font file that a project gives: one face of a family, or the weights of a variable file.
#[derive(Clone, Debug)]
pub struct FontFile {
    /// The name of the family, as texts give it in `font`.
    pub family: String,
    /// The weight of the face: 1 to 1000 (400 is normal, 700 bold). None: 400 for a static
    /// file, every weight of the `wght` axis for a variable file.
    pub weight: Option<u16>,
    /// True for an italic face.
    pub italic: bool,
    /// The path of the file, for messages.
    pub path: String,
    /// The bytes of the file (TrueType or OpenType), or why the host could not read it.
    pub bytes: Result<Vec<u8>, String>,
}

/// A font file, read once: its bytes and its axes.
struct Kept {
    bytes: &'static [u8],
    /// The face with no variation.
    face: &'static Face<'static>,
    /// The range of the `wght` axis.
    wght: Option<(u16, u16)>,
    /// True when an `ital` axis reaches 1.
    ital: bool,
    /// The most slanted value of the `slnt` axis (a negative angle), if it has one.
    slnt: Option<f32>,
}

/// A face of a family of the project.
struct ProjectFace {
    family: String,
    /// The weights that the face gives, from the first to the last.
    weights: (u16, u16),
    /// True for an italic file.
    italic: bool,
    file: &'static Kept,
}

impl ProjectFace {
    /// True when the face gives `weight` in italic (`italic`) or upright.
    fn gives(&self, weight: u16, italic: bool) -> bool {
        let slants = if italic {
            self.italic || self.file.ital || self.file.slnt.is_some()
        } else {
            !self.italic
        };
        slants && (self.weights.0..=self.weights.1).contains(&weight)
    }
}

/// The family and the weight of a role.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct RoleFont {
    /// The family; none for the built-in face of the role.
    pub family: Option<String>,
    /// The weight of a text of the role that gives no weight.
    pub weight: u16,
}

/// The project's family and weight of each role.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Defaults {
    /// The theme's `bodyFont` and `bodyWeight`.
    pub body: RoleFont,
    /// The theme's `headingFont` and `headingWeight`.
    pub heading: RoleFont,
    /// The theme's `monoFont` and `monoWeight`.
    pub mono: RoleFont,
}

impl Default for Defaults {
    fn default() -> Self {
        Defaults {
            body: RoleFont { family: None, weight: NORMAL },
            heading: RoleFont { family: None, weight: BOLD },
            mono: RoleFont { family: None, weight: NORMAL },
        }
    }
}

/// The fonts of the project that runs.
#[derive(Default)]
struct Fonts {
    faces: Vec<ProjectFace>,
    defaults: Defaults,
    /// The problem of each file that was left out, by its family.
    broken: Vec<(String, String)>,
    /// The identity of the set: 0 for no project fonts.
    id: u64,
}

thread_local! {
    static FONTS: RefCell<Fonts> = RefCell::new(Fonts::default());
}

/// The identity of the fonts that are set now: 0 when the project gives no fonts and no
/// role font or weight of its own (the fonts outside a run).
pub fn fonts_id() -> u64 {
    FONTS.with(|f| f.borrow().id)
}

/// The role of a text: which project family and weight it gets when it names none.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Role {
    /// Every text but the headings and code: the theme's `bodyFont`, else the house font.
    #[default]
    Body,
    /// The cards and the docked heading: the theme's `headingFont`, else the house font.
    Heading,
    /// `m.Code` and the name `"Monospace"`: the theme's `monoFont`, else JetBrains Mono.
    Mono,
}

/// The slant of a text.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Slant {
    /// Upright.
    #[default]
    Upright,
    /// The italic face of the family: an error when a project family has none.
    Italic,
    /// A faux italic: the upright face, sheared by [`SLANT`].
    Oblique,
}

/// The face of the font file `bytes`, kept for the life of the program: the same bytes give
/// the same file.
fn keep(bytes: Vec<u8>) -> Result<&'static Kept, String> {
    static KEPT: Mutex<Vec<&'static Kept>> = Mutex::new(Vec::new());
    let mut kept = KEPT.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(file) = kept.iter().find(|k| k.bytes == &bytes[..]) {
        return Ok(file);
    }
    sfnt(&bytes)?;
    // Parse a copy first: a file that is not a font is not kept.
    if Face::from_slice(&bytes, 0).is_none() {
        return Err("is not a font file that aula can read".to_string());
    }
    let bytes: &'static [u8] = Box::leak(bytes.into_boxed_slice());
    let face = Face::from_slice(bytes, 0).ok_or_else(|| "is not a font file".to_string())?;
    let axis =
        |tag: &[u8; 4]| face.variation_axes().into_iter().find(|a| a.tag == Tag::from_bytes(tag));
    let weight = |v: f32| v.round().clamp(1.0, 1000.0) as u16;
    let wght = axis(b"wght").map(|a| (weight(a.min_value), weight(a.max_value)));
    let ital = axis(b"ital").is_some_and(|a| a.max_value >= 1.0);
    let slnt = axis(b"slnt").filter(|a| a.min_value < 0.0).map(|a| a.min_value);
    let face: &'static Face<'static> = Box::leak(Box::new(face));
    let file: &'static Kept = Box::leak(Box::new(Kept { bytes, face, wght, ital, slnt }));
    kept.push(file);
    Ok(file)
}

/// The face of `file` at `weight`, with its italic axis set when `italic`: the variations
/// that this asks for. Kept for the life of the program.
fn instance(file: &'static Kept, weight: u16, italic: bool) -> &'static Face<'static> {
    let mut variations = Vec::new();
    if file.wght.is_some() {
        variations.push(Variation { tag: Tag::from_bytes(b"wght"), value: f32::from(weight) });
    }
    if italic && file.ital {
        variations.push(Variation { tag: Tag::from_bytes(b"ital"), value: 1.0 });
    } else if let (true, Some(slnt)) = (italic, file.slnt) {
        variations.push(Variation { tag: Tag::from_bytes(b"slnt"), value: slnt });
    }
    if variations.is_empty() {
        return file.face;
    }
    type Instances = Vec<((usize, u16, bool), &'static Face<'static>)>;
    static MADE: Mutex<Instances> = Mutex::new(Vec::new());
    let key = (file.bytes.as_ptr() as usize, weight, italic);
    let mut made = MADE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((_, face)) = made.iter().find(|(k, _)| *k == key) {
        return face;
    }
    let mut face = file.face.clone();
    face.set_variations(&variations);
    let face: &'static Face<'static> = Box::leak(Box::new(face));
    made.push((key, face));
    face
}

/// The problem of a file that is not a TrueType or OpenType font, by its first bytes.
pub fn sfnt(bytes: &[u8]) -> Result<(), String> {
    match bytes.get(..4) {
        Some([0, 1, 0, 0] | b"OTTO" | b"true") => Ok(()),
        Some(b"wOF2" | b"wOFF") => Err(
            "is a WOFF file: aula reads TTF and OTF files; convert it to TTF or OTF (or download the TTF file of the font)"
                .to_string(),
        ),
        Some(b"ttcf") => {
            Err("is a font collection (TTC): give one TTF or OTF file for each face".to_string())
        }
        _ => Err("is not a font file: aula reads TTF and OTF files".to_string()),
    }
}

/// True when `name` names the family `builtin` (case is not significant).
fn is(name: &str, builtin: &str) -> bool {
    name.eq_ignore_ascii_case(builtin)
}

/// True when `name` is a built-in family or the name of the mono role.
fn builtin(name: &str) -> bool {
    is(name, HOUSE) || is(name, MONOSPACE) || is(name, MONOSPACE_FONT)
}

/// Sets the fonts of the project that runs: its font files and the family and weight of each
/// role. It replaces the fonts set before. Each problem is a message that starts with the
/// path of its file, or with the theme field; a file with a problem is left out. A role that
/// cannot give its own texts a face (no such family, or no face of the role's weight) is a
/// problem too. The role keeps that family, so a text of the role is an error: no text falls
/// back to a built-in face.
pub fn set_fonts(files: Vec<FontFile>, defaults: Defaults) -> Vec<String> {
    let mut hasher = DefaultHasher::new();
    defaults.hash(&mut hasher);
    let mut problems = Vec::new();
    let mut faces: Vec<ProjectFace> = Vec::new();
    let mut broken: Vec<(String, String)> = Vec::new();
    let any = !files.is_empty();
    for file in files {
        let FontFile { family, weight, italic, path, bytes } = file;
        (&family, weight, italic, &path, &bytes).hash(&mut hasher);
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
        if let Some(w) = weight.filter(|w| !(1..=1000).contains(w)) {
            problems.push(format!("{at}: the weight {w} is not from 1 to 1000"));
            continue;
        }
        let file = match bytes.and_then(keep) {
            Ok(file) => file,
            Err(problem) => {
                broken.push((family, format!("{at} {problem}")));
                problems.push(format!("{at} {problem}"));
                continue;
            }
        };
        let weights = match (weight, file.wght) {
            (Some(w), Some((lo, hi))) if !(lo..=hi).contains(&w) => {
                problems.push(format!(
                    "{at}: the weight {w} is not on the weight axis of the file ({lo} to {hi})"
                ));
                continue;
            }
            (Some(w), _) => (w, w),
            (None, Some(range)) => range,
            (None, None) => (NORMAL, NORMAL),
        };
        if let Some(same) = faces.iter().find(|f| {
            f.family.eq_ignore_ascii_case(&family)
                && f.italic == italic
                && f.weights.0 <= weights.1
                && weights.0 <= f.weights.1
        }) {
            problems.push(format!(
                "{at}: {family:?} has two {}files for the weight {}: keep one",
                if same.italic { "italic " } else { "" },
                weights.0.max(same.weights.0)
            ));
            continue;
        }
        faces.push(ProjectFace { family, weights, italic, file });
    }
    let id = if any || defaults != Defaults::default() { hasher.finish() | 1 } else { 0 };
    FONTS.with(|f| *f.borrow_mut() = Fonts { faces, defaults, broken, id });
    // Each role gives its own texts a face; a role whose family has a problem keeps the
    // family, so its texts are errors and never fall back to a built-in face.
    for (label, role) in [("body", Role::Body), ("heading", Role::Heading), ("mono", Role::Mono)] {
        if let Err(e) = choose(None, role, None, Slant::Upright) {
            problems.push(format!("{label}Font: {e}"));
        }
    }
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
    /// The family has no face of this weight and slant.
    Face {
        /// The family.
        family: String,
        /// The weight that the text asks for.
        weight: u16,
        /// True when the text asks for the italic face.
        italic: bool,
        /// The weights of the upright faces of the family.
        upright: Vec<String>,
        /// The weights of the italic faces of the family.
        italics: Vec<String>,
        /// The problems of the files of this family that were left out.
        broken: Vec<String>,
    },
}

impl fmt::Display for FontError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let list = |w: &[String]| if w.is_empty() { "none".to_string() } else { w.join(", ") };
        let broken = match self {
            FontError::Family { name, broken, .. } => {
                write!(f, "no font family {name:?}")?;
                broken
            }
            FontError::Face { family, weight, italic, upright, italics, broken } => {
                write!(
                    f,
                    "the font family {family:?} has no {}face of weight {weight} (upright: {}; italic: {})",
                    if *italic { "italic " } else { "" },
                    list(upright),
                    list(italics)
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
            FontError::Face { family, italic: true, .. } => format!(
                "give the italic file of {family:?} to defineProject({{ fonts }}), or use the slant OBLIQUE for a slanted copy of the upright face"
            ),
            FontError::Face { family, .. } => format!(
                "use a weight that {family:?} has, or give the file of this weight to defineProject({{ fonts }})"
            ),
        }
    }
    /// The stable code of the error.
    pub fn code(&self) -> &'static str {
        match self {
            FontError::Family { .. } => "unknown-font",
            FontError::Face { italic: true, .. } => "missing-font-italic",
            FontError::Face { .. } => "missing-font-weight",
        }
    }
}

/// The face of a text: its glyphs, the shear of a faux italic, and for a built-in face the
/// face that draws the characters it lacks. Only [`choose`] makes one.
#[derive(Clone, Copy)]
pub struct Chosen {
    face: &'static Face<'static>,
    slant: f64,
    fallback: Option<&'static Face<'static>>,
}

impl Chosen {
    /// The face that draws the glyphs.
    pub(crate) fn face(&self) -> &'static Face<'static> {
        self.face
    }
    /// The tangent of the shear of a faux italic; 0 for none.
    pub(crate) fn slant(&self) -> f64 {
        self.slant
    }
    /// The face for the characters that [`Chosen::face`] lacks: only for a built-in face.
    pub(crate) fn fallback(&self) -> Option<&'static Face<'static>> {
        self.fallback
    }
}

/// The face of a text of `role` that names `font` (none: the family of its role), for
/// `weight` (none: the weight of its role) and `slant`: the resolver (see the module).
pub fn choose(
    font: Option<&str>,
    role: Role,
    weight: Option<u16>,
    slant: Slant,
) -> Result<Chosen, FontError> {
    FONTS.with(|fonts| {
        let fonts = fonts.borrow();
        let of = |r: Role| match r {
            Role::Body => &fonts.defaults.body,
            Role::Heading => &fonts.defaults.heading,
            Role::Mono => &fonts.defaults.mono,
        };
        // A text that names `"Monospace"` and no weight has the weight of the mono role.
        let named_mono = font.is_some_and(|n| is(n, MONOSPACE));
        let weight = weight.unwrap_or(of(if named_mono { Role::Mono } else { role }).weight);
        // The name `"Monospace"`, as a text's font or as a role's family, is the mono role.
        let mut name = font.map(str::to_string).or_else(|| of(role).family.clone());
        if name.as_deref().is_some_and(|n| is(n, MONOSPACE)) {
            name = of(Role::Mono).family.clone().filter(|n| !is(n, MONOSPACE));
            if name.is_none() {
                name = Some(MONOSPACE_FONT.to_string());
            }
        }
        let name = name
            .unwrap_or_else(|| if role == Role::Mono { MONOSPACE_FONT } else { HOUSE }.to_string());
        let faux = if slant == Slant::Upright { 0.0 } else { SLANT };
        if is(&name, HOUSE) {
            let bold = weight >= HOUSE_SEMIBOLD;
            return Ok(Chosen { face: house(bold), slant: faux, fallback: Some(fallback(bold)) });
        }
        if is(&name, MONOSPACE_FONT) {
            if weight != NORMAL {
                return Err(FontError::Face {
                    family: MONOSPACE_FONT.to_string(),
                    weight,
                    italic: false,
                    upright: vec![NORMAL.to_string()],
                    italics: vec![],
                    broken: vec![],
                });
            }
            return Ok(Chosen { face: mono(), slant: faux, fallback: Some(fallback(false)) });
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
            let mut known = vec![HOUSE.to_string(), MONOSPACE_FONT.to_string()];
            for f in &fonts.faces {
                if !known.contains(&f.family) {
                    known.push(f.family.clone());
                }
            }
            return Err(FontError::Family { name, known, broken });
        }
        let italic = slant == Slant::Italic;
        // An italic file first, then the italic axis of an upright file.
        let found = family
            .iter()
            .find(|f| f.gives(weight, italic) && f.italic == italic)
            .or_else(|| family.iter().find(|f| f.gives(weight, italic)));
        if let Some(f) = found {
            let face = instance(f.file, weight, italic && !f.italic);
            let slant = if slant == Slant::Oblique { SLANT } else { 0.0 };
            return Ok(Chosen { face, slant, fallback: None });
        }
        let weights = |italic: bool| {
            let mut w: Vec<(u16, u16)> =
                family.iter().filter(|f| f.italic == italic).map(|f| f.weights).collect();
            w.sort_unstable();
            w.iter()
                .map(|&(a, b)| if a == b { a.to_string() } else { format!("{a} to {b}") })
                .collect()
        };
        Err(FontError::Face {
            family: family[0].family.clone(),
            weight,
            italic,
            upright: weights(false),
            italics: weights(true),
            broken,
        })
    })
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub(crate) static SERIF: &[u8] =
        include_bytes!("../../../examples/project-fonts/fonts/NotoSerif-Regular.ttf");
    /// Noto Serif Bold at 2048 units per em (the other faces have 1000).
    pub(crate) static SERIF_BOLD: &[u8] =
        include_bytes!("../../../examples/project-fonts/fonts/NotoSerif-Bold.ttf");
    pub(crate) static SERIF_ITALIC: &[u8] =
        include_bytes!("../../../examples/project-fonts/fonts/NotoSerif-Italic.ttf");
    pub(crate) static SANS_MONO: &[u8] =
        include_bytes!("../../../examples/project-fonts/fonts/NotoSansMono-Regular.ttf");
    /// JetBrains Mono, the variable file (a `wght` axis from 100 to 800), printable ASCII.
    static VARIABLE: &[u8] = include_bytes!("../fonts/test/JetBrainsMono-Variable-subset.ttf");

    pub(crate) fn file(family: &str, weight: Option<u16>, italic: bool, bytes: &[u8]) -> FontFile {
        FontFile {
            family: family.into(),
            weight,
            italic,
            path: format!("fonts/{family}.ttf"),
            bytes: Ok(bytes.to_vec()),
        }
    }

    fn serif(weight: u16, italic: bool, bytes: &[u8]) -> FontFile {
        file("Serif", Some(weight), italic, bytes)
    }

    /// Sets the fonts of the example project: Serif for body and heading, Mono for mono.
    pub(crate) fn example_fonts() -> Vec<String> {
        let role = |family: &str, weight| RoleFont { family: Some(family.into()), weight };
        set_fonts(
            vec![
                serif(400, false, SERIF),
                serif(700, false, SERIF_BOLD),
                serif(400, true, SERIF_ITALIC),
                file("Mono", None, false, SANS_MONO),
            ],
            Defaults {
                body: role("Serif", NORMAL),
                heading: role("Serif", BOLD),
                mono: role("Mono", NORMAL),
            },
        )
    }

    /// Runs `f` with the built-in faces forbidden: a use of one fails the test.
    pub(crate) fn without_builtin_faces<T>(f: impl FnOnce() -> T) -> T {
        FORBIDDEN.with(|x| x.set(true));
        let out = std::panic::catch_unwind(std::panic::AssertUnwindSafe(f));
        FORBIDDEN.with(|x| x.set(false));
        out.unwrap_or_else(|e| std::panic::resume_unwind(e))
    }

    fn upright(font: &str, weight: u16) -> Result<Chosen, FontError> {
        choose(Some(font), Role::Body, Some(weight), Slant::Upright)
    }

    #[test]
    fn faces_by_family_weight_and_slant() {
        let problems = set_fonts(
            vec![
                serif(400, false, SERIF),
                serif(700, false, SERIF_BOLD),
                serif(400, true, SERIF_ITALIC),
            ],
            Defaults::default(),
        );
        assert_eq!(problems, Vec::<String>::new());
        let regular = upright("serif", 400).ok().unwrap();
        let bold = upright("Serif", 700).ok().unwrap();
        let italic = choose(Some("Serif"), Role::Body, Some(400), Slant::Italic).ok().unwrap();
        let oblique = choose(Some("Serif"), Role::Body, Some(700), Slant::Oblique).ok().unwrap();
        assert!(!std::ptr::eq(regular.face, bold.face));
        assert!(!std::ptr::eq(regular.face, italic.face));
        assert_eq!(italic.slant, 0.0);
        assert!(std::ptr::eq(oblique.face, bold.face));
        assert_eq!(oblique.slant, SLANT);
        assert!(regular.fallback.is_none());
        assert_eq!(
            upright("Serif", 500).err().unwrap().to_string(),
            "the font family \"Serif\" has no face of weight 500 (upright: 400, 700; italic: 400)"
        );
        // A missing italic face is an error, not a faux italic.
        let no_italic = choose(Some("Serif"), Role::Body, Some(700), Slant::Italic).err().unwrap();
        assert_eq!(no_italic.code(), "missing-font-italic");
        assert_eq!(
            no_italic.to_string(),
            "the font family \"Serif\" has no italic face of weight 700 (upright: 400, 700; italic: 400)"
        );
        assert!(no_italic.hint().contains("OBLIQUE"), "{}", no_italic.hint());
        let unknown = upright("Poppins", 400).err().unwrap();
        assert_eq!(unknown.to_string(), "no font family \"Poppins\"");
        assert!(unknown.hint().contains("\"Serif\""), "{}", unknown.hint());
        assert!(upright("Monospace", 700).is_err());
        assert!(std::ptr::eq(upright("monospace", 400).ok().unwrap().face, mono()));
        set_fonts(vec![], Defaults::default());
        assert!(upright("Serif", 400).is_err());
    }

    #[test]
    fn an_italic_file_alone_is_not_an_upright_face() {
        set_fonts(vec![serif(400, true, SERIF_ITALIC)], Defaults::default());
        assert_eq!(
            upright("Serif", 400).err().unwrap().to_string(),
            "the font family \"Serif\" has no face of weight 400 (upright: none; italic: 400)"
        );
        set_fonts(vec![], Defaults::default());
    }

    #[test]
    fn the_body_font_is_the_default() {
        let body = RoleFont { family: Some("Serif".into()), weight: NORMAL };
        assert_eq!(
            set_fonts(vec![serif(400, false, SERIF)], Defaults { body, ..Defaults::default() }),
            Vec::<String>::new()
        );
        let default = choose(None, Role::Body, None, Slant::Upright).ok().unwrap();
        assert!(std::ptr::eq(default.face, upright("Serif", 400).ok().unwrap().face));
        assert!(std::ptr::eq(upright(HOUSE, 400).ok().unwrap().face, house(false)));
        set_fonts(vec![], Defaults::default());
        assert!(std::ptr::eq(
            choose(None, Role::Body, None, Slant::Upright).ok().unwrap().face,
            house(false)
        ));
    }

    #[test]
    fn the_mono_font_takes_the_place_of_monospace_and_a_named_font_wins() {
        let mono_role = RoleFont { family: Some("Serif".into()), weight: NORMAL };
        assert_eq!(
            set_fonts(
                vec![serif(400, false, SERIF)],
                Defaults { mono: mono_role, ..Defaults::default() }
            ),
            Vec::<String>::new()
        );
        let serif = upright("Serif", 400).ok().unwrap().face;
        assert!(std::ptr::eq(upright("Monospace", 400).ok().unwrap().face, serif));
        let code = choose(None, Role::Mono, None, Slant::Upright).ok().unwrap().face;
        assert!(std::ptr::eq(code, serif));
        // A family that the text names wins over its role: JetBrains Mono is a family.
        assert!(std::ptr::eq(upright(MONOSPACE_FONT, 400).ok().unwrap().face, mono()));
        assert!(std::ptr::eq(
            choose(Some(HOUSE), Role::Mono, Some(400), Slant::Upright).ok().unwrap().face,
            house(false)
        ));
        set_fonts(vec![], Defaults::default());
        assert!(std::ptr::eq(
            choose(None, Role::Mono, None, Slant::Upright).ok().unwrap().face,
            mono()
        ));
    }

    #[test]
    fn a_role_is_a_family_and_a_weight() {
        let heading = RoleFont { family: Some("Serif".into()), weight: 400 };
        let files = vec![serif(400, false, SERIF)];
        assert_eq!(
            set_fonts(files.clone(), Defaults { heading, ..Defaults::default() }),
            Vec::<String>::new()
        );
        let card = choose(None, Role::Heading, None, Slant::Upright).ok().unwrap().face;
        assert!(std::ptr::eq(card, upright("Serif", 400).ok().unwrap().face));
        let bold = RoleFont { family: Some("Serif".into()), weight: BOLD };
        assert_eq!(
            set_fonts(files, Defaults { heading: bold, ..Defaults::default() }),
            vec![
                "headingFont: the font family \"Serif\" has no face of weight 700 (upright: 400; italic: none)"
            ]
        );
        // The role keeps its family: its texts are errors, not the house font.
        assert!(choose(None, Role::Heading, None, Slant::Upright).is_err());
        let mono_heading = RoleFont { family: Some(MONOSPACE.into()), weight: BOLD };
        assert_eq!(
            set_fonts(vec![], Defaults { heading: mono_heading, ..Defaults::default() }),
            vec![
                "headingFont: the font family \"JetBrains Mono\" has no face of weight 700 (upright: 400; italic: none)"
            ]
        );
        set_fonts(vec![], Defaults::default());
    }

    /// With a project family for each role, no text of any role, weight or slant that the
    /// family has reaches a built-in face.
    #[test]
    fn project_roles_never_reach_a_builtin_face() {
        assert_eq!(example_fonts(), Vec::<String>::new());
        without_builtin_faces(|| {
            for role in [Role::Body, Role::Heading, Role::Mono] {
                for font in [None, Some("Monospace")] {
                    assert!(choose(font, role, None, Slant::Upright).is_ok());
                }
                assert!(choose(None, role, None, Slant::Oblique).is_ok());
            }
            assert!(choose(None, Role::Body, None, Slant::Italic).is_ok());
            assert!(choose(None, Role::Body, Some(BOLD), Slant::Upright).is_ok());
        });
        let reached = std::panic::catch_unwind(|| {
            without_builtin_faces(|| choose(Some(HOUSE), Role::Body, None, Slant::Upright).is_ok())
        });
        assert!(reached.is_err());
        set_fonts(vec![], Defaults::default());
    }

    #[test]
    fn a_variable_file_gives_each_weight_of_its_axis() {
        assert_eq!(
            set_fonts(vec![file("Var", None, false, VARIABLE)], Defaults::default()),
            Vec::<String>::new()
        );
        let at = |w| upright("Var", w).ok().unwrap().face;
        let ink = |face: &Face<'_>| {
            let mut outline = Area(0.0, (0.0, 0.0));
            face.outline_glyph(face.glyph_index('l').unwrap(), &mut outline);
            outline.0.abs()
        };
        // A bold l has more ink than a regular l, and a regular l more than a thin one.
        assert!(ink(at(700)) > ink(at(400)) * 1.2, "{} {}", ink(at(700)), ink(at(400)));
        assert!(ink(at(400)) > ink(at(100)) * 1.2);
        assert!(std::ptr::eq(at(700), at(700)));
        assert_eq!(
            upright("Var", 900).err().unwrap().to_string(),
            "the font family \"Var\" has no face of weight 900 (upright: 100 to 800; italic: none)"
        );
        // A pinned weight gives that weight only.
        assert_eq!(
            set_fonts(vec![file("Var", Some(600), false, VARIABLE)], Defaults::default()),
            Vec::<String>::new()
        );
        assert!(upright("Var", 400).is_err());
        assert_eq!(
            set_fonts(vec![file("Var", Some(900), false, VARIABLE)], Defaults::default()),
            vec![
                "\"fonts/Var.ttf\": the weight 900 is not on the weight axis of the file (100 to 800)"
            ]
        );
        set_fonts(vec![], Defaults::default());
    }

    /// The area of an outline (the shoelace sum of the ends of its segments), and its pen.
    struct Area(f32, (f32, f32));

    impl rustybuzz::ttf_parser::OutlineBuilder for Area {
        fn move_to(&mut self, x: f32, y: f32) {
            self.1 = (x, y);
        }
        fn line_to(&mut self, x: f32, y: f32) {
            let (a, b) = self.1;
            self.0 += (a * y - x * b) / 2.0;
            self.1 = (x, y);
        }
        fn quad_to(&mut self, _: f32, _: f32, x: f32, y: f32) {
            self.line_to(x, y);
        }
        fn curve_to(&mut self, _: f32, _: f32, _: f32, _: f32, x: f32, y: f32) {
            self.line_to(x, y);
        }
        fn close(&mut self) {}
    }

    #[test]
    fn bad_files_are_named() {
        let at = |path: &str, f: FontFile| FontFile { path: path.into(), ..f };
        let cut = &SERIF[..SERIF.len() / 3];
        let problems = set_fonts(
            vec![
                at("a.ttf", serif(400, false, b"not a font at all")),
                at("b.woff", serif(400, false, b"wOFF\0\0\0\0")),
                at("c.woff2", serif(400, false, b"wOF2\0\0\0\0")),
                serif(400, false, SERIF),
                at("d.ttf", serif(400, false, SERIF)),
                FontFile { family: "Monospace".into(), ..serif(400, false, SERIF) },
                at("e.ttf", serif(0, false, SERIF)),
                FontFile {
                    bytes: Err("was not found".into()),
                    ..at("f.ttf", serif(700, false, SERIF))
                },
                at("g.ttf", serif(500, false, cut)),
            ],
            Defaults {
                body: RoleFont { family: Some("Missing".into()), weight: NORMAL },
                ..Defaults::default()
            },
        );
        assert_eq!(problems.len(), 9, "{problems:#?}");
        assert!(problems[0].starts_with("\"a.ttf\" is not a font file"), "{}", problems[0]);
        assert!(problems[1].contains("convert it to TTF or OTF"), "{}", problems[1]);
        assert!(problems[2].contains("convert it to TTF or OTF"), "{}", problems[2]);
        assert!(problems[3].contains("has two files"), "{}", problems[3]);
        assert!(problems[4].contains("built-in"), "{}", problems[4]);
        assert!(problems[5].contains("not from 1 to 1000"), "{}", problems[5]);
        assert_eq!(problems[6], "\"f.ttf\" was not found");
        assert!(problems[7].starts_with("\"g.ttf\" is not a font file"), "{}", problems[7]);
        assert_eq!(problems[8], "bodyFont: no font family \"Missing\"");
        let left_out = upright("Serif", 700).err().unwrap().to_string();
        assert!(
            left_out.contains("a file of it was left out: \"a.ttf\" is not a font"),
            "{left_out}"
        );
        assert!(left_out.contains("\"f.ttf\" was not found"), "{left_out}");
        // The body role keeps its family: a text of it is an error, not the house font.
        assert_eq!(
            choose(None, Role::Body, None, Slant::Upright).err().unwrap().code(),
            "unknown-font"
        );
        set_fonts(vec![], Defaults::default());
    }

    /// Cut and damaged copies of a font file give a problem or a face, never a panic.
    #[test]
    fn damaged_files_never_stop_the_engine() {
        let mut files = Vec::new();
        for cut in (0..SERIF.len()).step_by(997) {
            files.push(serif(400, false, &SERIF[..cut]));
        }
        for at in (12..SERIF.len()).step_by(211) {
            let mut bytes = SERIF.to_vec();
            bytes[at] ^= 0xA5;
            files.push(serif(400, false, &bytes));
        }
        for f in files {
            let ran = std::panic::catch_unwind(|| {
                set_fonts(vec![f], Defaults::default());
                if let Ok(c) = upright("Serif", 400) {
                    let mut b = rustybuzz::UnicodeBuffer::new();
                    b.push_str("Hamburg 0123");
                    rustybuzz::shape(c.face, &[], b);
                }
            });
            assert!(ran.is_ok(), "a damaged file stopped the engine");
        }
        set_fonts(vec![], Defaults::default());
    }

    #[test]
    fn the_set_of_fonts_has_an_identity() {
        set_fonts(vec![], Defaults::default());
        assert_eq!(fonts_id(), 0);
        assert_eq!(example_fonts(), Vec::<String>::new());
        let a = fonts_id();
        assert_ne!(a, 0);
        assert_eq!(example_fonts(), Vec::<String>::new());
        assert_eq!(fonts_id(), a);
        set_fonts(vec![], Defaults::default());
        assert_eq!(fonts_id(), 0);
    }
}
