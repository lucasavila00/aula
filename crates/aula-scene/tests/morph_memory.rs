//! The memory of a morph of many objects (#861, #901): the recording and the scene grow with the
//! objects and their points, not with the frames of the move.
//!
//! This test target has `harness = false`: it runs as one process with one thread, so the peak
//! of the counting allocator is the peak of the scene that it measures.

// The counter wraps the system allocator.
#![allow(unsafe_code)]

use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::RefCell;
use std::rc::Rc;
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};

use aula_mobject::anim::{Anim, Stage, replacement_transform};
use aula_mobject::shapes::{line, polyline};
use aula_mobject::{Color, Mob};
use aula_scene::{Recorder, Recording};
use aula_stage::{Chapter, Play};

static LIVE: AtomicUsize = AtomicUsize::new(0);
static PEAK: AtomicUsize = AtomicUsize::new(0);

/// The system allocator, with the bytes live and their peak.
struct Counting;

fn grow(by: usize) {
    let live = LIVE.fetch_add(by, Relaxed) + by;
    PEAK.fetch_max(live, Relaxed);
}

// SAFETY: every call goes to `System` with the same arguments; the counters only observe.
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        grow(layout.size());
        unsafe { System.alloc(layout) }
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        grow(layout.size());
        unsafe { System.alloc_zeroed(layout) }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        LIVE.fetch_sub(layout.size(), Relaxed);
        unsafe { System.dealloc(ptr, layout) }
    }

    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        if new_size >= layout.size() {
            grow(new_size - layout.size());
        } else {
            LIVE.fetch_sub(layout.size() - new_size, Relaxed);
        }
        unsafe { System.realloc(ptr, layout, new_size) }
    }
}

#[global_allocator]
static ALLOCATOR: Counting = Counting;

macro_rules! here {
    () => {
        aula_stage::Location::new(file!(), line!(), column!())
    };
}

const MB: usize = 1 << 20;

/// What one scene used: the peak of the heap while it ran and was written, and its bytes.
#[derive(Debug)]
struct Used {
    peak: usize,
    bytes: usize,
}

/// Runs `moves` in a scene at 60 frames a second, makes its scene bytes, and measures both.
fn measure(moves: impl FnOnce(&mut Chapter)) -> Used {
    let live = LIVE.load(Relaxed);
    PEAK.store(live, Relaxed);
    let bytes = {
        let recording = Rc::new(RefCell::new(Recording::default()));
        let mut chapter = Chapter::scene(Some(Box::new(Recorder(recording.clone()))));
        moves(&mut chapter);
        chapter.finish().unwrap();
        drop(chapter);
        let scene = recording.borrow().scene([0.0; 3]);
        scene.to_bytes().len()
    };
    Used { peak: PEAK.load(Relaxed) - live, bytes }
}

fn play(chapter: &mut Chapter, anim: Anim, seconds: f64) {
    chapter.play(&here!(), Play { anims: vec![anim], run_time: Some(seconds) }).unwrap();
}

/// A column of `n` short white lines (the input channels of the issue).
fn lines(n: usize, x: f64) -> Mob {
    Mob::group((0..n).map(|k| {
        let y = 3.0 - 6.0 * k as f64 / n as f64;
        line([x, y], [x + 0.6, y]).set_stroke(Color::hex("#FFFFFF"), 2.0, 1.0)
    }))
}

/// One polyline of `n` points: a wave across the frame.
fn wave(n: usize) -> Mob {
    let points: Vec<[f64; 2]> = (0..n)
        .map(|k| {
            let x = -6.0 + 12.0 * k as f64 / (n - 1) as f64;
            [x, 1.5 * (x * 1.7).sin()]
        })
        .collect();
    polyline(&points).set_stroke(Color::hex("#EBB24C"), 3.0, 1.0)
}

