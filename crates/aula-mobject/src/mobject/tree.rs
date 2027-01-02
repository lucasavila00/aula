//! The children of a node, and the one place that changes them.
//!
//! The groups are a graph with no cycle: a node can be in more than one group, and no node is in
//! itself. [`Children`] keeps its list private to this module, so each change of a list goes
//! through [`Mob::try_add`], [`Mob::remove`], [`Mob::replace_child`] or [`Mob::try_set_children`],
//! which refuse a cycle and more than [`GROUP_DEPTH`] levels. A refused change leaves the lists
//! as they were.
//!
//! A node knows its parents, and it has a bound: a number that is at least 1 more than the bound
//! of each child. When a new child has a smaller bound than its group, the child has no cycle and
//! no new level, and nothing else is read. Only a bound that grows goes up to the parents. A
//! removed child does not make a bound smaller, so a bound can be too large: [`Mob::measure`]
//! counts the real levels before it refuses a change.

use std::cell::{Cell, RefCell};
use std::collections::{HashMap, HashSet};
use std::ops::Deref;
use std::rc::{Rc, Weak};

use super::{Mob, STRUCTURE, Shared};
use crate::limits::{Breach, GROUP_DEPTH};
use crate::looping;
use aula_diagnostic::count;

/// The children of a node, in drawing order, each one time.
#[derive(Default)]
pub(super) struct Children(Vec<Mob>);

impl Deref for Children {
    type Target = [Mob];
    fn deref(&self) -> &[Mob] {
        &self.0
    }
}

/// The links of a node to the groups that have it.
#[derive(Default)]
pub(super) struct Links {
    /// The groups that have the node as a child. A group that died stays until the list is full.
    parents: RefCell<Vec<Weak<Shared>>>,
    /// At least the levels of groups in the node: 0 for a node with no children.
    bound: Cell<usize>,
}

impl Links {
    /// Forgets the parents and the levels: the run of the node ended.
    pub(super) fn clear(&self) {
        self.parents.take();
        self.bound.set(0);
    }
}

impl Mob {
    /// Appends `m` as a child (moving it to the end if it is already one). The error of a refused
    /// change is that of [`looping::take_breach`].
    pub fn add(&self, m: &Mob) -> Mob {
        self.try_add(m).unwrap_or_else(looping::breached);
        self.clone()
    }

    /// [`Mob::try_set_children`]. The error of a refused change is that of
    /// [`looping::take_breach`].
    pub(crate) fn set_children(&self, list: Vec<Mob>) {
        self.try_set_children(list).unwrap_or_else(looping::breached);
    }

    /// [`Mob::add`] with the error of a refused change.
    pub fn try_add(&self, m: &Mob) -> Result<(), Breach> {
        if self.has_child(m) {
            self.change(|list| {
                list.retain(|c| c != m);
                list.push(m.clone());
            });
            return Ok(());
        }
        self.raise(m)?;
        m.link(self);
        self.change(|list| list.push(m.clone()));
        Ok(())
    }

    /// Removes the child `m` if present.
    pub fn remove(&self, m: &Mob) -> Mob {
        if self.has_child(m) {
            m.unlink(self);
            self.change(|list| list.retain(|c| c != m));
        }
        self.clone()
    }

    /// Replaces the child `old` with `new` in this node or the first member that holds it;
    /// false when no member holds it (Manim's `Scene.replace` inside families).
    pub(crate) fn replace_child(&self, old: &Mob, new: &Mob) -> bool {
        if !self.has_child(old) {
            return self.children().iter().any(|c| c.replace_child(old, new));
        }
        if old == new {
            return true;
        }
        if let Err(breach) = self.raise(new) {
            looping::breached(breach);
            return true;
        }
        self.remove(new);
        old.unlink(self);
        new.link(self);
        self.change(|list| {
            list.iter_mut().filter(|c| *c == old).for_each(|c| *c = new.clone());
        });
        true
    }

    /// Sets the children, with the error of a refused change. Of an object that is in `list` more
    /// than one time, the last place counts (Manim).
    pub fn try_set_children(&self, mut list: Vec<Mob>) -> Result<(), Breach> {
        if list.len() > 1 {
            let mut seen = HashSet::with_capacity(list.len());
            list.reverse();
            list.retain(|c| seen.insert(c.id()));
            list.reverse();
        }
        for c in &list {
            self.raise(c)?;
        }
        for c in self.children() {
            c.unlink(self);
        }
        for c in &list {
            c.link(self);
        }
        self.change(|children| *children = list);
        Ok(())
    }

    /// Gives this new node copies of the children of `other`. This is no change of the structure:
    /// nothing has the node yet.
    pub(super) fn copy_children(&self, other: &Mob) {
        let copies: Vec<Mob> = other.node().children.iter().map(Mob::copy).collect();
        for c in &copies {
            c.link(self);
        }
        self.0.links.bound.set(other.0.links.bound.get());
        self.0.node.borrow_mut().children.0 = copies;
    }

