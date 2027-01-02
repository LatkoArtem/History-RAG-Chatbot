"""Перевірка на демо-текстах: чи знайдено потрібний уривок, чи відповідь містить факт і чи відмовляє, коли відповіді немає.

    python backend/check_answers.py          частина "tune": на ній підібрано NOT_FOUND, MARGIN і правила для запитань «коли»
    python backend/check_answers.py test     запитання, яких не бачили, коли підбирали NOT_FOUND
    python backend/check_answers.py plain    прості запитання, складені до правил «коли» і MARGIN. Одне з них показало помилку, яку виправили
    python backend/check_answers.py fresh    прості запитання, складені до OPPOSITE і решти останніх правил, запущені один раз після них (LIFE додано потім)
"""
import json
import sys

from answer import SHOWN
from config import DEMO_TEXTS
from ingest import load_embeddings, open_demo
from rag_bot import Book, load_ranking


def check(book, questions):
    """(скільки чого, перелік невдач). "sure": одне речення без застереження, "unsure": два найближчі із застереженням."""
    counts = dict.fromkeys(("answered", "first by meaning", "first", f"in {SHOWN}", "sure and right", "sure and wrong", "unsure, has the fact",
                            "unsure, no fact", "refused", "missing", "missing refused", "missing unsure", "missing quoted"), 0)
    failures = []
    for item in questions["answered"]:
        question, fact = item["question"], item["fact"]
        reply = book.ask(question)
        places = [fact in source["text"] for source in reply["sources"]]
        right, sure = fact in (reply["answer"] or ""), reply.get("sure")
        counts["answered"] += 1
        counts["first by meaning"] += fact in book.search(question, 1)[0]["text"]
        counts["first"] += places[0]
        counts[f"in {SHOWN}"] += any(places)
        if reply["answer"] is None:
            counts["refused"] += 1
        elif sure:
            counts["sure and right" if right else "sure and wrong"] += 1
        else:
            counts["unsure, has the fact" if right else "unsure, no fact"] += 1
        if not right or item.get("advise") and not sure:  # сторінка радить лише те, на що відповідає впевнено
            failures.append(f"{question} -> {'(unsure) ' if reply['answer'] and not sure else ''}{reply['answer']}".replace("\n", " "))
    for question in questions["missing"]:
        reply = book.ask(question)
        counts["missing"] += 1
        counts["missing refused" if reply["answer"] is None else "missing quoted" if reply["sure"] else "missing unsure"] += 1
        if reply["answer"] and reply["sure"]:
            failures.append(f"{question} -> {reply['answer']}")
    return counts, failures


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    part = sys.argv[1] if len(sys.argv) > 1 else "tune"
    embeddings, ranking = load_embeddings(), load_ranking()
    for lang, path in DEMO_TEXTS.items():
        questions = json.loads(path.with_name("questions.json").read_text(encoding="utf-8"))[lang][part]
        book = Book(open_demo(embeddings, lang), ranking)
        counts, failures = check(book, questions)
        print(f"\n{lang}, {part}, {book.passages} passages:", ", ".join(f"{name} {n}" for name, n in counts.items()))
        print(*failures, sep="\n")
