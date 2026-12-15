//! The memory of a long chapter (#901, step 1): a layer is written when its leaf leaves the
//! stage, and its looks are freed. So the recording of a paragraph that ends does not stay in
//! memory as looks: each paragraph adds only its layers to the memory of the chapter.
//!
//! This test target has `harness = false`: it runs as one process with one thread, so the peak
//! of the counting allocator is the peak of the chapter that it measures.

// The counter wraps the system allocator.
#![allow(unsafe_code)]

use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::RefCell;
use std::rc::Rc;
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};

use aula_mobject::anim::{create, fade_in, fade_out, transform};
use aula_mobject::shapes::rectangle;
use aula_mobject::text::text;
use aula_mobject::{Anim, Color};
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
        aula_stage::Place::new(file!(), line!(), column!())
    };
}

const MB: f64 = (1 << 20) as f64;

/// What one chapter used: the peak of the heap while it ran, and the bytes of its scene.
#[derive(Debug)]
struct Used {
    peak: usize,
    scene: usize,
}

fn play(chapter: &mut Chapter, anims: Vec<Anim>, seconds: f64) {
    chapter.play(&here!(), Play { anims, run_time: Some(seconds) }).unwrap();
}

/// A chapter of `paragraphs` paragraphs at 60 frames a second. In each, a title and a box come
/// in, the title morphs into another text, and both fade out.
fn chapter(paragraphs: usize) -> Used {
    let live = LIVE.load(Relaxed);
    PEAK.store(live, Relaxed);
    let recording = Rc::new(RefCell::new(Recording::default()));
    let mut chapter = Chapter::scene(Some(Box::new(Recorder(recording.clone()))));
    for k in 0..paragraphs {
        let title =
            text(&format!("Part {} of the chapter", k + 1), 36.0, Color::hex("#FFFFFF")).unwrap();
        let other = text("after the change", 36.0, Color::hex("#FFFF00")).unwrap();
        let frame = rectangle(4.0, 2.0).set_stroke(Color::hex("#EBB24C"), 4.0, 1.0);
        play(&mut chapter, vec![fade_in(&title), create(&frame)], 1.0);
        play(&mut chapter, vec![transform(&title, &other)], 1.0);
        play(&mut chapter, vec![fade_out(&title), fade_out(&frame)], 1.0);
    }
    chapter.finish().unwrap();
    drop(chapter);
    let scene = recording.borrow().scene_bytes([0.0; 3]).len();
    drop(recording);
    Used { peak: PEAK.load(Relaxed) - live, scene }
}

/// The memory that a paragraph adds is the size of its layers, not of its looks. At its peak,
/// the heap has the written layers, the buffers of the scene bytes and the scene bytes: 25 more
/// paragraphs add less than 5 times the bytes that they add to the scene. (Before the layers
/// were written and freed, they added 10 times: each look stayed until the end.)
fn a_paragraph_that_ended_keeps_only_its_layers() {
    let (short, long) = (chapter(25), chapter(50));
    println!(
        "25 paragraphs: peak heap {:.1} MB, scene {:.1} MB; 50 paragraphs: peak heap {:.1} MB, scene {:.1} MB",
        short.peak as f64 / MB,
        short.scene as f64 / MB,
        long.peak as f64 / MB,
        long.scene as f64 / MB,
    );
    let more = long.peak.saturating_sub(short.peak);
    let scene = long.scene - short.scene;
    assert!(
        more < 5 * scene,
        "25 more paragraphs: {more} more bytes of heap for {scene} more bytes of scene"
    );
}

fn main() {
    a_paragraph_that_ended_keeps_only_its_layers();
    println!("test a_paragraph_that_ended_keeps_only_its_layers ... ok");
}
