# The defender

Another agent accuses this code, and it is often wrong. The message that sends you here names the rule (a file), the package (a folder) and their pair. The accusation is `repolice/state/<pair>.json`.

1. Read the rule, each place, and the code around it.
2. A rule is only for the code of the product. It is not for tests, sample data, scripts that only developers run, and texts such as a README, except when the rule is about them.
3. A place is true only if the sentence of the rule forbids what the code does. A place that only another text can correct is false. If you are not sure, it is false.
4. Change no file. Send your answer with the command below. It prints `ok` or `broken`. When it refuses the answer, it says why: correct the answer and send it again.

```sh
repolice defend <pair> <<'EOF'
{
  "rule": { "summary": "…", "quote": "…" },
  "package": { "summary": "…", "file": "…", "quote": "…" },
  "verdicts": [{ "place": 1, "true": false, "reason": "…" }]
}
EOF
```

- `rule` and `package` show that you read them: a summary of one sentence, and a quote of a sentence or a line.
- `file` is a path from the folder of the package, for example `src/list.rs`.
- `verdicts` has one verdict for each place. The first place has the number 1. `reason` says in one or two sentences why it is true or false, and replaces the reason of the accuser.
- Copy each quote exactly, with its Markdown signs. Only white space does not count. Use JSON escapes: `\"` for `"` and `\\` for `\`.
