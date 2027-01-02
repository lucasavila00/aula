//! The small words of each narration language, for the line break of a caption
//! (`captions`): the words that a line does not end after, and those that a line can
//! start with. Each language has one list, with the same groups. A noun, an adjective and a verb
//! that is not in the list are [`Class::Other`].

use aula_contract::NarrationLanguage;
use aula_text_to_words::{CLAUSE, without_closing};

/// The group of a word for a line break.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Class {
    /// A negation: a line can start with it, as with the verb after it.
    Negation,
    /// A verb that needs the word after it (an auxiliary, a copula, a modal), or an object pronoun
    /// that goes before its verb (`se`, `le`): a line can start with it.
    Auxiliary,
    /// Another common verb: a line can start with it, and can end after it.
    Verb,
    /// A form of an auxiliary that goes after another verb (`been`, `ser`): a line does not start
    /// with it.
    Form,
    /// A preposition with its contractions, a conjunction, a relative or a question word: a line
    /// can start with it.
    Link,
    /// An article, a demonstrative, a possessive, a number, or a word of quantity or order.
    Determiner,
    /// A pronoun that is the subject.
    Pronoun,
    Other,
}

/// The classes of a word: of its first part and of its last part. "don't" is an auxiliary and a
/// negation. The other words have one part.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Grammar {
    first: Class,
    last: Class,
}

impl Grammar {
    /// True when a line does not end after the word while another break fits, and no mark or end of a sentence is after
    /// it.
    pub(crate) fn holds(self) -> bool {
        !matches!(self.last, Class::Verb | Class::Other)
    }

    /// True when a verb, or the negation of a verb, starts at the word.
    pub(crate) fn starts_verb(self) -> bool {
        matches!(self.first, Class::Negation | Class::Auxiliary | Class::Verb)
    }

    /// True when a link starts at the word.
    pub(crate) fn starts_link(self) -> bool {
        self.first == Class::Link
    }
}

/// How good the end of a line is between two words: 1 is the best. A saved caption has this number.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct Rank(i32);

impl Rank {
    /// After a comma, a semicolon, a colon, a dash, or the end of a sentence.
    pub(crate) const MARK: Self = Self(1);
    /// Before a verb or its negation.
    const VERB: Self = Self(2);
    /// Before a link.
    const LINK: Self = Self(3);
    /// Any other place.
    pub(crate) const OTHER: Self = Self(4);
}

/// The end of a line between two words. The smallest is the best.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct Break {
    /// True when the two words stay on one line while another break fits.
    pub(crate) held: bool,
    pub(crate) rank: Rank,
}

impl Break {
    /// The break after the word `i` of `words`, which are a text in `language` with the first word of each sentence in
    /// `starts`.
    ///
    /// The two words stay together when no mark or end of a sentence is between them, and the first one holds the next
    /// ([`Grammar::holds`]), or each one has a capital letter and the first one does not start a sentence.
    pub(crate) fn after(
        words: &[&str],
        i: usize,
        starts: &[usize],
        language: NarrationLanguage,
    ) -> Self {
        let word = without_closing(words[i]);
        let mark = word == "-"
            || word.ends_with(|c| CLAUSE.contains(c) || "—–".contains(c))
            || starts.contains(&(i + 1));
        let next = words.get(i + 1);
        let names =
            !starts.contains(&i) && is_capital(word) && next.is_some_and(|next| is_capital(next));
        let after = next.map(|next| grammar(language, next));
        let rank = match after {
            _ if mark => Rank::MARK,
            Some(next) if next.starts_verb() => Rank::VERB,
            Some(next) if next.starts_link() => Rank::LINK,
            _ => Rank::OTHER,
        };
        Self { held: !mark && (names || grammar(language, word).holds()), rank }
    }

    /// The break as the number of a saved caption: the number of its rank, below zero when the two words stay together.
    pub(crate) fn number(self) -> i32 {
        if self.held { -self.rank.0 } else { self.rank.0 }
    }

    /// The break of the number `number` ([`Break::number`]).
    pub(crate) fn of_number(number: i32) -> Self {
        Self { held: number < 0, rank: Rank(number.abs()) }
    }
}

