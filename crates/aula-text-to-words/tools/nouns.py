#!/usr/bin/env python3
"""Writes `src/nouns-es.txt` and `src/nouns-pt.txt`: the genders of the nouns that the endings do not give.

    python3 tools/nouns.py <folder for the downloaded files>

A line has a mark, then its words:

- `M`, `F` and `?` (two genders): plural nouns whose ending does not give this gender, and the common singular nouns
- `1`: the other common singular nouns, whose ending gives the gender
- `V`: the common singular nouns that are also a form of a verb, such as "marca"

The sources are both CC0, see NOTICE:

- the nouns, their genders and the forms of the verbs: the lexemes of Wikidata (https://query.wikidata.org)
- which nouns are common, and with which article: the sentences of Common Voice

`OWN` is our own list: singular nouns that lessons count or measure, and the gender that people use when Wikidata has
two ("a cor", not "o cor"). Its `?` has the nouns that people use with two genders ("o caixa" and "a caixa"), and the
nouns of a person in "-a" ("o atleta"). `src/gender.rs` refuses a noun that is in no list and has no clear ending.
"""

import collections
import csv
import io
import pathlib
import re
import sys
import urllib.parse
import urllib.request

HERE = pathlib.Path(__file__).resolve().parent
LANGUAGES = {"es": "Q1321", "pt": "Q5146"}
MASCULINE, COMMON = "Q499327", ("Q18478758", "Q100919075")

NOUNS = """SELECT ?l ?lemma ?g ?r WHERE {{
  ?l dct:language wd:{0}; wikibase:lexicalCategory wd:Q1084; wikibase:lemma ?lemma; wdt:P5185 ?g.
  OPTIONAL {{ ?l ontolex:lexicalForm ?f. ?f ontolex:representation ?r }} }}"""
VERBS = """SELECT DISTINCT ?r WHERE {{
  ?l dct:language wd:{0}; wikibase:lexicalCategory wd:Q24905; ontolex:lexicalForm ?f. ?f ontolex:representation ?r {1} }}"""
# The query for each form of each Spanish verb is too large for the server: those of the third person are sufficient.
THIRD_PERSON = {"es": "; wikibase:grammaticalFeature wd:Q51929074", "pt": ""}

# The gender that an ending gives, the first one that fits. `src/gender.rs` has the same table, and a test compares them.
ENDINGS = {
    "es": {"M": "istas ores ajes antes entes ales eles iles oles ones anes ismos ista ismo aje or ante ente al el il ol ón án os o",
           "F": "ciones siones dades tades tudes umbres ción sión dad tad tud umbre as a",
           "?": "mos mas ma"},
    "pt": {"M": "istas ores antes entes ais éis óis ões ismos ista ismo or ante ente al el ol ão os o",
           "F": "ções sões stões dades tudes gens ção são stão dade tude gem as a",
           "?": "mos mas ma"},
}

# No noun is an exception of these endings, and some entries of Wikidata are wrong.
CERTAIN = "(ción|ciones|sión|siones|dad|dades|tud|tudes|ção|ções|dade)$"

ARTICLES = {
    "es": {"M": "el los un unos del al este estos ese esos", "F": "la las una unas esta estas esa esas"},
    "pt": {"M": "o os um uns do dos no nos ao aos pelo pelos este estes esse esses",
           "F": "a as uma umas da das na nas à às pela pelas esta estas essa essas"},
}

