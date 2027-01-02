"""Як із запитання складається відповідь.

answer() не викликає моделей сама. Вона просить про кожен крок через yield, а виконує його той,
хто її запустив: сервер (rag_bot.py) або демо в браузері (frontend/src/browser). Правила в обох ті самі.
"""
import re
from difflib import get_close_matches

from passages import split_sentences

FOUND = 10  # стільки найближчих уривків друга модель читає разом із запитанням
SHOWN = 5  # стільки показує сторінка, коли відповідь складено без мовної моделі
# Нижча оцінка найкращого уривка означає «у тексті цього немає». Число підібрано на частині "tune" з demo/questions.json
NOT_FOUND = -1.5
# Речення, яке випередило наступне менш ніж на стільки, може бути й не відповіддю. Підібрано там само
MARGIN = 3
# Дата є в багатьох реченнях, тому на «коли» впевнено відповідає лише уривок із такою оцінкою. Підібрано там само
DATE_FOUND = 1
NONE = "НЕМАЄ"  # так мовна модель каже, що відповіді немає

WHEN = re.compile(r"\b(when|(what|which) (year|date|day|month)|коли|(яко(го|му)|котрого|який) (року|році|рік|числа|дня))\b", re.I)
DATED = re.compile(r"\d|\bsame (day|year)|\bтого (ж|самого) (дня|року)", re.I)
YEAR = re.compile(r"\b\d{4}\b")
# Моделі не розрізняють «коли почалося» і «коли закінчилося»: обидва речення про ту саму подію
BEGINNING = re.compile(r"\b(beg[aiu]n|start|found|creat|appear|establish|buil[dt]|launch|introduc|sign"
                       r"|поча[лв]|почин|створ|засн|виник|поста[лв]|з['’]яв|збуд|звел|запров|запуст|підпис)", re.I)
END = re.compile(r"\b(end|fall|fell|dissol|finish|collaps|ceas|lift|armistice|break up|stopped|stop \w+ing|(stop|over)\W*$"
                 r"|закінч|заверш|впа[лв]|падін|розпа|розпу|припин|знял|перемир|скасув)", re.I)
# Так само вони плутають першого з останнім, першу людину з першою жінкою, «відкрили» із «закрили»
FIRST, LAST, OPENED, CLOSED = r"first\b|перш", r"last (?=\w)|останн", "open|відкри", r"clos(ed?|ing)\b|закри|перекри"
OPPOSITE = ((FIRST, LAST), (LAST, FIRST), (OPENED, CLOSED), (CLOSED, OPENED),
            (r"first\b(?! wom)|перш\w*\b(?! жін)", "wom[ae]n|жін[ко]"))  # (про що питають, про що речення)
# На запитання про народження чи смерть впевнено відповідає лише речення, яке про це каже
LIFE = (r"born\b|birth|народи[влт]|народж|уродж", r"die[ds]?\b|dead|death|kill|помер|загин|вби[влт]|смерт")
# Таке речення не зрозуміле без попереднього
REFERS = re.compile(r"(((In|On|At) the|The) same|That is why|This|That|It|Its|He|His|She|Her|They|Their"
                    r"|Т(ого|ієї|им) (ж|самого|самої)|Тому|Ц(ей|я|е|і|ього)|Його|Її|Їх|Він|Вона|Вони)\b")
# Людина пише повну назву, а в тексті вона може бути лише скорочена
SAME = (("Soviet Union", "USSR"), ("(Great )?Britain", "United Kingdom"), (r"Радянськ\w+ Союз\w*", "СРСР"))


def respell(question, text):
    """(запитання з назвами так, як їх пише текст, назви, яких у тексті немає). Перше слово речення має велику літеру завжди, його пропущено."""
    text, question = text.replace("’", "'"), question.replace("’", "'")
    for name, same in SAME:
        if same in text and not re.search(name, text):
            question = re.sub(rf"\b{name}\b", same, question)
    words = set(re.findall(r"[^\W\d_][\w']*", text))
    names = [w[0] for w in list(re.finditer(r"[^\W\d_][\w']{2,}", question))[1:]
             if w[0][0].isupper() and not w[0].isupper() and not re.search(r"[.!?…]\s*$", question[:w.start()])]

    def known(name):
        if name.isascii():
            return any(word.lower().startswith(name.lower().removesuffix("'s")[:6]) for word in words)
        # Українська назва змінює закінчення («Корея», «Кореї») і дає прикметники («корейський», «Чорнобильський»)
        return any(word[:3] == name[:3] and word.startswith(name[:-2][:5]) and abs(len(word) - len(name)) <= 2
                   or len(name) > 6 and word.startswith(name[:-2])
                   or word.startswith(name.lower()[:5]) for word in words)

    sound = lambda word: word.lower().translate({ord("y"): "i", ord("и"): "і"})  # noqa: E731
    spelled = {sound(word): word for word in words if word[0].isupper()}
    unknown = []
    for name in dict.fromkeys(names):
        if known(name):
            continue
        # Pripyat і Prypiat, Chernobyl і Chornobyl, але не Austria і Australia
        if close := get_close_matches(sound(name), [s for s in spelled if abs(len(s) - len(name)) < 2], 1, .85):
            question = question.replace(name, spelled[close[0]])
        else:
            unknown.append(name)
    return question, unknown


def direction(text):
    """Про початок (1) чи про кінець (-1) тут сказано."""
    return -1 if END.search(text) else 1 if BEGINNING.search(text) else 0


