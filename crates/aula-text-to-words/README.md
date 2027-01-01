# aula-text-to-words

<!-- cargo-rdme start -->

## What it is

A text normaliser for speech, as the one of NVIDIA NeMo is. It writes one sentence as the words that a person says, in British
English, Brazilian Portuguese and Spanish: `R$ 20` is "vinte reais". A voice then says letters only, never a digit or a
sign. It knows only words of a text: a written word, a sentence, a mark, a number.

```rust
use aula_text_to_words::{Language, text_to_words};

let spoken = text_to_words("Custa R$ 20 por mês.", Language::Portuguese, &[]).unwrap();
let words: Vec<_> = spoken.iter().map(|one| one.words.as_str()).collect();
assert_eq!(words, ["Custa", "vinte reais", "por", "mês."]);

let errors = text_to_words("Open 24/7.", Language::English, &[]).unwrap_err();
assert_eq!(errors[0].text, "24/7");
```

It is the front end of the voices of aula: the first step from a text to a sound. `123` becomes "one hundred and twenty
three" here, so the next step, the model of `aula-voice-g2p`, never gets a digit or a sign. The training of that model
prepares its texts with this step too. So the model learns only the words that this step writes, and it does not spend its
size on the ways to write a number, a date or a price.

It does not know the text better than its author. It writes only what has one meaning, so that the author can write `$20`
and the caption shows `$20`. It leaves each other choice to the author. A word of small letters is always itself: the
words beside it do not change it.

It is one crate because the forms of a text and its marks are one set of rules: a point is a part of `3.14`, and it ends the
sentence after `3.`. It needs no model.

## What it refuses

- **A form with more than one meaning.** `24/7` can be a fraction, a date or a choice. The step does not take the most
  probable one: it gives an error, with the words of each reading (`2/5/2020`) or the forms to write. A rule of the table gives
  all the readings of its form. One function, `decide`, takes those of all the rules that match, and no rule comes before
  another one: one reading is the words, and two are an error.
- **The end of a sentence inside a text.** To cut a text into sentences looks right here, but a point also belongs to a short
  word (`Sta.`, `min.`), and no list has them all. The author gives one sentence
  ([ADR 86](../../docs/adr/86-unclear-text-is-an-error-an-unsure-sound-is-a-warning.md)). A final mark with more text after it is an error.
- **A short word with its point.** `Inc.` and `U.S.` are errors in each place, with the words to write: `Incorporated`, `US`.
- **Mathematics and chemistry.** `y = 3x + 2`, `x²` and `H₂O` are errors. The author writes the words. Numbers are read,
  also with a sign (`~40`, `-5`), a fraction (`½`) or a unit (`9.81 m/s²`), and so is the name of a Greek letter (`π`).
- **A form that no row has.** The table is all that the step reads. Code, an address and a telephone number are errors.
- **The sound of a word.** A table of the phonemes of each language looks right here, because the forms are of each
  language too. `aula-voice-g2p` has it.
- **The word list of a product or of an author.** The caller gives the places of the words that it knows.

Its API has no phoneme, no voice, no time, no file and no setting.

## What it exports

| Concept | Why it is here | The same in |
| --- | --- | --- |
| `text_to_words`, with `Language` | The one function | `normalize` of NeMo |
| `SpokenForm` | A written word, or a group of them (`R$ 20`), and its words | |
| `Unclear`, `Why` | A part that is refused: its place, and its readings, or why it has none and what to write, or that the sentence ends inside the text | An error of a parser |
| `OPENING`, `FINAL`, `CLAUSE`, `is_end_mark`, `without_closing` | The one list of the marks of a text | The punctuation of a tokenizer |
| `ends_sentence` | True for a text with a final mark at its end. The caller has the texts of the author, and this says which of them end a sentence | |

## What it does not do

| Work | Who does it |
| --- | --- |
| Find the phonemes of a word | `aula-voice-g2p` |
| Say the names that aula or a project knows (`C++`, `4K`) | `aula-narration` |
| Split the text of a chapter into words | `aula-timing` |

## What it reads

At each written word, the longest form wins. `all` is the three languages. A form with two readings is an error with the words of
each one.