OWN = {
    "es": {
        "M": """
            abdomen abogado abrelatas abril abuelo accidente aceite adverbio aeropuerto afán aguacate
            ajedrez ajo ajuste alacrán alambre albornoz alcalde alcance alcohol aldehído alfiler alférez
            alicate alquiler altar alumno animal antifaz análisis anís aprendizaje arancel arnés array
            arrecife arroz arsenal as ataque atril autobús automóvil autor avance avión azote baile balance
            balón bar barril barón bebé bigote billar billete billón bisturí bit bloque blíster bol boletín
            bolígrafo borde bosque bote botón brazo broche brote buey bug bumerán buque burdel bus byte
            caballo cable café caimán cajón calcetín callejón camión camote campeón campus canal cantón
            capitán capítulo caracol carrusel cartel cartón carácter cascabel casete cauce cañón celular
            centavo cereal champú chef cheque chip chiste chocolate choque chófer cincel cine cinturón
            ciprés cisne clan clavel clavo clic cliente clima club cluster clúster coche cofre cojín colchón
            colibrí collar combate comité commit compadre compás conde consumo continente contraste control
            convoy corazón corcel coronel cosmos coste crimen cristal cromosoma cráter cuaderno cuadrado
            cuadro cuartel cuate cubo cumpleaños cáncer césped círculo cóctel cómic dado danés debate
            decimal dedo delfín derroche desastre desfile detalle diagrama diente dilema dique disco disfraz
            disparate divisor doctor dolmen dosel dragón drama driver duque dátil día dólar eclipse eje
            electrón elote email embalse emblema empate enlace escalón escote español espejo espíritu
            esquema esquí estanque estrés estándar euro examen fan fantasma farol ferrocarril festín fiel
            filete filme fin flan fotón francés frijol funeral fusil futbolista fósil gabán garaje
            gas gato gen germen gigabyte gol golf golpe gorrión grado grafeno grafo gramo guardabosques
            guion guión haz hermano hijo himen hogar holograma hombre hospital hotel hueso huevo huracán
            huésped idioma iglú imán informe ingeniero inglés inmueble interés ion ión jabalí jabón jamón
            japonés jardín jefe jersey joven jueves juez jugador juguete kilo kilobyte kilogramo kilómetro
            kiosco lado ladrón laurel lavaplatos lector lema león libro limón lince link litro log lote
            lugar lunes lápiz láser líder límite líquen maestro maletín mamut manantial maniquí mantel mapa
            mar marqués martes martillo maíz megabyte melocotón melón mensaje menú mes metal metro microbús
            millón mineral minuto misil miércoles monte montón mueble máster máximo médico móvil múltiplo
            músculo neutrón nivel niño noble nombre norte néctar oasis ojo orangután origen padre padrón
            paisaje pan panal panel pantalón papel papá paquete par paracaídas paraguas parque pastel patrón
            pavo peaje peatón pedal pentagrama pepino perfil perfume perro pesar peso pez pie pilar pincel
            plan planeta plantel plato poema polen polinomio pollo porcentaje portal portugués post poste
            postre pote primo problema profesor programa pronombre protón proyectil pueblo puente pulmón
            punto puré párrafo píxel póster quark quilate quiosco radar rascacielos ratón rebote refrán
            remate reproche reptil rescate resumen rey riel rincón ritmo riñón roble rol romance rubí récord
            régimen sable salón saque sastre satélite sauce script segundo sensor servidor show sillín
            sillón sistema slide smartphone sobrenombre sofá sol sultán sur síntoma tabú talle taller talón
            tanque telegrama tema teorema terabyte textil ticket tigre timbre tobogán token tomate tonel
            tope tornillo tour traje tramo transporte tranvía traste tren tribunal trillón triángulo trote
            tráiler trámite tweet té técnico tío títere túnel uniforme valle varón vaso verbo verso viaje
            video vidrio vientre viernes violín virus volcán volumen váter vértice zapato álbum ángel
            ángulo árbol átomo éster ítem ómnibus órgano""",
        "F": """
            abadía abeja abogada abuela acción aceituna acera actriz aeronave aguja alarma alfombra alma
            almendra almohada alumna ambulancia ameba amiga antena apertura app araña ardilla arena arma
            arteria asamblea audiencia autopista ave avenida ayuda bacteria bailarina bala ballena banana
            banda bandera barbilla barca base batalla bañera beca berenjena biblioteca bicicleta
            billetera bisagra blusa boca boda bolsa bomba bota botella broma bufanda butaca cabra
            cadena caja calabaza calle caloría cama camioneta camisa camiseta canasta cancha canción capa
            capilla cara caricia caries carne carrera carretera carta cartera casa catedral categoría
            catástrofe cebolla cebra ceja centésima ceremonia cereza chaqueta chica cicatriz científica
            cifra cima cinta ciruela cita clase clave clínica cocina codorniz cola coliflor colina columna
            comedia comilla comunión conexión consola consonante constante copa corbata cordillera corona
            corriente cosa costilla costumbre credencial crema crisis cruz cuchara cucharada cucharadita
            cuenca cuenta cuerda cuestión cueva cumbre cuota curva cámara cápsula cárcel célula dama
            democracia derivada derrota deuda diabetes diadema diagonal diferencia digestión dinastía
            distancia diócesis docena doctora doctrina dosis ducha duda década décima empresa encuesta
            enfermera enseñanza entrada entrevista enzima era escalera escena escritora escritura escuela
            escultura esfera esgrima espada espalda especie espina espinaca espiral esposa esquina
            estrategia estrella estrofa etapa fachada factura falda falta fama familia farmacia fase fe
            fecha fiebre fiesta figura fila filosofía firma flecha flexión flor flota foca forma foto
            fotografía fractura franja frase fresa frontera fruta fuente fábrica fábula fórmula galaxia
            galleta gallina gama garganta gata gema gente gestión gira glándula goma gorra gota gráfica grúa
            guerra hambre harina hectárea herencia herida hermana hierba hija hipérbola hipótesis historia
            hoja hora hormiga hormona hélice idea iglesia imagen imaginación incógnita influencia ingeniera
            inicial isla jarra jeringa jirafa jugada junta labor laguna lancha lanza lata leche lechuga
            legión legumbre lengua lenteja letra ley leyenda libra liebre liga linterna lista llamada llanta
            llave loma lombriz lumbre luna luz lágrima lámpara línea madre maestra maleta manera mano manta
            manzana marca marcha margarita mariposa masa mascota matriz medalla media medida mejilla memoria
            mente mesa meta metamorfosis mezcla miel milla millonada milésima mina misa mitología mochila
            molécula moneda montaña mora mosca moto motocicleta muchacha muchedumbre muerte muestra mujer
            multa muralla muñeca máxima médica naranja nariz nave nebulosa neurona nieta nieve niña noche
            norma nota noticia novela novia nube nuez oficina onza opinión oreja orquesta oveja palabra
            palanca palma palmera paloma pantalla pantera papaya parada pared pareja parroquia parte partida
            partícula parábola pastilla pata patata patente paz pelea pelota película península pera perdiz
            perra persona pestaña piedra piel pierna pieza pila pintora pintura pirámide pista pizca piña
            planta plataforma playa plaza pluma poesía polea política portada potencia pradera pregunta
            prima princesa profesora prole proteína provincia prueba puerta pulgada página quiche quincena
            rama rana raqueta rata raya razón raíz rebelión recta red reflexión reforma región regla reina
            religión renta reserva respuesta reunión revista rima roca rodilla rosa rueda sal sala salida
            sandía sangre sazón secretaria secretaría secuencia sed sede selva semana semilla serie
            serpiente señal señora sierra silla sobrina sonrisa sucursal suegra suerte sugerencia suite suma
            superbacteria superficie sustancia sábana sílaba síntesis tabla tableta tangente tarea tarjeta
            tasa taza tecla tela temperatura tendencia teoría tesis tienda tierra tilde toalla tonelada
            torre torta tortilla tortuga trama tribu tuberculosis tuerca turbina táctica técnica tía unión
            uva uña vaca vacuna variable variante vecina vejez vela vena ventana vertiente vez victoria
            villa visita vitamina viuda vivienda vocal voz vuelta vértebra víctima yarda yema zanahoria
            zapatilla águila élite época índole ópera órbita""",
        "?": """
            acróbata alienígena aristócrata artes atleta autócrata azteca batería belga burócrata cabeza
            camarada capital celta centinela central cineasta colega coma cometa compatriota corte croata
            cruce cura cólera demo demócrata editorial espía filial final frente gimnasta guardaespaldas
            guardameta guardia guía hipócrita homicida inca indígena israelita jesuita margen mañana mecenas
            mezzosoprano monarca moral moscovita orden papa patriota pediatra pendiente persa policía
            psicópata psiquiatra radio recluta socialdemócrata soprano suicida tecnócrata terapeuta terminal
            vietnamita vigía virgen web""",
    },
    "pt": {
        "M": """
            abacaxi abacate abril acidente adversário advogado advérbio alcance alemão algodão algoz alho alicate
            almanaque altar aluno ambiente ancião anel animal ano anzol anão apetite app apêndice ar armazém
            array arroz arsenal artesão ataque atlas atum automóvel avião avô açougue açúcar baile balanço
            balcão balão bambu bangalô bar barbante barril barão batom baú bebê bidê bife bigode bilhete
            bilhão biscoito bit bloque bode bombom boné bosque bote botão brasil brasão braço bug byte bônus
            cachorro caderno café cais caju camarão caminhão campeão camponês campus canal canil capitão
            capuz capítulo caracol cardume cartaz cartão carvão caráter casal cavalo celular centavo
            centímetro cereal chafariz chalé chapéu chefe cheque chiclete chip chocolate choque chá chão
            ciclone cidadão cliente clima clique clone cluster coeficiente colar colchão colete combate
            combustível cometa comitê commit comprimido conde cone continente contraste controle contêiner
            convite copo coração cordão coronel costume cotovelo crachá creme crime cristal cristão
            cromossomo crítico cubo cupom cálice câncer cão céu círculo dado debate decimal decote dedal
            dedo degrau dente desgaste destaque detalhe detergente deus dia diagrama diamante dilema
            dirigível distrito divisor dom dote download dragão drama driver duque dólar e-mail elefante
            elétron email emblema empate engenheiro envelope escrivão espelho esporte esquema estoque euro
            exame expoente farol feijão feixe filho filhote filme foguete fogão fone frame francês frango
            freezer freguês fubá funil furacão fusível futebol fuzil fórum fóssil fóton gabinete galope
            galão game garçom gato gigabyte gol golpe grafo grau grão guindaste gás hambúrguer hardware
            heroísmo holograma homem hospital hotel hóspede iate idioma imóvel incidente inglês ingrediente
            ingresso instante interesse irmão item jacaré jantar japonês jejum jogador jornal joule jovem
            judô juiz kilobyte kit lado ladrão lance lar legume leite lema leme lençol leque leste leão like
            limite limão link litoral litro livro log lote lugar lápis líder macacão macarrão mamão mangá
            mapa mar marrom martelo megabyte melão menino menu mestre metal metro metrô microfone micrograma
            milagre milhão miligrama mililitro milímetro mineral minuto molar montante mote museu médico mês
            míssil móvel múltiplo músculo newton nome norte nêutron nível oeste olho osso ovo pacote padre
            padrão pagode painel palpite papel papá par parafuso parente parque parágrafo pastel patrão
            pavão país pedal pedágio peixe pente pepino perfil perfume peru peso peão picolé pilar pincel
            pires pixel planeta plano plugue pneu poema polegar polinômio pomar portal porte português
            portão post poste pote prato prego presidente primo professor programa projétil pronome príncipe
            próton pulmão purê pão pé pôster quadrado quadrante quadro quarteirão quilate quilo quilograma
            quilômetro quintal quociente radar ranking rapaz real rebite recife recipiente recorde recorte
            refém regime relance repórter resgate restaurante robô romance réptil réu sabonete sabão salão
            sanduíche sangue sapato satélite script segundo sertão servidor setor show sinal single sintoma
            sistema site slide smartphone sobrenome sofrimento software sofá sol solar som sorvete sotaque
            suporte sótão tabu tanque tapete tatu telefone telegrama telejornal tema teorema terabyte teste
            tigre time tio token tom tomate toque trailer traje transporte trem tribunal tricô
            tridente trilhão triângulo troféu truque tubarão turbante tweet técnico tênis tíquete túnel
            uniforme urubu vagão vale varal verbo verniz verso verão videoclipe vidro vinagre violão viés
            volt volume vulcão vértice véu vídeo vírus watt xadrez xarope zíper álbum ápice ás átomo ângulo
            éter índice íon órgão ônibus ônus""",
        "F": """
            abelha abóbora adesão advogada agulha agência alavanca alface aliança alma altura aluna
            ambulância ameixa amiga amora amostra amêndoa antena análise aranha areia arma artéria atriz
            avelã avenida avó azeitona ação bactéria bagagem bailarina bala baleia banana banda bandeira
            barca barra base batalha batata bateria berinjela biblioteca bicicleta bissetriz blusa boca bola
            bolsa bomba borboleta bota bênção cabeça cadeira cadela caloria cama camada camisa
            camiseta candidata cantora capa capela carne carreira carta carteira casa catedral categoria
            catálise causa caverna cebola cena cenoura cerimônia cesta chama chamada chave chegada cicatriz
            cifra ciência classe clínica cobertura codorniz coisa colher colherada colina coluna comissão
            companhia comédia conclusão conexão conta cor coragem corda coroa corrente corrida costela cota
            cozinha credencial crise cruz crítica curva cápsula câmera célula cútis dama data decisão defesa
            derivada derrota desordem diagonal diferença digestão dimensão dinastia diocese diretriz
            distância ditadura divisão dor dose doutora doutrina dupla década dívida dúvida dúzia eletrólise
            elipse elite empresa enchente energia enfermeira engenheira entrada entrevista enzima equação
            equipa equipe era erosão erva escada escala escola escritora escultura escuridão esfera espada
            espiral esposa espécie esquina estante estação estiagem estima estirpe estrada estratégia
            estreia estrela etapa exclusão explosão expressão extensão face faixa falha falta fama família
            farinha farmácia fase fatia fatura febre ferida ferrugem festa figura fila filha filial firma
            fita flecha flexão flor foca foice folha fonte forma formiga fortaleza foto fotografia franquia
            frase fratura fração frequência fronteira frota fruta fuligem função fusão fábrica fé fórmula
            galinha galáxia garagem garganta garrafa gata gema gestante gestão girafa gota gravadora gravata
            greve gripe guerra herança hipotenusa hipótese história hora hortelã hélice ideia igreja ilha
            ilusão imagem imperatriz importância inclusão influência interface internet irmã janela jaqueta
            jarda jarra jogada lagoa lama lancha lanterna lança laranja lata lebre legião lei lenda lente
            lentilha lesma letra libra liga linha lista lição loja lua luta luz lágrima lâmpada lã língua
            madeira madrugada mala maneira manhã mansão marca marcha margem maré massa matriz maçã medalha
            mediatriz medicina medida meia melancia memória menina mensagem mente mercê mesa meta metade
            milha missão mistura mochila moeda molécula montanha moradia morte mosca moto moça mulher multa
            multidão muralha mãe mão médica mídia namorada nave neta neve noite norma nota notícia novela
            noz nuvem obra-prima ocasião onça opinião ordem orelha origem orquestra ovelha overdose paixão
            palavra palma palmeira parada parcela parede parte partida partícula parábola paróquia pastilha
            pata patente paz pedra pele pelve pensão penugem península pera perda perdiz pergunta perna
            pesquisa pessoa peça pilha pintora pintura pirâmide pista pitada planta plataforma pluma
            polegada poltrona política ponte porcentagem porta posse potência praia precisão
            pressão prima princesa prisão professora profissão proteína prova província prótese página
            quadra questão quinzena rainha raiz rata razão raça rebelião rede referência reflexão reforma
            região regra religião renda reserva residência resistência resposta reta reunião revista rima
            rocha roda romã rosa rã ré sacola saia sala saudade saída sebe secretária sede selva semana
            semente senhora sequência seringa serpente serra sessão sobrinha sogra solidão soma sorte string
            substância sugestão superfície série sílaba síntese tabela tag tangente tarefa tartaruga taxa
            taça tecla tecnologia tela telenovela televisão temperatura tendência tensão tentativa teoria
            terra tese tia toalha tonelada torre torta tosse trama tribo tropa turbina turma turnê técnica
            unha união uva vaca vacina vaga vantagem variante variável veia vela venda versão vertente
            vertigem vez viagem vila visita visão vitamina vitória vizinha vogal volta voz vítima xícara
            zebra águia árvore época ópera órbita""",
        "?": """
            aristocrata astronauta atleta belga burocrata cabra caixa capital cara celta cineasta colega
            compatriota corte crescente croata cura democrata diplomata editorial espia final ginasta
            grafite grama guarda guia hipócrita homicida idiota indígena internauta jesuíta lateral lotação
            moral moscovita papa patriota pediatra personagem poliglota polícia praça recruta rádio
            segurança soprano suicida tecnocrata terapeuta thread troglodita vietnamita""",
    },
}