def has(words, text):
    return bool(re.search(rf"\b({words})", text, re.I))


def opposite(asked, sentence):
    """Питають про одне, а речення лише про протилежне."""
    return any(has(one, asked) and not has(two, asked) and has(two, sentence) and not has(one, sentence) for one, two in OPPOSITE)


def before(sentence, text, when):
    """Попереднє речення уривка, коли без нього не зрозуміло, про що мова або якого року це було."""
    sentences = split_sentences(text)
    earlier = sentences[:sentences.index(sentence)]
    if when and not YEAR.search(sentence):
        for n, other in enumerate(reversed(earlier)):
            if YEAR.search(other):
                return f"{other} …" if n else other
    return earlier[-1] if earlier and REFERS.match(sentence) else ""


def best(scores):
    return max(range(len(scores)), key=scores.__getitem__)


def answer(question, text, has_model):
    """Крок за кроком будує {"answer", "sources"}. Без відповіді в тексті "answer" дорівнює None,
    а "unknown" перелічує назви із запитання, яких у тексті немає.

    Відповідь без мовної моделі це речення тексту. Коли "sure" дорівнює False, речень два: яке з них відповідає,
    з оцінок не видно. "context" має для кожного речення попереднє або порожній рядок.

    Кроки: ("search", запитання, скільки) -> уривки, ("rank", запитання, тексти) -> оцінки,
    ("write", запитання, уривки) -> текст мовної моделі.
    """
    if not re.search(r"\b\w{1,40}\b", question):  # «???», смайлик або сотні літер поспіль
        return {"answer": None, "sources": []}
    asked, unknown = respell(question, text)
    found = yield "search", asked, FOUND
    scores = yield "rank", asked, [f"{p['section']}. {p['text']}" for p in found]
    sources = [{**found[i], "quotes": []} for i in sorted(range(len(found)), key=lambda i: -scores[i])]

    if has_model:
        written = yield "write", question, sources
        if NONE in written.upper()[:10]:
            return {"answer": None, "sources": sources}
        written = re.sub(r"\[(\d+(?:\s*,\s*\d+)+)\]", lambda m: "".join(f"[{n}]" for n in re.findall(r"\d+", m[1])), written)
        written = re.sub(r" ?\[(\d+)\]", lambda m: m[0] if 0 < int(m[1]) <= len(sources) else "", written)
        for claim in split_sentences(written):
            for n in dict.fromkeys(re.findall(r"\[(\d+)\]", claim)):
                source = sources[int(n) - 1]
                sentences = split_sentences(source["text"])
                scores = yield "rank", re.sub(r" ?\[\d+\]", "", claim), sentences
                source["quotes"].append(sentences[best(scores)])
        return {"answer": written, "sources": sources}

    sources = sources[:SHOWN]
    if max(scores) < NOT_FOUND or unknown:
        return {"answer": None, "sources": sources, "unknown": unknown}
    # Речення з трьох найкращих уривків, слово в слово. Важить і оцінка речення, і оцінка його уривка
    top, when = sorted(scores, reverse=True), WHEN.search(asked)
    sentences = [(s, n) for n, source in enumerate(sources[:3]) for s in split_sentences(source["text"])]
    if when:  # на «коли» відповідає лише речення з датою
        sentences = [(s, n) for s, n in sentences if DATED.search(s)] or sentences
    fits = yield "rank", asked, [s for s, _ in sentences]
    points = [fit + top[n] - MARGIN * opposite(asked, s) for fit, (s, n) in zip(fits, sentences)]
    if when:
        points = [p + bool(YEAR.search(s)) + MARGIN * direction(asked) * direction(s) for p, (s, _) in zip(points, sentences)]
    # Сусідні уривки мають спільні речення, тому однакові рахуємо раз
    order = sorted(range(len(sentences)), key=lambda i: -points[i])
    order = [i for k, i in enumerate(order) if sentences[i][0] not in [sentences[j][0] for j in order[:k]]]
    # Відповідь беремо з двох найкращих уривків, третій дає лише друге речення, коли певності немає
    first = next((i for i in order if sentences[i][1] < 2), order[0])
    order.sort(key=lambda i: i != first)
    answered = sentences[first][0]
    sure = points[first] - (points[order[1]] if len(order) > 1 else 0) >= MARGIN and not opposite(asked, answered)
    sure = sure and all(has(words, answered) for words in LIFE if has(words, asked))
    if when:
        # Питають про початок чи кінець, а речення про це не каже: вірити йому можна, лише коли воно й саме добре підходить
        sure = sure and top[0] >= DATE_FOUND and (fits[first] >= MARGIN or not direction(asked) or direction(answered) != 0)
    quoted, context, told = [], [], ""
    for i in order:
        sentence, n = sentences[i]
        if sentence in told:  # уже показане перед першим реченням
            continue
        earlier = before(sentence, sources[n]["text"], when)
        context.append("" if earlier.removesuffix(" …") in told else earlier)
        told += context[-1] + sentence
        sources[n]["quotes"].append(sentence)
        left, right = "«»" if re.search("[а-яіїєґ]", sentence) else "“”"
        quoted.append(f"{left}{sentence}{right} [{n + 1}]")
        if sure or len(quoted) == 2:
            break
    return {"answer": "\n".join(quoted), "sources": sources, "sure": sure, "context": context}
