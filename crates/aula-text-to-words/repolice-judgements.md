# Judgements of aula-text-to-words

## The English `I`

Rule: `a-rule-has-no-special-case`. The line, in `src/roman.rs`:

```rust
is_word && (run != "I" || facts.language != English || is_after_capital(before))
```

The input: the English `I` directly after a word with a capital letter asks ("World War I", "Then I left"). Each other `I` is the person.

The owner chose this rule:

> yes the I in english needs special rules unfortunately

> the rules is I after any word with capital is error