def fetch(folder, name, url, accept="*/*"):
    file = folder / name
    if not file.exists():
        request = urllib.request.Request(url, headers={"User-Agent": "noun-gender-list/1.0", "Accept": accept})
        with urllib.request.urlopen(request, timeout=120) as answer:
            file.write_bytes(answer.read())
    return file.read_text()


def flat(word):
    """`word` with no accent on its last vowel: "patrón", as in "patrona"."""
    return re.sub("[áéíóúêâ](?=[^aeo]?$)", lambda one: "aeiouea"["áéíóúêâ".index(one[0])], word)


def query(folder, name, text):
    url = "https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": text})
    return list(csv.DictReader(io.StringIO(fetch(folder, name, url, "text/csv"))))


def ending(word, language):
    """The gender from the ending of `word`, with the longest ending first."""
    fits = [(len(end), gender) for gender, ends in ENDINGS[language].items() for end in ends.split()
            if word.endswith(end) and len(word) > len(end)]
    return max(fits)[1] if fits else "?"


def plural(word, language):
    """The regular plural of `word`."""
    return portuguese_plural(word) if language == "pt" else spanish_plural(word)


def spanish_plural(word):
    """The regular plural."""
    if word[-1] in "aeiouáéótkgpcbmf":
        return word + "s"
    if word[-1] == "s" and word[-2] in "aeiou" and len(word) > 3:
        return word
    irregular = {"examen": "exámenes", "origen": "orígenes", "joven": "jóvenes", "imagen": "imágenes",
                 "volumen": "volúmenes", "resumen": "resúmenes", "virgen": "vírgenes", "germen": "gérmenes",
                 "crimen": "crímenes", "régimen": "regímenes", "margen": "márgenes", "orden": "órdenes", "carácter": "caracteres"}
    return irregular.get(word) or (word[:-1] + "ces" if word[-1] == "z" else flat(word) + "es")


