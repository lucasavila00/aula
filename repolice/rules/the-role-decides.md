# The role of a package decides what is in it

Each crate and each package is one kind of thing: a design system, a web framework, a renderer, the `aula` program. Its name says the kind, and so does the first sentence of `## What it is` in its README.

The kind decides which words the package knows, and what it gives to other packages. The packages that use it do not decide this. "Another package needs it" is not a reason to have a thing.

So when a thing does not fit the kind, the code is wrong. The correction changes the code: delete the thing, move it to the package of its kind, make it private, or give it the form that this kind of thing has. A text is never the correction.

These break the rule, when the place gives the fact:

- An export with a word that the kind does not know: a web framework with the name of a page of aula-cloud.
  - **The fact:** the word, the package that exists now and where the thing belongs, and the paths of the files that use it.
- An export that no other thing of this kind has, and that is here only because a caller needs it.
  - **The fact:** the package that exists now and where the thing belongs, with the sentence of its README that shows it, and the paths of the files that use the thing. When a row of `## What it exports` says why the thing is here, quote it and say why that reason is wrong. Or the search that shows that nobody uses it.
- An export that only tests use. An export behind a feature or an entry for tests, such as `test-support` or `./test`, does not break the rule.
  - **The fact, only for Rust:** the paths of the test files that use it, and the search in the full repository that finds no other file.
- A thing that `## What it refuses` names, and that the package has.
  - **The fact:** the sentence of `## What it refuses`, as a quote, what the thing does that this sentence refuses, and why the reason in that sentence is true for it. The same word is not enough: the path of a file is not a path of HTTP.
- A type, a list or a rule that another package has too.
  - **The fact:** the path and the line of the other definition, which has another name, and a change of one that needs the same change of the other. Without it, the two are the same only by chance.

These do not break the rule:

- An export with one caller, when a thing of this kind has it. A renderer gives the pixels of a frame, also when only one program asks for them.
- An export that the code of its own package uses, or that is in the type of another export.
- A README that is out of date, has an error or does not name an export. This rule finds wrong code, not wrong texts.
- A thing that is at the place that `## What it refuses` gives for it, or that an ADR of the repository puts there.
- A thing that a sentence of `## What it refuses` seems to name, when `## What it exports` names the same thing and says why it is here. The same person wrote the two.
- The parser, the check and the text form of a type, in the package that has the type.
- A `pub use` or an `export … from`. It gives a definition of another package again, and is no second definition.
- A TypeScript export that only tests use, and a type that has the same name in two packages. A lint finds them.
- A type of data on its way, such as a form, an answer or a row, when its fields have other types than those of the other definition.
- A type that a program generates from another one, and two definitions that the compiler compares: one is made from all the fields of the other, or a `match` names each of its values.
- An export of a package that npm publishes, because nobody here uses it. Its users are in other repositories.

A README can hide the problem: "It also has …" gives the package a second kind. The package has only the first one, and each thing of the second kind breaks the rule.

**Example.** `aula-ui` is a design system. `Icon` and `PageHeader` fit: each design system has them. `inlinedPackages` gives the licenses of the npm packages in a bundle. No design system has it. It is in `aula-ui` because the builds of two other packages call it. It moves to a package for builds. The sentence "It also has the parts of a build" in the README does not make it fit.

The rule is for what a package gives to others: its exports, and the commands, paths and calls of a program. It is not for private code. A place is the line that gives the thing to others, such as a `pub` line or a line of `exports` in `package.json`. It is never a line of a README.
