//! The layers of a frame, in their order (ADR 71): [`World`] writes the commands of the world with its
//! effects, of the zoomed display and of the fade at the end, and then [`Screen`] those of screen space.
//!
//! An effect changes what is drawn before it. It is a method of [`World`], and [`World::screen`] takes
//! the world away, so no effect can come after an object in screen space.
//! [`Sampler::frame`](crate::Sampler::frame) adds no command of its own. A slide adds its band and its
//! text after the frame.

use aula_mobject::camera_effect::CameraEffect;
use aula_mobject::geometry::{Affine, IDENTITY, compose};

use crate::binary::{LayerRef, SceneView};
use crate::sample::{
    Out, append_sheet, commands_of, effect, end_fade_at, op, push_transform, zoomed_at,
};
use crate::scene::Space;

/// The layers that show at one time.
#[derive(Clone, Copy)]
pub(crate) struct Shown<'a> {
    pub(crate) scene: SceneView<'a>,
    /// The time.
    pub(crate) t: f64,
    /// The places of the layers in the scene, from bottom to top.
    pub(crate) ids: &'a [u32],
}

impl<'a> Shown<'a> {
    fn layers(self) -> impl Iterator<Item = LayerRef> + 'a {
        self.ids.iter().map(move |&id| self.scene.layer(id as usize))
    }

    /// The layers that draw an object: not the areas of the light and of the focus.
    fn objects(self) -> impl Iterator<Item = LayerRef> + 'a {
        self.layers().filter(|layer| layer.effect().is_none())
    }
}

/// The world, while its commands are written.
pub(crate) struct World<'a> {
    out: Out<'a>,
    shown: Shown<'a>,
    /// The camera frame, then the ambient motion.
    view: Affine,
}

impl<'a> World<'a> {
    /// The world of `shown` in the view `view`, on the background.
    pub(crate) fn new(out: Out<'a>, shown: Shown<'a>, view: Affine) -> World<'a> {
        out.commands.push(op::CLEAR);
        out.commands.extend(shown.scene.background().map(f32::to_bits));
        World { out, shown, view }
    }

    /// The objects of the world.
    pub(crate) fn objects(&mut self) {
        self.objects_in(self.view, 1.0);
    }

    fn objects_in(&mut self, view: Affine, opacity: f64) {
        let Shown { scene, t, .. } = self.shown;
        for layer in self.shown.objects().filter(|layer| layer.space() == Space::World) {
            commands_of(&scene, &layer, t, (view, opacity), &mut self.out);
        }
    }

    /// The effect `kind` of the camera on what is drawn so far. The space of an area says where it is.
    pub(crate) fn effect(&mut self, kind: CameraEffect) {
        let Shown { scene, t, .. } = self.shown;
        let world = self.view;
        let areas = self.shown.layers().filter(|layer| layer.effect() == Some(kind)).map(|layer| {
            let view = if layer.space() == Space::Screen { IDENTITY } else { world };
            (layer, view)
        });
        effect(&scene, kind, areas, t, &mut self.out);
    }

    /// The zoomed display, with the world a second time in it, and its other members.
    pub(crate) fn zoomed_display(&mut self) {
        let Shown { scene, t, .. } = self.shown;
        for layer in self.shown.objects() {
            let space = layer.space();
            if !matches!(space, Space::ZoomedMember | Space::ZoomedDisplay) {
                continue;
            }
            commands_of(&scene, &layer, t, (self.view, 1.0), &mut self.out);
            if space == Space::ZoomedMember {
                continue;
            }
            let Some(zoomed) = zoomed_at(&scene, &layer, t, &mut self.out) else { continue };
            self.out.commands.extend([op::CLIP, zoomed.path[0], zoomed.path[1]]);
            push_transform(self.out.commands, compose(self.view, zoomed.outline));
            self.objects_in(compose(self.view, zoomed.place), zoomed.opacity);
            self.out.commands.push(op::UNCLIP);
        }
    }

    /// The fade at the end of the chapter: the colour of the background over all that is drawn so far.
    pub(crate) fn end_fade(&mut self) {
        let Shown { scene, t, .. } = self.shown;
        let fade = end_fade_at(&scene, t);
        if fade > 0.0 {
            // The sheet goes past the frame: a canvas can show a part of a pixel outside it.
            let (w, h) = (f64::from(scene.width()), f64::from(scene.height()));
            let Out { commands, geometry, .. } = &mut self.out;
            append_sheet(commands, geometry, [-w, -h], [2.0 * w, 2.0 * h], fade);
        }
    }

    /// Screen space, above the world: the world is complete.
    pub(crate) fn screen(self) -> Screen<'a> {
        Screen { out: self.out, shown: self.shown }
    }
}

/// Screen space, while its commands are written: no camera, no ambient motion and no effect.
pub(crate) struct Screen<'a> {
    out: Out<'a>,
    shown: Shown<'a>,
}

impl<'a> Screen<'a> {
    /// Screen space of `shown` on a transparent frame: a clip shows in place of the world.
    pub(crate) fn over_clip(out: Out<'a>, shown: Shown<'a>) -> Screen<'a> {
        out.commands.push(op::EMPTY);
        Screen { out, shown }
    }

    /// The objects in screen space.
    pub(crate) fn objects(mut self) {
        let Shown { scene, t, .. } = self.shown;
        for layer in self.shown.objects().filter(|layer| layer.space() == Space::Screen) {
            commands_of(&scene, &layer, t, (IDENTITY, 1.0), &mut self.out);
        }
    }
}
