//! The facts of Brazilian Portuguese.

use crate::Language;
use crate::facts::{Facts, GenderFacts, Money};
use crate::numbers::Gender::{Feminine, Masculine};

pub(crate) const FACTS: Facts = Facts {
    language: Language::Portuguese,
    whole: r"(?:[1-9][0-9]{0,2}(?:\.[0-9]{3})+|0|[1-9][0-9]{0,3})",
    number: r"(?:{I}(?:,[0-9]+)?)",
    money: &[
        Money {
            sign: "R$",
            one: "real",
            many: "reais",
            cent: "centavo",
            cents: "centavos",
            gender: Masculine,
        },
        Money {
            sign: "US$",
            one: "dólar",
            many: "dólares",
            cent: "centavo",
            cents: "centavos",
            gender: Masculine,
        },
        Money {
            sign: "£",
            one: "libra",
            many: "libras",
            cent: "pêni",
            cents: "pence",
            gender: Feminine,
        },
        Money {
            sign: "€",
            one: "euro",
            many: "euros",
            cent: "centavo",
            cents: "centavos",
            gender: Masculine,
        },
    ],
    scales: &[
        ("mil", "mil"),
        ("milhão", "milhão"),
        ("milhões", "milhões"),
        ("bilhão", "bilhão"),
        ("bilhões", "bilhões"),
        ("trilhão", "trilhão"),
        ("trilhões", "trilhões"),
        ("mi", "milhões"),
        ("bi", "bilhões"),
        ("tri", "trilhões"),
        ("k", "mil"),
        ("M", "milhões"),
    ],
    months: [
        "janeiro",
        "fevereiro",
        "março",
        "abril",
        "maio",
        "junho",
        "julho",
        "agosto",
        "setembro",
        "outubro",
        "novembro",
        "dezembro",
    ],
    short_months: "jan fev mar abr mai jun jul ago set out nov dez",
    abbreviations: &[
        ("p. ex.", "por exemplo"),
        ("p.ex.", "por exemplo"),
        ("i.e.", "isto é"),
        ("etc", "et cetera"),
        ("vs.", "versus"),
        ("vs", "versus"),
        ("Dr.", "doutor"),
        ("Dr", "doutor"),
        ("Dra.", "doutora"),
        ("Sr.", "senhor"),
        ("Sr", "senhor"),
        ("Sra.", "senhora"),
        ("Srs.", "senhores"),
        ("Prof.", "professor"),
        ("Profa.", "professora"),
        ("aprox.", "aproximadamente"),
        ("Av.", "avenida"),
        ("av.", "avenida"),
        ("Exmo.", "excelentíssimo"),
        ("Exma.", "excelentíssima"),
        ("Eng.", "engenheiro"),
        ("tel.", "telefone"),
        ("obs.", "observação"),
        ("Obs.", "observação"),
        ("e/ou", "e ou"),
    ],
    last_abbreviations: &[
        ("etc.", "et cetera"),
        ("a.C.", "antes de Cristo"),
        ("d.C.", "depois de Cristo"),
        ("a. C.", "antes de Cristo"),
        ("d. C.", "depois de Cristo"),
        ("Ltda.", "limitada"),
        ("Cia.", "companhia"),
        ("et al.", "et al"),
    ],
    titles: &[
        ("Gen.", "general"),
        ("Cel.", "coronel"),
        ("Maj.", "major"),
        ("Sgt.", "sargento"),
        ("Sen.", "senador"),
        ("Gov.", "governador"),
        ("Dep.", "deputado"),
        ("Pe.", "padre"),
    ],
    labels: &[
        ("n.º", "número"),
        ("nº", "número"),
        ("Nº", "número"),
        ("N.º", "número"),
        ("n°", "número"),
        ("N°", "número"),
        ("#", "número"),
        ("p.", "página"),
        ("pp.", "páginas"),
        ("pág.", "página"),
        ("págs.", "páginas"),
        ("fig.", "figura"),
        ("Fig.", "figura"),
        ("vol.", "volume"),
        ("Vol.", "volume"),
        ("cap.", "capítulo"),
        ("Cap.", "capítulo"),
        ("art.", "artigo"),
        ("Art.", "artigo"),
        ("arts.", "artigos"),
        ("séc.", "século"),
        ("inc.", "inciso"),
        ("§", "parágrafo"),
        ("§§", "parágrafos"),
        ("c.", "cerca de"),
    ],
    numbered: "artigo ato canto capítulo capítulos cena inciso incisos livro século séculos tomo título volume",
    lettered: "anexo apêndice classe fase figura grau grupo nível parte seção tabela tipo",
    before: [
        "menos de",
        "no máximo",
        "mais de",
        "pelo menos",
        "cerca de",
        "cerca de",
        "mais ou menos",
        "mais",
        "menos",
        "menos",
    ],
    prefixes_of_year: "pré pós meados",
    and: "e",
    to: "a",
    per: "por",
    of: "de",
    dot: "ponto",
    point: "ponto",
    version: "versão",
    powers: ["ao quadrado", "ao cubo"],
    areas: ["quadrado", "cúbico"],
    times: ["vez", "vezes"],
    function_words: "a ainda algumas alguns ali além amanhã antes ao aos apenas aproximadamente após aquela aquelas aquele \
            aqueles aqui aquém as assim através atrás até aí cada cem cerca cien com como contra cujas cujos da das \
            de demais depois desde deve devem dez do dois dos durante e ela elas ele eles em entre então era eram \
            essa essas esse esses esta estar estas este estes está estão exatamente fica ficou foi foram ganha havia \
            hoje houve há isso isto jamais já lá mais mas menos mesma mesmo meu meus mil minha minhas muitas muitos \
            na nas nem no nos nossa nossas nosso nossos não nós o onde ontem os ou outras outros para pela pelas \
            pelo pelos perde pode podem pois por porque portanto porém pra quais qual quando quase que quem se seis \
            sem ser seria seriam será seu seus sob sobre sua suas são só também tem ter tinha tinham toda todas todo \
            todos três têm vai vence vocês várias vários vão à às é",
    starters: "Depois A Agora Ainda Algo Algum Alguma Algumas Alguns Alguém Ali Aliás Além Amanhã Antes Ao Aos \
            Apesar Após Aquela Aquelas Aquele Aqueles Aqui Aquilo As Assim Até Aí Cada Com Como Conforme Contra \
            Daí Desde Dessa Desse Desta Deste Disso Durante E Ela Elas Ele Eles Em Embora Enquanto Entre Então \
            Era Eram Essa Essas Esse Esses Esta Estas Este Estes Está Estão Eu Foi Foram Hoje Há Isso Isto Já Lá \
            Mas Me Meu Meus Minha Minhas Muitas Muitos Na Nada Nas Nem Nenhum Nenhuma Nessa Nesse Nesta Neste \
            Ninguém Nisso No Nos Nossa Nossas Nosso Nossos Num Numa Nunca Não Nós O Onde Ontem Os Ou Outra Outro \
            Para Pela Pelas Pelo Pelos Pode Podem Pois Por Porque Portanto Porém Quais Qual Quando Quantas \
            Quanto Quantos Que Quem Se Sem Sempre Seu Seus Sob Sobre Sua Suas Só Talvez Também Te Tem Toda Todas \
            Todo Todos Tudo Têm Um Uma Umas Uns Vamos Você Vocês À Às É",
    plurals: "",
    gender: GenderFacts {
        named: "erro lei decreto portaria resolução km anexo apolo apêndice artigo ato aula bloco camada canal canto capítulo capítulos casa caso categoria \
                cena classe cláusula copa dia equação estágio etapa exemplo exercício fase fator figura fórmula grau \
                grupo gráfico inciso incisos item jogo linha livro lição modelo módulo nota nível número opção parte \
                passo pergunta ponto porta posição problema página quadro quarto questão regra sala setor seção século \
                séculos série tabela tema tipo tomo turma título tópico unidade versão volume voo zona",
        feminine: "aquelas as das essas estas nas outras pelas à às",
        masculine: "ao aos aqueles do dos esses estes nos o os outros pelos",
        adjectives: "boa boas bom bons grande grandes importante importantes maior maiores maus melhor melhores menor menores \
                más nova novas novo novos pior piores possíveis possível primeiras primeiros principais principal \
                simples últimas últimos",
        before_year: "em desde até ano anos de",
        counts: "cerca mais menos total grupo média máximo mínimo conjunto lote meta número",
        stressed: "",
        nouns: include_str!("nouns-pt.txt"),
        endings: [
            (
                "istas ores antes entes ais éis óis ões ismos ista ismo or ante ente al el ol ão os o",
                Some(Masculine),
            ),
            ("ções sões stões dades tudes gens ção são stão dade tude gem as a", Some(Feminine)),
            ("mos mas ma", None),
        ],
    },
};