    /// Changes the list: a change of the structure ([`super::structure`]).
    fn change(&self, f: impl FnOnce(&mut Vec<Mob>)) {
        let mut n = self.node_mut();
        n.arranged = STRUCTURE.with(|s| {
            s.set(s.get() + 1);
            s.get()
        });
        f(&mut n.children.0);
    }

    /// Whether `m` is a child: a search in the shorter of the two lists that know it.
    fn has_child(&self, m: &Mob) -> bool {
        let n = self.node();
        let parents = m.0.links.parents.borrow();
        if parents.len() < n.children.len() {
            parents.iter().any(|p| self.is(p))
        } else {
            n.children.contains(m)
        }
    }

    fn is(&self, node: &Weak<Shared>) -> bool {
        std::ptr::eq(Rc::as_ptr(&self.0), node.as_ptr())
    }

    /// Adds `parent` to the parents. A full list first drops the groups that died, so a node that is
    /// in a new group on each step keeps no memory of the old ones.
    fn link(&self, parent: &Mob) {
        let mut parents = self.0.links.parents.borrow_mut();
        if parents.len() == parents.capacity() {
            parents.retain(|p| p.strong_count() > 0);
            let live = parents.len();
            parents.reserve(live.max(1));
        }
        parents.push(Rc::downgrade(&parent.0));
    }

    fn unlink(&self, parent: &Mob) {
        let mut parents = self.0.links.parents.borrow_mut();
        if let Some(i) = parents.iter().rposition(|p| parent.is(p)) {
            parents.swap_remove(i);
        }
    }

    /// The groups that have the node.
    fn parents(&self) -> Vec<Mob> {
        self.0.links.parents.borrow().iter().filter_map(Weak::upgrade).map(Mob).collect()
    }

    /// Makes the bound of this node, and of the groups that have it, large enough for the new child
    /// `m`; an error when `m` makes a cycle or too many levels.
    fn raise(&self, m: &Mob) -> Result<(), Breach> {
        if self == m {
            return Err(cycle(self, m));
        }
        let mut raised: Vec<(Mob, usize)> = Vec::new();
        let mut stack = vec![(self.clone(), m.0.links.bound.get() + 1)];
        while let Some((node, bound)) = stack.pop() {
            let old = node.0.links.bound.get();
            if old >= bound {
                continue;
            }
            if bound > GROUP_DEPTH || node == *m {
                // From the last to the first: a node can be in the list more than one time.
                raised.iter().rev().for_each(|(node, old)| node.0.links.bound.set(*old));
                return self.measure(m);
            }
            node.0.links.bound.set(bound);
            stack.extend(node.parents().into_iter().map(|p| (p, bound + 1)));
            raised.push((node, old));
        }
        Ok(())
    }

    /// The answer of [`Mob::raise`] from the real levels, which become the bounds.
    fn measure(&self, m: &Mob) -> Result<(), Breach> {
        // This node and the groups that have it, at any level.
        let mut above: HashMap<usize, Mob> = HashMap::new();
        let mut stack = vec![self.clone()];
        while let Some(node) = stack.pop() {
            if above.insert(node.id(), node.clone()).is_none() {
                stack.extend(node.parents());
            }
        }
        if above.contains_key(&m.id()) {
            return Err(cycle(self, m));
        }
        let mut known = HashMap::new();
        for node in above.values().chain([m]) {
            count_down(node, &mut known);
        }
        let levels = count_up(self, &mut HashMap::new()) + 1 + m.0.links.bound.get();
        if levels > GROUP_DEPTH {
            return Err(depth(self, levels));
        }
        self.raise(m)
    }
}

/// The levels of groups in `m`, which become its bound.
fn count_down(m: &Mob, known: &mut HashMap<usize, usize>) -> usize {
    if let Some(levels) = known.get(&m.id()) {
        return *levels;
    }
    let levels = m.node().children.iter().map(|c| count_down(c, known) + 1).max().unwrap_or(0);
    m.0.links.bound.set(levels);
    known.insert(m.id(), levels);
    levels
}

/// The levels of groups that `m` is in.
fn count_up(m: &Mob, known: &mut HashMap<usize, usize>) -> usize {
    if let Some(levels) = known.get(&m.id()) {
        return *levels;
    }
    let levels = m.parents().iter().map(|p| count_up(p, known) + 1).max().unwrap_or(0);
    known.insert(m.id(), levels);
    levels
}

/// The error when `m` is `group`, or has it.
fn cycle(group: &Mob, m: &Mob) -> Breach {
    let name = group.class_name();
    Breach {
        message: if group == m {
            format!("this {name} cannot be added to itself")
        } else {
            format!("this {name} is inside the {} that you add to it", m.class_name())
        },
        hint: "add a copy: `a.copy()`",
        code: "group-cycle",
    }
}

/// The error when `group` would have `levels` levels of groups.
fn depth(group: &Mob, levels: usize) -> Breach {
    Breach {
        message: format!(
            "this {} is nested {} levels deep; the limit is {}",
            group.class_name(),
            count(levels),
            count(GROUP_DEPTH)
        ),
        hint: "add the objects to one group as a flat list; do not put the group in a new group at each step of a loop",
        code: "limit-group-depth",
    }
}