def portuguese_plural(word):
    """The regular plural: nearly no Portuguese lexeme has its forms."""
    irregular = {"mão": "mãos", "grão": "grãos", "irmão": "irmãos", "cidadão": "cidadãos", "cristão": "cristãos",
                 "órgão": "órgãos", "sótão": "sótãos", "bênção": "bênçãos", "chão": "chãos", "artesão": "artesãos",
                 "pão": "pães", "cão": "cães", "alemão": "alemães", "capitão": "capitães", "escrivão": "escrivães",
                 "mal": "males", "mel": "méis", "gol": "gols", "réptil": "répteis", "projétil": "projéteis",
                 "fóssil": "fósseis", "míssil": "mísseis", "caráter": "caracteres", "país": "países",
                 "juiz": "juízes", "raiz": "raízes", "deus": "deuses"}
    if word in irregular:
        return irregular[word]
    for end, plural in [("ão", "ões"), ("m", "ns"), ("il", "is"), ("ol", "óis"), ("l", "is")]:
        if word.endswith(end):
            stem = word[:-len(end)]
            if word.endswith("el"):
                return word[:-2] + ("eis" if re.search("[áéíóúâêô]", word[:-2]) else "éis")
            return stem + plural
    if len(word) > 1 and word.endswith("s"):
        return flat(word) + "es" if word[-2] in "êéáí" else word
    return word + "es" if word[-1] in "rz" else word + "s"


