//! The [`Theme`] that a project gives. The engine reads only its background, the colour of
//! the Lottie frame. The TypeScript standard library (`@beff/aula-std`) draws the chapter card
//! and the docked heading with the other values.

use aula_core::Color;

/// The theme of a project: colours and text sizes of the title card, the chapter card and the
/// docked heading. The standard library owns their layout.
#[derive(Clone, Copy, Debug)]
pub struct Theme {
    /// Frame background.
    pub background: Color,
    /// The big heading of the chapter card.
    pub heading: Color,
    /// The kicker and rule of the chapter card, and the docked chapter number.
    pub accent: Color,
    /// The docked chapter title.
    pub docked: Color,
    /// Font size of the big heading.
    pub heading_size: f64,
    /// Font size of the kicker above it.
    pub kicker_size: f64,
    /// Font size of the docked chapter title.
    pub docked_size: f64,
    /// Font size of the docked chapter number.
    pub number_size: f64,
}
