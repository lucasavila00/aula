# The role of a package decides what is in it

Each crate and each package is one kind of thing: a design system, a web framework, a renderer, the `aula` program. Its name says the kind, and so does the first sentence of `## What it is` in its README.

The kind decides which words the package knows, and what it gives to other packages. The packages that use it do not decide this. "Another package needs it" is not a reason to have a thing.

**The goal.** Each package gives to others only what its kind explains, so there is little that can break, and little to test. The owner of aula cannot look at each change that agents make. This rule is the tool for it: an agent can make the surface of a package fit its kind only when it cleans the code, in the same way that 100% test coverage makes you delete dead branches. So a place is real work also when no user meets a bug.

So when a thing does not fit the kind, the code is wrong. The correction changes the code: delete the thing, move it to the package of its kind, make it private, or give it the form that this kind of thing has. A text is never the correction.

**First explain the package.** Read all that it gives to others: `pnpm api-surface <crate>` writes it to one file for a crate (or read its `pub` items), and `exports` of `package.json` has it for a package. Then answer these questions from the kind of the package, and not from its users. Code that exists always has a user, so "package X needs it" is no answer.

1. What kind of thing is it, in one sentence with a name that a stranger knows? Which words does it know: only general ones, those of a video, or those of aula-cloud? An "and" between two kinds shows two packages in one.
2. Which thing looks right here, and the kind refuses it?
3. Why does a thing of this kind have each export? Which well-known library of this kind has the same?
4. What must a user know of its inside: calls in an order, two values that must agree, or a rule that the user writes again?
5. Which work looks near, but is in another package? Which fact does a neighbour also have, and who is its one owner?

When you cannot explain a thing, do not make the sentence wider until it fits. The thing is the place to look at.

These break the rule, when the place gives the fact:

- An export that no other thing of this kind has, and that is here only because a caller needs it: a web framework with the name of a page of aula-cloud, or a voice for a web page with a program that a build runs.
  - **The fact:** the package that exists now and where the thing belongs, with the sentence of its README that shows it, and the paths of the files that use the thing. Or the search that shows that nobody uses it.
- An export of Rust that only tests use, and that is behind no feature or entry for tests.
  - **The fact:** the paths of the test files that use it, the search in the full repository that finds no other file, and the line above the export, which has no `#[cfg(…)]`.
- A thing that `## What it refuses` names, when the reason that it gives there is true for the thing.
  - **The fact:** the sentence of `## What it refuses`, as a quote, what the thing does that this sentence refuses, why the reason is true for it, and the package that exists now and where it goes.

These do not break the rule:

- An export with one caller, when a thing of this kind has it. A renderer gives the pixels of a frame, also when only one program asks for them.
- An export that the code of its own package uses, or that is in the type of another export.
- A README that is out of date, has an error or does not name an export. This rule finds wrong code, not wrong texts.
- A thing that is at the place that `## What it refuses` gives for it, or that an ADR of the repository puts there.
- A thing that a sentence of `## What it refuses` seems to name, when `## What it exports` names the same thing and says why it is here. The same person wrote the two.
- A thing that has only the same word as a sentence of `## What it refuses`. `acme/finance`, the name of a project, is not the path of a web page.
- A function of the WebAssembly interface, and a constant that a program writes for TypeScript. Rust and TypeScript, and their tests, get something from each other only there.
- A field that says what a file, a message or a commit has, also when only tests read it.
- A thing with one definition that two packages need, when no package that exists now can have it: the correction would be a copy.
- A second definition of a thing. The rule `one-place-for-each-thing` finds it.
- The parser, the check and the text form of a type, in the package that has the type.
- A `pub use` or an `export … from` of a definition of another package.
- A TypeScript export that only tests use. A lint finds it.
- An export of a package that npm publishes, because nobody here uses it. Its users are in other repositories.
- A story of a Storybook. It has an `export`, but it gives nothing to another package.

A README can hide the problem: "It also has …" gives the package a second kind. The package has only the first one, and each thing of the second kind breaks the rule.

**Example.** `aula-ui` is a design system. `Icon` and `PageHeader` fit: each design system has them. `inlinedPackages` gives the licenses of the npm packages in a bundle. No design system has it. It is in `aula-ui` because the builds of two other packages call it. It moves to a package for builds. The sentence "It also has the parts of a build" in the README does not make it fit.

The rule is for what a package gives to others: its exports, and the commands, paths and calls of a program. It is not for private code. A place is the line that gives the thing to others, such as a `pub` line or a line of `exports` in `package.json`. It is never a line of a README.