def genders(folder, language):
    """Each form of a noun, with the gender of each of its lexemes."""
    lexemes = collections.defaultdict(lambda: (set(), set()))
    for row in query(folder, f"nouns-{language}.csv", NOUNS.format(LANGUAGES[language])):
        gender = row["g"].rsplit("/")[-1]
        found, forms = lexemes[row["l"], row["lemma"].lower()]
        found |= set("MF") if gender in COMMON else {"M" if gender == MASCULINE else "F"}
        forms |= {row["lemma"].lower()} | ({row["r"].lower()} if row["r"] and language == "es" else set())
    out = collections.defaultdict(set)
    for (_, lemma), (found, forms) in lexemes.items():
        if language == "pt":
            forms |= {portuguese_plural(lemma)}
        for form in forms:
            if not re.fullmatch(r"[a-záéíóúâêôãõàüñç-]{2,}", form):
                continue
            if found == {"M", "F"}:
                # One noun for a man and a woman: "hija" is feminine, and "estudiantes" is masculine for a group. "atletas" is not known.
                pair = re.fullmatch(r"(.+)as?", form)
                feminine = pair and {pair[1] + end for end in ("o", "", "e")} & {flat(one) for one in forms}
                other = "F" if feminine else "?" if pair and not form.endswith(("ista", "istas")) else "M"
                out[form].add(other)
            else:
                out[form] |= found
    return out


