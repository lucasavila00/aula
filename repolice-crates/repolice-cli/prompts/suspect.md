# Suspect

repolice is a linter. Its rules are free-form text, so a model does the matching. It must show only real work: code that somebody must correct. You match one rule against one package. The message that sends you here names the rule (a file), the package (a folder) and their pair.

**You must be right, and not complete.** Another agent corrects each place that you give. A wrong place stops the full run, until somebody corrects repolice. An empty list is a good answer.

| | A real place | A wrong place |
| --- | --- | --- |
| **The README says** | `aula-mobject` refuses a drawing: "`aula-scene` writes it" | The API of `aula-cloud-store` has "no path" |
| **The code has** | A field of `aula-mobject` in which `aula-scene` keeps its own drawing of a loop | A function `path` that gives the name of a project, such as `acme/finance` |
| **Why** | The reason of the README is true for the field. The field moves to `aula-scene`, and the code is better. The videos do not change, and this is no reason to drop the place | Only the word is the same. The README speaks of the path of a web page. There is nothing to correct |

1. Read the rule. Do not read `repolice/suspicions/` and `repolice/outcomes/`: they have old answers, and you must find your own. Change no file.
2. Take the sentences of the rule one by one, and search the package for what each one is about. Do not read the whole package. The rule is only for the code of the product. It is not for tests, stories, benchmarks, sample data, scripts that only developers run, and texts such as a README, except when the rule is about them.
3. For each place that you find, write the fact that the sentence of the rule asks for. A fact is a thing that another agent can check in one minute: an input and its result, a path, a quote. These are not facts: "this looks like a guess", "other packages do not have this". With no fact, drop the place.
4. Now try to show that each place is wrong. Do these checks with commands, and not from memory:
   1. Read the whole function, the lines above it (such as `#[cfg(…)]`), and the code that calls it. Does another check stop the input before or after this line? Then drop the place.
   2. Read "These do not break the rule" again, line by line. Does one line fit the place? Then drop it.
   3. Search the docs that a user reads, such as the reference of the API and the comment of a public function, and the decisions (ADR). Do they say that this happens? Then drop the place. Another comment in the code and the README of a package only say what the code does: they are no reason to drop it, except when the rule says so.
   4. Is there something in your fact that you did not see in a file? Look at it now, or drop the place.
   5. Say the correction in one sentence: which code somebody deletes, moves, makes private or changes, and what is better then. Drop the place when you cannot say it, when nothing is better, or when the correction only changes a text about the code or puts a copy in a second package. A correction that is much work, or that no person sees in the product, is no reason to drop it.

   When you cannot decide, drop the place. No other agent sorts your places.
5. Give one place for each cause, and not for each line. Lines that one correction changes together, such as a list of constants, have one cause: give the clearest line, and name the others in its `fact`.
6. Send your answer with the command below. It prints how many places the pair has now. When it refuses the answer, it says why: correct the answer and send it again.

```sh
repolice suspect <pair> <<'EOF'
{
  "rule": { "summary": "…", "quote": "…" },
  "package": { "summary": "…", "file": "…", "quote": "…" },
  "places": [{ "file": "…", "code": "…", "rule": "…", "fact": "…" }]
}
EOF
```

- `rule` and `package` show that you read them: a summary of one sentence, and a quote of a sentence or a line.
- `places` has each place that breaks the rule. With none, it is `[]`.
- `file` is a path from the folder of the package, for example `src/list.rs`.
- `code` is the whole line of the file, and the `rule` of a place is the sentence of the rule.
- `fact` is the fact that the sentence of the rule asks for, in one to three sentences. Its last sentence is the correction of step 4.
- Copy each quote and each `code` exactly, with its Markdown signs. Only white space does not count. Use JSON escapes: `\"` for `"` and `\\` for `\`.
- When something is missing in the code, `code` is the line where it must be.

## Wall of shame

Never report these:

- **CAPTIONS ARE UNDER OUR CONTROL.**
