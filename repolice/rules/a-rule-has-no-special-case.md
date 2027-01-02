# A rule of aula is one sentence, and has no special case

aula has many rules of its own: a row of a table that reads a text, a check of `aula check`, a lint, a structure test, a limit, an error. Each of them decides something for each input of one kind.

**The goal.** The owner says a rule one time, in one sentence, and the code does that sentence for each input. Then the owner does not have to read the code to know what aula does. Agents write the code, and an agent adds a special case each time one input is difficult: a list of names, a limit, a look at the word beside it, a branch for one value. Each one looks reasonable alone. Together they are "patch over patch": nobody can say the rule in one sentence, two inputs of the same kind get two answers, and the next difficult input gets one more patch. When a rule cannot know the answer, it does not get a special case: it asks ([ADR 60](../../docs/adr/60-the-author-picks-the-words.md)), or it is deleted ([ADR 84](../../docs/adr/84-a-rule-has-no-exceptions.md)).

So a special case is a defect also when each answer that it gives today is right.

**First explain the package.** Read its code, and answer these questions:

1. Which rules does it have? Give each one as one sentence with no "except", "unless", "only when", "but" or "usually", and the function, the row or the test that does it. A package with no rule of its own has no place.
2. For each rule: which lists of words, names, files or values does its code read? Which numbers does it compare with? Which branch is for one value, one name or one language? Which text beside its input does it look at?
3. For each thing of answer 2: what does it hold? The things that the rule is about (the units of a rule about units), or something that selects some inputs of the rule (the nouns before a Roman number)?

"The rule needs it" is a weak answer: each special case has a reason.

These break the rule, when the place gives the fact:

- A list of words, names, files or values that makes a rule give another kind of answer for the inputs that it names.
- A limit that nobody asked for: a number, a length or a position that moves an input from one answer of a rule to another one.
- A look at a neighbour: a word, a mark or a line beside the input that picks one of the answers that the input has alone.
- A branch for one case: one value, one name, one file or one language that gets an answer of its own.
- A second mechanism beside a general one: two rules answer the same input, and one of them is only for some inputs.
- A list of the places that a lint or a structure test does not check, or a comment that turns it off.

**The fact**, for each of them. Answer each question with yes or no: it is a place only with three times "yes".

- **The sentence of the rule**, and the line of the special part.
- **Two inputs** of the kind of this sentence: one that the special part selects, and one that it does not select. Give the result of each one, from the code or from a test. Do the two get two kinds of answer: one is read and one is an error, one passes and one fails, one has a question and one has none?
- Does the special part hold something that is **not the thing of the sentence**: a neighbour, a name, a length, a position, a language, a file?
- Does the selected input **have the other answer too**, when the special part is not there?

The report does not say which of the two answers is right, and it needs no input for which the result is wrong.

These do not break the rule:

- A table of the things that the rule is about, where a thing that is not in it gets an error: the units, the months, the currencies, the short forms of a language. That a thing is missing in it is no place of this rule.
- A closed set with a `match` or one row for each value: the three languages, each with its own words.
- A word that is a part of the form and gives it words that the text alone does not have: the month of a date, the sign of a currency, the unit or the noun that a number counts, `Lei` before `8.078/1990`.
- A number that is the rule: the sentence of the rule has it, and it is in one place or is an option (`maxBareSays`).
- A list that has one line for each thing of the repository, and fails when a thing has none (`IMPORTS` of `packages/dev-scripts/imports.ts`): it is the rule, and not its exceptions.
- The one file where a thing is done, when the message of the lint names it (`dom-effects.ts` for a DOM hook).
- A rule that picks one meaning for each input of its kind, with no special part. The rule `the-author-decides` finds it.
- A second copy of a rule. The rule `one-place-for-each-thing` finds it.
- Tests, sample data and scripts that only developers run (ADR 84).

A text does not make a special case right: a comment that explains it, a row of a README that prints it, or a test that expects it.

**For the one who corrects it.** A report has none of this. The special part goes away, and the rule keeps its one sentence: the selected inputs get the general answer. When the general answer is a question to the author, they now get the question. When a rule cannot stay without its list of exceptions, delete the rule. Never make the list longer, and never move it to a setting.

**Example.** `aula-text-to-words` has a rule: a word in capital letters that is a Roman number has more than one reading, so it is an error and the author picks. Three special parts are beside it:

| Special part | Selected input | Other input |
| --- | --- | --- |
| `looks_roman`: at least 4 letters with `C`, `D` or `M`, and 3 with `L` | `XL` is read as a word | `XIX` is an error |
| The list `numbered` ("chapter", "volume") | `Chapter III` is "chapter three" | `Napoleon III` is an error |
| The row `World War (I{1,3})` | `World War II` is "World War two" | `Napoleon II` is an error |

Each one is a length, a neighbour or a name, and not a Roman number. Without it, each selected input is an error too. So "The volume V of the gas" is said "volume five", and nobody sees it.

Correct code, in `oxlint.config.ts`: a lint needed an exception for each right use of `_`, so the lint is off, with no list.

The rule is for the code of the product that decides something for an input: of an author, of a person or of a developer. A place is the line that starts the special part: the list, the comparison, the branch or the row.
