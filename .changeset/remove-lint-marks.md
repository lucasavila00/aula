---
"@beff/lonim": minor
"@beff/lonim-cli": minor
---

The lint marks are removed: `markExempt`, `markDimOk`, `markNode` and `markStrike`. They only switched off lint rules. The lint rules that needed them are removed too. They were style rules for one kind of video. A kit that wants such a rule checks the picture in a move and reports with `s.warn`.

`lonim lint` keeps only the rules that need no mark: `W-LINT-LATE`, `W-LINT-BRIEF`, `W-LINT-TINY-TEXT`, `W-LINT-OFF-FRAME`, `W-LINT-ARROW-CROSSES-TEXT`, `W-LINT-OVERLAP` and `W-LINT-COMPONENT`.

Migration:

- `mob.markExempt()`, `mob.markDimOk()`, `mob.markNode()`, `mob.markStrike()`: remove the call. There is no replacement.
- `W-LINT-SMALL`, `W-LINT-LOW`, `W-LINT-CROWDED`, `W-LINT-RAW-TEXT`, `W-LINT-LINE-CROSSES-TEXT`, `W-LINT-ARROW-THROUGH-BOX`, `W-LINT-GHOST`, `W-LINT-STRADDLE`, `W-LINT-DUPLICATE` and `W-LINT-LAYOUT` are removed. If your kit needs one of these rules, check the picture in a move and report with `s.warn`.
- `W-LINT-LONG-LABEL` and `W-LINT-ECHO` are removed. The example kit checks the same rules on the paragraph labels (`W-KIT-LONG-LABEL`, `W-KIT-LABEL-ECHO`).
- The WIT methods `mark-exempt`, `mark-dim-ok`, `mark-node` and `mark-strike` are removed. In Rust, `Flags`, `Mob::flags`, `Mob::mark_*`, `TextInfo::source`, `lonim_engine::theme::label` (use `lonim_core::text::text`) and the label rules of `lonim_engine::labels` (`words`, `echoes`) are removed.
