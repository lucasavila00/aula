# Each thing has one place

One thing has one implementation: a setting, a limit, a list, a text, a decision, a function, a query, a component or a part of a screen.

**The goal.** The owner asks for a change one time, and it is correct in the whole product. They do not have to know where the copies are, to ask for each one, or to test 300 screens. Agents write more code than a person can look at, so each copy is one more place that can be wrong, and that somebody must remember. Less code is also faster to test and easier to change.

So two things that do the same work are one thing too many. A small difference between them is not a reason to have two: the difference is the defect, because the product then has two rules for one thing. The correction is always that one of them goes away. A text, such as a comment that names the other one, is never the correction.

**First explain the package.** Read its code, and answer these questions:

1. Which settings, limits, lists, texts, decisions and parts of a screen does it have? For a large package, take the ones that a person would ask to change.
2. For each one: if the owner asks to change it, how many places need the change? Search the full repository, in Rust and in TypeScript, for its value, its words and its work, and not only for its name. A copy often has another name.
3. Does a shared part exist that does this already, such as a component of Kumo or of `aula-ui`, or a function of the logic?

These break the rule, when the place gives the fact:

- A setting, a limit, a list, a text or a type that is written in more than one place, also when one is in Rust and the other one in TypeScript, and also when they are equal today.
- A decision that is made in more than one place, such as which builds are active or how an amount of money looks.
- Two functions, queries or components that do the same work, also with different names or with a small difference.
- Two screens that each build the same part, or that have different rules for the same thing, such as a search, a filter, a dialog, a row or an empty list.
- Code that does again what a shared part does.

**The fact**, for each of them:

- **Where**: the path and the line of each other place, from a search of the full repository.
- **What goes wrong**: one change that a person asks for one time, and what stays wrong when only one place gets it.
- **Is the result the same?** Read what each place gets and what it gives, and not only its text. When they differ, give one input and the two results: the correction must choose one of them.
- **Why are there two?** Name the cause in the code: a type or a function that is missing, a value that loses its type on its way, or two packages with no common place. The correction takes the cause away, and not only the copy. For example, four places have the text of the same error. One constant for the text is the weak correction. The four places read the same JSON, because nobody gave it a type: with a type at the start, the four go away.
- **The one place that keeps the thing.** Read the dependencies of the packages, in `Cargo.toml` or `package.json`, and name one that each of them uses now or can use. Say that there is none only after you read them, and then say which kind of package it needs.

Copies break the rule also when they are private, have five lines, or are in one package.

These do not break the rule:

- Two answers to two different questions, such as the time limit of a build and the time limit of a sign-in, also when the two have the same value today. Say the question of each one: with the same question, it is one thing.
- A type that a program generates from another one, and two definitions that the compiler compares: one is made from all the fields of the other, or a `match` names each of its values.
- A small thing that is written two times, when a test fails if the two are different, and when one place for it costs much more than the thing: a new step of the build, or a megabyte of WebAssembly in the web app to ask Rust for one value. Name the test, and what the one place needs. A test alone is not enough, because it does not guarantee that the two stay the same: when one place is cheap, such as an import, the copy breaks the rule. It breaks the rule also when the thing is large or grows, such as a list that gets new lines: then a program makes one from the other, such as a macro or a `build.rs`.
- A type of data on its way, such as a form, an answer or a row, when its fields have other types than those of the other definition.
- A call, an import, a `pub use` or an `export … from` of the one place.

**Example.** The server has `Dollars::for_person`, which writes `$4.00`. The web app has `dollars`, which writes `$4`. Each one is correct alone, and no test fails. But the owner asks for one change of how money looks, and a part of the screens keeps the old form. The cause is that the server sends a number, so each side writes the text. The server sends the text, and `dollars` goes away.

A place is the line that starts the definition that goes away.