/// True when the first letter or digit of `word` is a capital letter.
fn is_capital(word: &str) -> bool {
    word.chars().find(|c| c.is_alphanumeric()).is_some_and(char::is_uppercase)
}

/// The words of a language: each group has its words in lower case.
type List = &'static [(Class, &'static [&'static str])];

#[rustfmt::skip]
const ENGLISH: List = &[
    (Class::Negation, &["not", "never", "cannot"]),
    (Class::Auxiliary, &[
        "am", "is", "are", "was", "were", "has", "have", "had", "does", "do", "did", "can", "could",
        "will", "would", "shall", "should", "may", "might", "must",
    ]),
    (Class::Verb, &[
        "says", "said", "tells", "told", "thinks", "thought", "knows", "knew", "goes", "went",
        "comes", "came", "gets", "got", "makes", "made", "takes", "took", "gives", "gave", "keeps",
        "kept", "becomes", "became", "begins", "began", "sees", "saw", "seems", "seemed", "wants",
        "wanted", "means", "meant",
    ]),
    (Class::Form, &["be", "been", "being"]),
    (Class::Link, &[
        "and", "or", "but", "nor", "of", "to", "in", "on", "at", "by", "for", "from", "with",
        "into", "onto", "over", "under", "above", "below", "near", "about", "after", "before",
        "between", "through", "during", "without", "within", "against", "among", "across", "behind",
        "toward", "towards", "upon", "until", "since", "because", "although", "though", "while",
        "if", "unless", "than", "as", "so", "like", "per", "via", "that", "which", "who", "whom",
        "whose", "what", "when", "where", "why", "how", "whether",
    ]),
    (Class::Determiner, &[
        "a", "an", "the", "this", "these", "those", "each", "every", "some", "any", "no", "all",
        "both", "another", "my", "your", "his", "her", "its", "our", "their", "one", "two", "three",
        "four", "five", "six", "seven", "eight", "nine", "ten", "twenty", "thirty", "hundred",
        "thousand", "first", "second", "third", "last", "next", "same", "other", "own", "such",
        "only", "very", "many", "much", "few", "several", "more", "most", "less",
    ]),
    (Class::Pronoun, &["i", "you", "he", "she", "it", "we", "they", "there"]),
];

/// `a` is more often the article than the preposition. `se` is a good start as a conjunction and
/// before its verb.
#[rustfmt::skip]
const PORTUGUESE: List = &[
    (Class::Negation, &["não", "nunca", "jamais", "tampouco"]),
    (Class::Auxiliary, &[
        "sou", "é", "somos", "são", "era", "eram", "foi", "foram", "fosse", "fossem", "seja",
        "sejam", "será", "serão", "seria", "seriam", "estou", "está", "estamos", "estão", "estava",
        "estavam", "esteve", "esteja", "estejam", "tenho", "tem", "temos", "têm", "tinha", "tinham",
        "teve", "terá", "terão", "teria", "teriam", "há", "havia", "houve", "vou", "vai", "vamos",
        "vão", "ia", "iam", "irá", "posso", "pode", "podemos", "podem", "podia", "podiam",
        "poderia", "poderiam", "devo", "deve", "devemos", "devem", "devia", "deveria", "deveriam",
        "quero", "quer", "querem", "queria", "consegue", "conseguem", "precisa", "precisam", "se",
        "me", "te", "lhe", "lhes",
    ]),
    (Class::Verb, &[
        "faz", "fazem", "fez", "fica", "ficam", "ficou", "dá", "dão", "deu", "diz", "dizem",
        "disse", "vem", "vêm", "veio", "chega", "chegam", "chegou", "passa", "passam", "passou",
        "mostra", "mostram", "usa", "usam", "vê", "veem", "viu", "sabe", "sabem", "sabia", "parece",
        "parecem", "existe", "existem", "continua", "continuam", "começa", "começam", "começou",
        "termina", "terminam", "recebe", "recebem", "leva", "levam", "deixa", "deixam", "segue",
        "seguem", "pede", "pedem", "lê", "leem", "abre", "abrem", "torna", "tornam", "permite",
        "permitem", "significa", "contém", "gosta", "gostaria",
    ]),
    (Class::Form, &["ser", "sido", "sendo", "estar", "estado", "ter", "tido", "haver", "ir"]),
    (Class::Link, &[
        "e", "ou", "mas", "nem", "de", "do", "da", "dos", "das", "em", "no", "na", "nos", "nas",
        "num", "numa", "ao", "aos", "à", "às", "por", "pelo", "pela", "pelos", "pelas", "para",
        "com", "sem", "sob", "sobre", "entre", "até", "desde", "contra", "após", "durante",
        "conforme", "deste", "desta", "destes", "destas", "desse", "dessa", "desses", "dessas",
        "daquele", "daquela", "daqueles", "daquelas", "neste", "nesta", "nestes", "nestas", "nesse",
        "nessa", "nesses", "nessas", "naquele", "naquela", "naqueles", "naquelas", "que", "porque",
        "pois", "quando", "enquanto", "embora", "como", "onde", "cujo", "cuja", "cujos", "cujas",
        "quem", "qual", "quais", "quanto", "quantos", "quantas", "porém", "portanto",
    ]),
    (Class::Determiner, &[
        "o", "a", "os", "as", "um", "uma", "uns", "umas", "este", "esta", "estes", "estas", "esse",
        "essa", "esses", "essas", "aquele", "aquela", "aqueles", "aquelas", "meu", "minha", "meus",
        "minhas", "teu", "tua", "seu", "sua", "seus", "suas", "nosso", "nossa", "nossos", "nossas",
        "cada", "todo", "toda", "todos", "todas", "algum", "alguma", "alguns", "algumas", "nenhum",
        "nenhuma", "outro", "outra", "outros", "outras", "vários", "várias", "qualquer",
        "quaisquer", "ambos", "ambas", "mesmo", "mesma", "mesmos", "mesmas", "muito", "muita",
        "muitos", "muitas", "pouco", "pouca", "poucos", "poucas", "tanto", "tanta", "tantos",
        "tantas", "mais", "menos", "tão", "primeiro", "primeira", "primeiros", "primeiras",
        "segunda", "terceiro", "terceira", "último", "última", "últimos", "últimas", "próximo",
        "próxima", "próximos", "próximas", "dois", "duas", "três", "quatro", "cinco", "seis",
        "sete", "oito", "nove", "dez", "vinte", "trinta", "cem", "mil",
    ]),
    (Class::Pronoun, &[
        "eu", "tu", "você", "ele", "ela", "nós", "vocês", "eles", "elas", "isto", "isso", "aquilo",
        "alguém", "ninguém",
    ]),
];

/// `la` and `lo` are more often an article than an object pronoun. `como` and `para` are more
/// often a link than a verb.
#[rustfmt::skip]
const SPANISH: List = &[
    (Class::Negation, &["no", "nunca", "jamás", "tampoco"]),
    (Class::Auxiliary, &[
        "soy", "eres", "es", "somos", "son", "era", "eran", "fue", "fueron", "fuese", "sea", "sean",
        "será", "serán", "sería", "serían", "estoy", "estás", "está", "estamos", "están", "estaba",
        "estaban", "estuvo", "esté", "estén", "he", "has", "ha", "hemos", "han", "había", "habían",
        "hay", "hubo", "habrá", "habría", "tengo", "tienes", "tiene", "tenemos", "tienen", "tenía",
        "tenían", "tuvo", "tendrá", "voy", "vas", "va", "vamos", "van", "iba", "iban", "puedo",
        "puedes", "puede", "podemos", "pueden", "podía", "podían", "podría", "podrían", "pudo",
        "debo", "debes", "debe", "debemos", "deben", "debía", "debería", "deberían", "quiero",
        "quieres", "quiere", "quieren", "quería", "necesita", "necesitan", "suele", "suelen", "se",
        "me", "te", "le", "les", "nos",
    ]),
    (Class::Verb, &[
        "hace", "hacen", "hizo", "queda", "quedan", "quedó", "da", "dan", "dio", "dice", "dicen",
        "dijo", "viene", "vienen", "llega", "llegan", "llegó", "pasa", "pasan", "pasó", "muestra",
        "muestran", "usa", "usan", "ve", "ven", "vio", "sabe", "saben", "sabía", "parece",
        "parecen", "existe", "existen", "sigue", "siguen", "empieza", "empiezan", "empezó",
        "termina", "terminan", "recibe", "reciben", "lleva", "llevan", "deja", "dejan", "pide",
        "piden", "lee", "leen", "abre", "abren", "vuelve", "vuelven", "permite", "permiten",
        "significa", "contiene", "gusta", "gustan", "gustaría",
    ]),
    (Class::Form, &["ser", "sido", "siendo", "estar", "estado", "haber", "habido", "tener", "ir"]),
    (Class::Link, &[
        "y", "e", "o", "u", "pero", "ni", "sino", "de", "del", "a", "al", "en", "con", "sin", "por",
        "para", "sobre", "entre", "hasta", "desde", "hacia", "contra", "bajo", "tras", "durante",
        "según", "ante", "que", "porque", "pues", "cuando", "mientras", "aunque", "como", "donde",
        "cuyo", "cuya", "cuyos", "cuyas", "si", "quien", "quienes", "cual", "cuales", "qué",
        "quién", "quiénes", "cuál", "cuáles", "cuándo", "cómo", "dónde", "cuánto", "cuántos",
        "cuántas",
    ]),
    (Class::Determiner, &[
        "el", "la", "los", "las", "lo", "un", "una", "unos", "unas", "este", "esta", "estos",
        "estas", "ese", "esa", "esos", "esas", "aquel", "aquella", "aquellos", "aquellas", "mi",
        "mis", "tu", "tus", "su", "sus", "nuestro", "nuestra", "nuestros", "nuestras", "cada",
        "todo", "toda", "todos", "todas", "algún", "alguna", "algunos", "algunas", "ningún",
        "ninguna", "otro", "otra", "otros", "otras", "varios", "varias", "cualquier", "ambos",
        "ambas", "mismo", "misma", "mismos", "mismas", "mucho", "mucha", "muchos", "muchas", "poco",
        "poca", "pocos", "pocas", "tanto", "tanta", "tantos", "tantas", "más", "menos", "muy",
        "tan", "gran", "primer", "primera", "primeros", "primeras", "segunda", "tercer", "tercera",
        "último", "última", "últimos", "últimas", "próximo", "próxima", "próximos", "próximas",
        "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "veinte",
        "treinta", "cien", "mil",
    ]),
    (Class::Pronoun, &[
        "yo", "tú", "él", "ella", "usted", "nosotros", "nosotras", "ellos", "ellas", "ustedes",
        "esto", "eso", "aquello", "alguien", "nadie",
    ]),
];

/// The list of `language`.
fn list(language: NarrationLanguage) -> List {
    match language {
        NarrationLanguage::En => ENGLISH,
        NarrationLanguage::PtBr => PORTUGUESE,
        NarrationLanguage::Es => SPANISH,
    }
}

/// Each word of the list of `language` with its group.
#[cfg(test)]
pub(crate) fn listed(language: NarrationLanguage) -> impl Iterator<Item = (Class, &'static str)> {
    list(language).iter().flat_map(|(class, words)| words.iter().map(|word| (*class, *word)))
}

/// The grammar of `word` in `language`. The case and the marks around the word do
/// not count. A number in digits is a determiner.
pub(crate) fn grammar(language: NarrationLanguage, word: &str) -> Grammar {
    let list = list(language);
    let word = word.trim_matches(|c: char| !c.is_alphanumeric()).to_lowercase().replace('’', "'");
    let of = |part: &str| {
        let number = part.starts_with(|c: char| c.is_ascii_digit());
        let other = if number { Class::Determiner } else { Class::Other };
        list.iter().find(|(_, words)| words.contains(&part)).map_or(other, |(class, _)| *class)
    };
    let (first, last) = match word.split_once('\'') {
        Some((stem, "t")) if stem.ends_with('n') => (Class::Auxiliary, Class::Negation),
        Some((stem, "s" | "re" | "ve" | "ll" | "d" | "m"))
            if matches!(of(stem), Class::Pronoun | Class::Link) =>
        {
            (of(stem), Class::Auxiliary)
        }
        _ => (of(&word), of(&word)),
    };
    Grammar { first, last }
}
