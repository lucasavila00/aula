//! The facts of Spanish.

use crate::Language;
use crate::facts::{Facts, GenderFacts, Money};
use crate::numbers::Gender::{Feminine, Masculine};

pub(crate) const FACTS: Facts = Facts {
    language: Language::Spanish,
    whole: r"(?:[1-9][0-9]{0,2}(?: [0-9]{3})+|[1-9][0-9]{0,2}(?:\.[0-9]{3})+|[1-9][0-9]{0,2}(?:,[0-9]{3})+|0|[1-9][0-9]{0,3})",
    number: r"(?:[1-9][0-9]{0,2}(?:,[0-9]{3})+\.[0-9]+|{I}(?:,[0-9]+)?|(?:0|[1-9][0-9]{0,3})\.[0-9]+)",
    money: &[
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
            cent: "penique",
            cents: "peniques",
            gender: Feminine,
        },
        Money {
            sign: "€",
            one: "euro",
            many: "euros",
            cent: "céntimo",
            cents: "céntimos",
            gender: Masculine,
        },
    ],
    scales: &[
        ("mil", "mil"),
        ("millón", "millón"),
        ("millones", "millones"),
        ("billón", "billón"),
        ("billones", "billones"),
        ("mil millones", "mil millones"),
        ("k", "mil"),
        ("M", "millones"),
    ],
    months: [
        "enero",
        "febrero",
        "marzo",
        "abril",
        "mayo",
        "junio",
        "julio",
        "agosto",
        "septiembre",
        "octubre",
        "noviembre",
        "diciembre",
    ],
    short_months: "ene feb mar abr may jun jul ago sep sept oct nov dic",
    abbreviations: &[
        ("p. ej.", "por ejemplo"),
        ("p.ej.", "por ejemplo"),
        ("i. e.", "esto es"),
        ("i.e.", "esto es"),
        ("etc", "etcétera"),
        ("vs.", "versus"),
        ("vs", "versus"),
        ("Dr.", "doctor"),
        ("Dra.", "doctora"),
        ("Sr.", "señor"),
        ("Sra.", "señora"),
        ("Srta.", "señorita"),
        ("Sres.", "señores"),
        ("Prof.", "profesor"),
        ("aprox.", "aproximadamente"),
        ("Av.", "avenida"),
        ("av.", "avenida"),
        ("Avda.", "avenida"),
        ("tel.", "teléfono"),
        ("Ing.", "ingeniero"),
        ("Lic.", "licenciado"),
        ("y/o", "y o"),
    ],
    last_abbreviations: &[
        ("etc.", "etcétera"),
        ("a. C.", "antes de Cristo"),
        ("d. C.", "después de Cristo"),
        ("a.C.", "antes de Cristo"),
        ("d.C.", "después de Cristo"),
        ("EE. UU.", "Estados Unidos"),
        ("EE.UU.", "Estados Unidos"),
        ("Ud.", "usted"),
        ("Uds.", "ustedes"),
        ("Cía.", "compañía"),
        ("et al.", "et al"),
        ("a. m.", "a eme"),
        ("p. m.", "pe eme"),
        ("a.m.", "a eme"),
        ("p.m.", "pe eme"),
    ],
    titles: &[
        ("Gral.", "general"),
        ("Cnel.", "coronel"),
        ("Tte.", "teniente"),
        ("Sgto.", "sargento"),
        ("Sen.", "senador"),
        ("Gob.", "gobernador"),
        ("Pdte.", "presidente"),
        ("Arq.", "arquitecto"),
        ("Dña.", "doña"),
    ],
    labels: &[
        ("n.º", "número"),
        ("nº", "número"),
        ("Nº", "número"),
        ("N.º", "número"),
        ("n°", "número"),
        ("N°", "número"),
        ("núm.", "número"),
        ("#", "número"),
        ("p.", "página"),
        ("pp.", "páginas"),
        ("pág.", "página"),
        ("págs.", "páginas"),
        ("fig.", "figura"),
        ("Fig.", "figura"),
        ("vol.", "volumen"),
        ("Vol.", "volumen"),
        ("cap.", "capítulo"),
        ("Cap.", "capítulo"),
        ("art.", "artículo"),
        ("Art.", "artículo"),
        ("arts.", "artículos"),
        ("s.", "siglo"),
        ("§", "párrafo"),
        ("c.", "cerca de"),
    ],
    numbered: "acto artículo canto capítulo capítulos escena inciso libro siglo siglos tomo título volumen",
    lettered: "anexo apéndice clase fase figura grado grupo nivel parte sección tabla tipo",
    between: [
        "es igual a",
        "es distinto de",
        "es menor que",
        "es mayor que",
        "es menor o igual que",
        "es mayor o igual que",
        "es aproximadamente",
        "más",
        "menos",
        "por",
        "dividido entre",
        "más menos",
        "por",
    ],
    before: [
        "menos de",
        "como máximo",
        "más de",
        "al menos",
        "cerca de",
        "cerca de",
        "más menos",
        "más",
        "menos",
        "menos",
    ],
    functions: &[
        ("sen", "seno"),
        ("cos", "coseno"),
        ("tan", "tangente"),
        ("log", "logaritmo"),
        ("ln", "logaritmo natural"),
    ],
    prefixes_of_year: "pre pos post",
    and: "y",
    to: "a",
    per: "por",
    of: "de",
    over: "sobre",
    dot: "punto",
    point: "punto",
    version: "versión",
    root: "raíz de",
    powers: ["al cuadrado", "al cubo", "elevado a"],
    areas: ["cuadrado", "cúbico"],
    times: ["vez", "veces"],
    function_words: "a además ahí al algunas algunos allá allí antes apenas aproximadamente aquel aquella aquellas aquellos \
            aquí así ayer aún cada casi cem cerca cien como con contra cuando cuyas cuyos cuál cuáles de debe deben \
            del desde después detrás diez donde dos durante e el ella ellas ellos en entonces entre era eran es esa \
            esas ese esos esta estar estas este estos está están exactamente fue fueron gana ha había han hasta hay \
            hoy hubo la las le les lo los me menos mi mientras mil mis muchas muchos más ni no nos nosotras nosotros \
            nuestra nuestras nuestro nuestros o otras otros para pero pierde por porque puede pueden pues que queda \
            quedó quien quienes se según seis ser será sería si sin sobre solo son su sus sólo también te tener \
            tenía tenían tiene tienen toda todas todo todos tras tres tu tus u unas unos ustedes va van varias \
            varios vosotros y ya él",
    starters: "Luego Además Ahora Ahí Al Algo Alguien Alguna Algunas Algunos Algún Allá Allí Ante Antes Aquel \
            Aquella Aquellas Aquello Aquellos Aquí Así Aunque Ayer Aún Cada Como Con Contra Cuando Cuál Cuáles \
            Cuántas Cuánto Cuántos Cómo Desde Después Donde Durante Dónde E El Ella Ellas Ellos En Entonces \
            Entre Era Eran Es Esa Esas Ese Eso Esos Esta Estas Este Esto Estos Está Están Fue Fueron Hasta Hay \
            Hoy Incluso La Las Les Lo Los Me Mi Mientras Mis Muchas Muchos Nada Nadie Ni Ninguna Ninguno Ningún \
            No Nos Nosotros Nuestra Nuestras Nuestro Nuestros Nunca O Otra Otro Para Pero Por Porque Puede \
            Pueden Pues Que Quien Quizá Quizás Quién Qué Se Según Si Siempre Sin Sino Sobre Solo Su Sus Sólo \
            También Tampoco Te Tiene Tienen Toda Todas Todavía Todo Todos Tras Tu Tus Tú Un Una Unas Unos Usted \
            Ustedes Vamos Y Ya Yo Él",
    plurals: "",
    gender: GenderFacts {
        named: "aula puerto error ley decreto resolución km acto anexo apolo apéndice artículo bloque canal canto capa capítulo capítulos caso categoría clase \
                cláusula copa cuadro día ecuación ejemplo ejercicio escena etapa factor fase figura fórmula grado grupo \
                gráfico inciso lección libro línea modelo módulo nivel nota número opción parte partido paso posición \
                pregunta problema punto página regla sala sección sector serie siglo siglos tabla tema tipo tomo título \
                tópico unidad versión volumen vuelo zona ítem",
        feminine: "aquellas esas estas la las otras",
        masculine: "al aquellos del el esos estos los otros",
        adjectives: "buen buena buenas buenos gran grandes importante importantes mal malas malos mayor mayores mejor mejores \
                menor menores nueva nuevas nuevo nuevos peor peores posible posibles primer primeras primeros principal \
                principales simple simples sola últimas últimos única único",
        before_year: "en desde hasta año años de",
        counts: "cerca más menos total grupo media máximo mínimo conjunto lote meta número promedio",
        stressed: "área agua águila arma alma aula ala acta arca ave hacha habla hada ama alga ancla ansia asa ágora álgebra hambre ánima aura alba alza ánfora arpa",
        nouns: include_str!("nouns-es.txt"),
        endings: [
            (
                "istas ores ajes antes entes ales eles iles oles ones anes ismos ista ismo aje or ante ente al el il ol ón án os o",
                Some(Masculine),
            ),
            (
                "ciones siones dades tades tudes umbres ción sión dad tad tud umbre as a",
                Some(Feminine),
            ),
            ("mos mas ma", None),
        ],
    },
};
