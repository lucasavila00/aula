//! The chrome of every video: the text constructor [`label`], and the [`Theme`] that a
//! workspace gives (its colours and sizes) for the chapter card and the docked chapter label.
//! The palette lives in the workspace's kit, not in the engine.
//!
//! Layout: the frame is 14.2 × 8 units. The docked chapter label is at the top-left.
//! Content stays in x ∈ [-6.8, 6.8], y ∈ [-3.5, 2.9]. Text sizes: 24–28 for key labels,
//! 18–21 for normal labels, 15–17 for annotations. Never use a size below 15.

use lonim_core::shapes::line;
use lonim_core::text::text;
use lonim_core::{Color, DOWN, Kind, LEFT, Mob, RIGHT, UL, UP};

/// The chrome a workspace's theme gives the engine: colours and text sizes of the title card,
/// the chapter card and the docked chapter label. The engine owns their layout.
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

/// Text in the house font, centred on the origin, that the label audits know as
/// written text (`Text` in @beff/lonim).
pub fn label(content: &str, size: f64, color: Color, bold: bool) -> Mob {
    let t = text(content, size, color, bold);
    if let Kind::Text(info) = &mut t.node_mut().kind {
        info.source = Some(content.to_string());
    }
    t
}

impl Theme {
    /// The big heading of a chapter: title, kicker above, accent rule below.
    pub fn chapter_card(&self, title: &str, kicker: &str) -> Mob {
        let big = label(title, self.heading_size, self.heading, true)
            .fit_width(12.5)
            .move_to(UP.map(|v| v * 0.2));
        big.mark_exempt();
        let tag = if kicker.is_empty() {
            Mob::group([])
        } else {
            label(kicker, self.kicker_size, self.accent, false)
                .next_to(&big, UP, 0.35)
                .mark_exempt()
        };
        let rule = line(LEFT.map(|v| v * 1.5), RIGHT.map(|v| v * 1.5))
            .set_stroke(self.accent, 3.0, 1.0)
            .next_to(&big, DOWN, 0.4);
        Mob::group([big, tag, rule])
    }

    /// The docked chapter label, top-left, with its number.
    pub fn docked_label(&self, title: &str, number: &str) -> Mob {
        let small =
            label(title, self.docked_size, self.docked, true).to_corner(UL, 0.35).mark_exempt();
        let tag = if number.is_empty() {
            Mob::group([])
        } else {
            label(number, self.number_size, self.accent, false)
                .next_to(&small, RIGHT, 0.3)
                .mark_exempt()
        };
        Mob::group([small, tag, Mob::group([])])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn theme() -> Theme {
        Theme {
            background: Color::hex("#0F1318"),
            heading: Color::hex("#ECE7DC"),
            accent: Color::hex("#E9B04A"),
            docked: Color::hex("#7E8A96"),
            heading_size: 52.0,
            kicker_size: 20.0,
            docked_size: 24.0,
            number_size: 16.0,
        }
    }

    // Positions measured from the Python kit (Manim).
    #[test]
    fn chapter_layout_matches_manim() {
        let card = theme().chapter_card("A bank in two columns", "01 / 01");
        let big = card.child(0);
        assert!((big.y() - 0.2).abs() < 1e-9);
        let tag = card.child(1);
        assert!((tag.y() - 0.921).abs() < 0.01, "kicker y {}", tag.y());
        let docked = theme().docked_label("A bank in two columns", "01 / 01");
        let small = docked.child(0);
        assert!((small.x() + 5.032).abs() < 0.02, "docked x {}", small.x());
        assert!((small.y() - 3.531).abs() < 0.01, "docked y {}", small.y());
        assert_eq!(small.text_info().unwrap().source.as_deref(), Some("A bank in two columns"));
    }
}
