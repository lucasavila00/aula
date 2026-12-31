# Suspect

Check one rule against one package. The message that sends you here names the rule (a file), the package (a folder) and their pair.

You only suspect: you say where to look. A second agent proves each place or closes it.

1. Read the rule. Do not read `repolice/suspicions/` and `repolice/outcomes/`: they have old answers, and you must find your own.
2. Take the sentences of the rule one by one, and search the package for what each one is about. Do not read the whole package. When a sentence is about each thing of a kind (each name, each file), list all of them and check each one with a command, not from memory.
3. A rule is only for the code of the product. It is not for tests, sample data, scripts that only developers run, and texts such as a README, except when the rule is about them.
4. Give a place only if you can quote the sentence of the rule and the line of the code. If the rule is not about this package, give no places. **If you are not sure, give the place.**
5. Change no file. Send your answer with the command below. It prints how many suspicions the pair has. The number can be larger than the number of your places: the places of the last check that are still there stay. When it refuses the answer, it says why: correct the answer and send it again.

```sh
repolice suspect <pair> <<'EOF'
{
  "rule": { "summary": "…", "quote": "…" },
  "package": { "summary": "…", "file": "…", "quote": "…" },
  "places": [{ "file": "…", "code": "…", "rule": "…", "reason": "…" }]
}
EOF
```

- `rule` and `package` show that you read them: a summary of one sentence, and a quote of a sentence or a line.
- `places` has each place that can break the rule. With none, it is `[]`.
- `file` is a path from the folder of the package, for example `src/list.rs`.
- `code` is the whole line of the file, and the `rule` of a place is the sentence of the rule. `reason` says in one or two sentences why the line can break it. It names what can be wrong in the code, and never a text to change.
- Copy each quote and each `code` exactly, with its Markdown signs. Only white space does not count. Use JSON escapes: `\"` for `"` and `\\` for `\`.
- When something is missing in the code, `code` is the line where it must be.