/// 301 lines become one polyline of 600 points in a move of `seconds`.
fn lines_into_a_wave(chapter: &mut Chapter, seconds: f64) -> Mob {
    let white = lines(301, -4.0);
    chapter.add(&white);
    play(chapter, replacement_transform(&white, &wave(600)), seconds);
    white
}

fn check(name: &str, used: &Used) {
    println!(
        "{name}: peak heap {:.1} MB, scene {:.1} MB",
        used.peak as f64 / MB as f64,
        used.bytes as f64 / MB as f64
    );
    assert!(used.peak < 128 * MB, "{name}: the peak heap is {} MB", used.peak / MB);
    assert!(used.bytes < 16 * MB, "{name}: the scene is {} MB", used.bytes / MB);
}

/// The scenes of #861 succeed under the bound.
fn the_scenes_of_the_issue_stay_under_the_bound() {
    check(
        "301 lines into a polyline of 600 points, 6 s",
        &measure(|c| {
            lines_into_a_wave(c, 6.0);
        }),
    );
    // The first transform leaves each line with the 599 curves of the polyline. The second
    // transform of the same lines is as heavy as the first one.
    let white = lines(301, -4.0);
    let mut stage = Stage::of(vec![white.clone()]);
    let mut first = replacement_transform(&white, &wave(600));
    first.0.begin(&mut stage);
    first.0.finish(&mut stage);
    check(
        "the same (now heavy) lines into 257 lines",
        &measure(|c| {
            c.add(&white);
            play(c, replacement_transform(&white, &lines(257, 2.0)), 6.0);
        }),
    );
    check(
        "514 short lines into 257 lines",
        &measure(|c| {
            let many = lines(514, -4.0);
            c.add(&many);
            play(c, replacement_transform(&many, &lines(257, 2.0)), 3.0);
        }),
    );
    check(
        "301 lines with no move",
        &measure(|c| {
            c.add(&lines(301, -4.0));
            c.hold(&here!(), Some(6.0)).unwrap();
        }),
    );
}

/// A move twice as long needs about the same memory: one number for each object and frame is
/// small next to the outlines.
fn the_bound_does_not_grow_with_the_frames() {
    let short = measure(|c| {
        lines_into_a_wave(c, 6.0);
    });
    let long = measure(|c| {
        lines_into_a_wave(c, 12.0);
    });
    println!("6 s: {short:?}; 12 s: {long:?}");
    let within = |a: usize, b: usize| (b as f64) < 1.1 * a as f64;
    assert!(within(short.peak, long.peak), "peak heap: {short:?} for 6 s, {long:?} for 12 s");
    assert!(within(short.bytes, long.bytes), "scene: {short:?} for 6 s, {long:?} for 12 s");
}

/// An arc morph of 300 lines (#901): the morph stores its two ends and the angle, so a move
/// twice as long needs about the same memory and scene.
fn an_arc_morph_does_not_grow_with_the_frames() {
    let arc = |seconds: f64| {
        measure(|c| {
            let white = lines(300, -4.0);
            c.add(&white);
            let anim = replacement_transform(&white, &lines(300, 2.0)).path_arc(1.5);
            play(c, anim, seconds);
        })
    };
    let (short, long) = (arc(6.0), arc(12.0));
    println!("arc, 6 s: {short:?}; 12 s: {long:?}");
    let within = |a: usize, b: usize| (b as f64) < 1.1 * a as f64;
    assert!(within(short.peak, long.peak), "peak heap: {short:?} for 6 s, {long:?} for 12 s");
    assert!(within(short.bytes, long.bytes), "scene: {short:?} for 6 s, {long:?} for 12 s");
}

fn main() {
    the_scenes_of_the_issue_stay_under_the_bound();
    println!("test the_scenes_of_the_issue_stay_under_the_bound ... ok");
    the_bound_does_not_grow_with_the_frames();
    println!("test the_bound_does_not_grow_with_the_frames ... ok");
    an_arc_morph_does_not_grow_with_the_frames();
    println!("test an_arc_morph_does_not_grow_with_the_frames ... ok");
}