| Form | Languages | Written | Words |
| --- | --- | --- | --- |
| whole number | all | `4500` | four thousand five hundred |
| digits | all | `007` | zero zero seven |
| decimal | all | `3.14` | three point one four |
| decimal with a point | pt | `3.5` | três ponto cinco |
| number and scale | pt es | `200 mil mulheres` | duzentas mil mulheres |
| number with a sign | all | `~40` | about forty |
| ordinal | en | `22nd` | twenty second |
| ordinal | pt es | `2ª` | segunda |
| ordinal | es | `3er` | tercer |
| fraction | all | `2½` | two and a half |
| fraction | all | `1 1/2` | one and a half |
| times | all | `12×` | twelve times |
| product or size | all | `3 x 4` | three times four; or three by four |
| range | all | `10–20` | ten to twenty |
| money | all | `$3.50` | three dollars and fifty cents |
| money | pt es | `20,50 €` | veinte euros con cincuenta céntimos |
| money | all | `50¢` | fifty cents |
| quantity | all | `9.81 m/s²` | nine point eight one metres per second squared |
| quantity | all | `10%–20%` | ten to twenty percent |
| quantity | all | `a 1 1/2 km walk` | a one and a half kilometre walk |
| quantity | all | `2½ km` | two and a half kilometres |
| unit | all | `km/h` | kilometre per hour; or kilometres per hour |
| date | en | `2 May 2020` | the second of May twenty twenty |
| date | en | `May 2, 2020` | May the second, twenty twenty |
| date | pt es | `2 de maio de 2020` | dois de maio de dois mil e vinte |
| date | pt es | `02/05/2020` | dois de maio de dois mil e vinte |
| date | all | `2020-05-02` | the second of May twenty twenty |
| date | en | `2/5/2020` | the second of May twenty twenty; or the fifth of February twenty twenty |
| range of years | all | `1914-1918` | mil novecentos e catorze a mil novecentos e dezoito |
| year with a prefix | all | `mid-1990` | mid nineteen ninety |
| decade | en | `1990s` | nineteen nineties |
| decade | en | `’90s` | nineties |
| time | pt es | `9:30 h` | nueve y treinta |
| time | en | `9.30 am` | nine thirty AM |
| hours | pt es | `14h30` | catorze horas e trinta minutos |
| words | all | `well-known` | well-known |
| name with a number | all | `B12` | B twelve |
| name with a number | all | `COVID-19` | COVID nineteen |
| compound | en | `20-year-old` | twenty year old |
| compound | en | `mid-19th-century` | mid nineteenth century |
| version | all | `v1.4` | version one point four |
| name with a dot | all | `package.json` | package dot json |
| and | all | `R&D` | R and D |
| abbreviation | all | `Mr Smith` | Mister Smith |
| abbreviation | en | `St` | Saint; or Street |
| abbreviation | en | `Dr` | Doctor; or Drive |
| number sign | pt es | `nº` | número |
| label | all | `§ 5–7` | section five to seven |
| Roman number | all | `século XIX` | século dezenove |
| Roman number | en | `World War II` | World War two |
| law | pt es | `Lei 8.078/1990` | Lei oito mil e setenta e oito de mil novecentos e noventa |
| Greek letter | all | `β-lactam` | beta lactam |

A unit, a currency, an abbreviation, a label, a sign and a Greek letter are lists: `src/units.rs`, `src/facts.rs`, and
`src/en.rs`, `src/pt.rs` and `src/es.rs` for each language.

A number of up to four digits is a quantity: `Room 110` is "one hundred and ten".

## What the words beside a form do

A rule sees only the characters of its form, and it gives all the readings. `src/around.rs` is the one file that sees the
words and the marks beside it. It removes a reading that the grammar makes impossible, and it never picks one:

| Reason | Text | Words |
| --- | --- | --- |
| After "in", "since" or a month, and in brackets, a number that counts no noun is a year. | It began in 1999. | It began in nineteen ninety nine. |
| A number before its noun counts, and a code counts nothing. | It has 404 pages. | It has four hundred and four pages. |
| "A" and "an" come before a singular. | It is a 16 GB stick. | It is a sixteen gigabyte stick. |
| A unit is singular after "per", "each" or a singular article, and before its number. | Fica no km 5. | Fica no quilômetro cinco. |
| After a plural article or a number in words, a unit is plural. | Conte os km. | Conte os quilômetros. |
| A singular unit or currency after its number stands before a noun. | The stick has 16 GB. | The stick has sixteen gigabytes. |
| A number has the gender of its article or of its noun. A number with no noun is masculine. | São 200 mulheres. | São duzentas mulheres. |
| A round number of millions has "de" before its noun, and only there. | Temos 4.000.000 livros. | Temos quatro milhões de livros. |
| "Primer" stands before a masculine noun, and "primero" in each other place. | El 1.º capítulo. | El primer capítulo. |
| A half has the gender of its noun. With no noun, it is masculine. | Use ½ xícara. | Use meia xícara. |
| The noun of a number and a half stands between the two. | São 2½. | São dois e meio. |
| A day has one article. | We met on 2 May. | We met on the second of May. |
| An hour is feminine, and it has an article. | Começa às 2:30. | Começa às duas e trinta. |
| A Roman number comes after a name. | Ela tomou vitamina I. | Ela tomou vitamina I. |
| A pair of numbers is in brackets. | São 2,2. | São dois vírgula dois. |

