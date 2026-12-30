"""Як із запитання складається відповідь.

answer() не викликає моделей сама. Вона просить про кожен крок через yield, а виконує його той,
хто її запустив: сервер (rag_bot.py) або демо в браузері (frontend/src/browser). Правила в обох ті самі.
"""
import re

from passages import split_sentences

FOUND = 10  # стільки найближчих уривків друга модель читає разом із запитанням
SHOWN = 5  # стільки показує сторінка, коли відповідь складено без мовної моделі
# Нижча оцінка найкращого уривка означає «у тексті цього немає». Число підібрано на частині "tune" з demo/questions.json
NOT_FOUND = -1.5
NONE = "НЕМАЄ"  # так мовна модель каже, що відповіді немає


def unknown_names(question, text):
    """Власні назви із запитання, яких немає ніде в тексті. Перше слово речення має велику літеру завжди, його пропущено."""
    words = set(re.findall(r"[^\W\d_][\w']*", text.replace("’", "'")))
    question = question.replace("’", "'")
    names = [w[0] for w in list(re.finditer(r"[^\W\d_][\w']{2,}", question))[1:]
             if w[0][0].isupper() and not w[0].isupper() and not re.search(r"[.!?…]\s*$", question[:w.start()])]

    def known(name):
        if name.isascii():
            return any(word.lower().startswith(name.lower().removesuffix("'s")[:6]) for word in words)
        # Українська назва змінює закінчення («Корея», «Кореї») і дає прикметники («корейський»)
        return any(word[:3] == name[:3] and word.startswith(name[:-2][:5]) and abs(len(word) - len(name)) <= 2
                   or word.startswith(name.lower()[:5]) for word in words)

    return [name for name in dict.fromkeys(names) if not known(name)]


def best(scores):
    return max(range(len(scores)), key=scores.__getitem__)


def answer(question, text, has_model):
    """Крок за кроком будує {"answer", "sources"}. Без відповіді в тексті "answer" дорівнює None,
    а "unknown" перелічує назви із запитання, яких у тексті немає.

    Кроки: ("search", запитання, скільки) -> уривки, ("rank", запитання, тексти) -> оцінки,
    ("write", запитання, уривки) -> текст мовної моделі.
    """
    found = yield "search", question, FOUND
    scores = yield "rank", question, [f"{p['section']}. {p['text']}" for p in found]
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
    unknown = unknown_names(question, text)
    if max(scores) < NOT_FOUND or unknown:
        return {"answer": None, "sources": sources, "unknown": unknown}
    # Одне речення з двох найкращих уривків, слово в слово. Важить і оцінка речення, і оцінка його уривка
    top = sorted(scores, reverse=True)
    sentences = [(n, s) for n, source in enumerate(sources[:2]) for s in split_sentences(source["text"])]
    scores = yield "rank", question, [s for _, s in sentences]
    n, sentence = sentences[best([score + top[n] for score, (n, _) in zip(scores, sentences)])]
    sources[n]["quotes"].append(sentence)
    left, right = "«»" if re.search("[а-яіїєґ]", sentence) else "“”"
    return {"answer": f"{left}{sentence}{right} [{n + 1}]", "sources": sources}
