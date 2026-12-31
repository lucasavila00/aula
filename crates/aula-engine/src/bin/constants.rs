//! Prints the constants of the engine as JSON. The build of the TypeScript package
//! (packages/aula-engine/scripts/engine-build.ts) writes them as `src/generated/constants.ts`.

use aula_media::FileUse;
use aula_mobject::color::{BLACK, PURE_YELLOW, WHITE};
use aula_mobject::defaults::{self, DEFAULT_ARROW_TIP_LENGTH, DEFAULT_FONT_SIZE, MED_SMALL_BUFF};
use aula_mobject::{
    DL, DOWN, DR, FRAME_HEIGHT, FRAME_WIDTH, LEFT, NOTICE_BAND, ORIGIN, PIXEL_WIDTH, RIGHT, UL, UP,
    UR,
};
use aula_scene::binary::{FIXED_IN_FRAME, LOOP, PICTURE as LAYER_PICTURE, kind};
use aula_scene::sample::op;
use serde_json::json;

/// Directions, frame size and the engine's colours, and the numbers of the scene format.
fn constants() -> serde_json::Value {
    json!({
        "origin": ORIGIN,
        "up": UP,
        "down": DOWN,
        "left": LEFT,
        "right": RIGHT,
        "ul": UL,
        "ur": UR,
        "dl": DL,
        "dr": DR,
        "frameWidth": FRAME_WIDTH,
        "frameHeight": FRAME_HEIGHT,
        "noticeBand": NOTICE_BAND,
        "pixelWidth": PIXEL_WIDTH,
        "white": WHITE.to_hex(),
        "black": BLACK.to_hex(),
        "fps": aula_timing::FPS,
        "ops": {
            "clear": op::CLEAR,
            "fill": op::FILL,
            "stroke": op::STROKE,
            "picture": op::PICTURE,
            "area": op::AREA,
            "focus": op::FOCUS,
            "light": op::LIGHT,
            "clip": op::CLIP,
            "unclip": op::UNCLIP,
            "empty": op::EMPTY,
        },
        "opWords": {
            "clear": op::CLEAR_WORDS,
            "fill": op::FILL_WORDS,
            "stroke": op::STROKE_WORDS,
            "picture": op::PICTURE_WORDS,
            "area": op::AREA_WORDS,
            "focus": op::FOCUS_WORDS,
            "light": op::LIGHT_WORDS,
            "clip": op::CLIP_WORDS,
            "unclip": op::UNCLIP_WORDS,
            "empty": op::EMPTY_WORDS,
        },
        "kinds": {
            "hold": kind::HOLD,
            "transform": kind::TRANSFORM,
            "morph": kind::MORPH,
            "keys": kind::KEYS,
            "partial": kind::PARTIAL,
            "borderFill": kind::BORDER_FILL,
            "along": kind::ALONG,
        },
        "layers": {
            "fixedInFrame": FIXED_IN_FRAME,
            "picture": LAYER_PICTURE,
            "loop": LOOP,
        },
        "named": {
            "DEFAULT_FONT_SIZE": DEFAULT_FONT_SIZE,
            "DEFAULT_STROKE_WIDTH": defaults::DEFAULT_STROKE_WIDTH,
            "DEFAULT_DOT_RADIUS": defaults::DEFAULT_DOT_RADIUS,
            "DEFAULT_ARROW_TIP_LENGTH": DEFAULT_ARROW_TIP_LENGTH,
            "SMALL_BUFF": defaults::SMALL_BUFF,
            "MED_SMALL_BUFF": MED_SMALL_BUFF,
            "MED_LARGE_BUFF": defaults::MED_LARGE_BUFF,
            "LARGE_BUFF": defaults::LARGE_BUFF,
            "PURE_YELLOW": PURE_YELLOW.to_hex(),
            "FILE_USES": FileUse::ALL.map(|used| {
                json!({ "use": used.name(), "extensions": used.extensions() })
            }),
        },
    })
}

fn main() {
    println!("{}", constants());
}