It also sees a mark that can be a part of the number before it, which is an error: `5!`, `12"`.

## What it refuses to read

| Written | Languages | Why it is refused |
| --- | --- | --- |
| `10-20` | all | a hyphen between numbers has more than one meaning: a range, a score, a difference or a code |
| `1/3` | all | `/` between two numbers is a fraction or a date |
| `24/7` | all | `/` has more than one meaning: a fraction, a date or a choice |
| `5m` | all | letters that touch a number have more than one meaning: a unit, a name or a short word |
| `MC-1000` | all | the number of a name or a code is read as one number or digit by digit |
| `F-16` | all | the number of a name or a code is read as one number or digit by digit |
| `50000` | all | a number of five digits or more with no groups is a number or a code |
| `10 000` | en pt | a space can be inside one number or between two |
| `St.` | pt es | `St` is Saint or Street |
| `No 5` | en | it is the word "no" or "number" |
| `2020 $20` | all | the sign can belong to each of the two numbers |
| `3:16` | all | a colon between numbers is a ratio, a score, a verse or a time |
| `€20 euro` | all | the money is written twice, as a sign and as a word |
| `$ 20` | pt es | `$` is the sign of more than one currency |
| `11 98765` | all | numbers side by side are a telephone number, a list or one number |
| `Monday–Friday` | all | an en dash between words is "to", "and" or "against" |
| `10 – 20` | all | a hyphen or an en dash between spaces is a pause, a range or a minus |
| `x = 5` | all | it is a formula, or it has a sign of one, and aula does not read it |
| `x²` | all | it is a formula, or it has a sign of one, and aula does not read it |
| `f(x)` | all | it is a formula, or it has a sign of one, and aula does not read it |
| `etc.` | all | its point belongs to the short word, or it also ends the sentence |
| `U.S.` | all | its point belongs to the short word, or it also ends the sentence |
| `Fri.` | en | the short form of a day is also a word |

There are eight more cases:

- A final mark (`.`, `!`, `?`, `…`) with more text after it: `It ends. Then it starts.`, `a 43 min. a pé`, `J. Smith`. A short
  word that is also a word or a letter is that word at the end of the text: `He said no.`, `vitamin C.`
- A number whose form has a gender, in Portuguese and Spanish, when no article and no noun gives the gender. In `Entre as
  pessoas, 200 votaram`, the number is "duzentos" or "duzentas". One noun for men and women needs the article: `200 atletas`
  is an error, and `os 200 atletas` is read. So does a noun with two genders and two meanings (`200 caixas`).
  In the same way, the Spanish `1.º` needs a known noun after it, or none. A number that names itself is masculine:
  `página 21`, `1, 2, 3`, a year.
- An English number from `1000` to `2099` with no comma, when no word shows that it is a year: `The limit is 2048`.
  `1500` has the same words as a year and as a quantity, so it is read.
- A number of three digits with a zero between two digits, when it counts nothing: `404` is "four hundred and four" or
  "four oh four".
- An English unit or currency before a word that can be a noun: `this 16 GB stick` is "gigabyte" or "gigabytes". A unit with
  no number is singular or plural too: `the kg`.
- A Roman number after a name: `Napoleon III` is "three" or "the third".
- A value that is not possible: `32 May`, `25:00`, `21th`, and a range that goes down (`10–5`).
- A unit that is also a letter or a word: `5 A`, `16 K`, `Ω` with no number.

## The gender of a noun

`src/nouns-pt.txt` and `src/nouns-es.txt` have the nouns whose gender their ending does not show. `tools/nouns.py` writes
them from public data (see `NOTICE`). On the 1,000 most frequent nouns of a corpus, the gender is right for 96 % to 98 % and wrong
for at most 2. The other nouns are not known, and a number before one of them is an error.

<!-- cargo-rdme end -->
