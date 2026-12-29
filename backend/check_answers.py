"""Перевірка на демо-текстах: чи знайдено потрібний уривок, чи відповідь містить факт і чи відмовляє, коли відповіді немає.

    python backend/check_answers.py          частина "tune": на ній підібрано межу NOT_FOUND
    python backend/check_answers.py test     окремі запитання, яких при цьому не бачили
"""
import json
import sys

from answer import SHOWN
from config import DEMO_TEXTS
from ingest import load_embeddings, open_demo
from rag_bot import Book, load_ranking


def check(book, questions):
    """(скільки чого, перелік невдач)."""
    counts = dict.fromkeys(("answered", "first by meaning", "first", f"in {SHOWN}", "fact quoted", "refused", "missing", "missing refused"), 0)
    failures = []
    for item in questions["answered"]:
        question, fact = item["question"], item["fact"]
        reply = book.ask(question)
        places = [fact in source["text"] for source in reply["sources"]]
        right = fact in (reply["answer"] or "")
        counts["answered"] += 1
        counts["first by meaning"] += fact in book.search(question, 1)[0]["text"]
        counts["first"] += places[0]
        counts[f"in {SHOWN}"] += any(places)
        counts["fact quoted"] += right
        counts["refused"] += reply["answer"] is None
        if not right:
            failures.append(f"{question} -> {reply['answer']}")
    for question in questions["missing"]:
        reply = book.ask(question)
        counts["missing"] += 1
        counts["missing refused"] += reply["answer"] is None
        if reply["answer"]:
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