def plural_forms(nouns, language):
    """The forms of `nouns` that are a plural of another one."""
    if language == "pt":
        return {portuguese_plural(word) for word in nouns if portuguese_plural(word) != word}
    plain = str.maketrans("áéíóú", "aeiou")
    singular = {word.translate(plain) for word in nouns}
    ends = {word: {word[:-1], word[:-2], word[:-3] + "z"} for word in nouns if word[-1] == "s"}
    return {word for word, found in ends.items() if {one.translate(plain) for one in found} & singular}


def main():
    folder = pathlib.Path(sys.argv[1])
    for language, code in LANGUAGES.items():
        nouns = genders(folder, language)
        verbs = {row["r"].lower() for row in query(folder, f"verbs-{language}.csv",
                                                   VERBS.format(code, THIRD_PERSON[language]))}
        voice = "https://raw.githubusercontent.com/common-voice/common-voice/main/server/data/"
        sentences = fetch(folder, f"voice-{language}.txt", f"{voice}{language}/sentence-collector.txt")
        after = {gender: collections.Counter() for gender in "MF"}
        count = collections.Counter()
        articles = {word: gender for gender, words in ARTICLES[language].items() for word in words.split()}
        for line in sentences.lower().splitlines():
            words = re.findall(r"[a-záéíóúâêôãõàüñç-]+", line)
            count.update(words)
            for before, word in zip(words, words[1:]):
                if before in articles:
                    after[articles[before]][word] += 1
        own = {word: gender for gender, words in OWN[language].items() for word in words.split()}
        everyday = set(own)
        own |= {plural(word, language): gender for word, gender in own.items()}
        everyday = set(own)
        own |= {plural(word, language): gender for word, gender in own.items()}
        everyday = set(own)
        own |= {plural(word, language): gender for word, gender in own.items()}
        plurals = plural_forms(nouns, language)
        lines = {mark: [] for mark in "MF?1V"}
        for word in sorted(set(nouns) | set(own)):
            masculine, feminine = after["M"][word], after["F"][word]
            gender = own.get(word)
            if gender is None and re.search(CERTAIN, word):
                continue
            if gender is None:
                found = nouns[word]
                gender = next(iter(found)) if len(found) == 1 else "?"
                if len(found) > 1 and masculine + feminine >= 4:
                    share = masculine / (masculine + feminine)
                    gender = "M" if share > .93 else "F" if share < .07 else gender
            articled = masculine + feminine
            common = word in everyday or articled >= max(1, .3 * count[word])
            # A rare noun with no clear ending is refused, so the list does not need it.
            seen = count[word] or word in own
            if ending(word, language) != gender and (seen or ending(word, language) != "?" and gender != "?"):
                lines[gender].append(word)
            if not common:
                continue
            if word not in plurals and word[-1] == "a" and word not in lines[gender][-1:] and gender != "?" and word not in verbs:
                lines["1"].append(word)
            if word not in plurals and gender != "?" and word in verbs:
                lines["V"].append(word)
        text = "".join(f"{gender} {' '.join(words)}\n" for gender, words in lines.items())
        (HERE.parent / f"src/nouns-{language}.txt").write_text(text)
        print(language, {gender: len(words) for gender, words in lines.items()}, len(text), "bytes")


main()
