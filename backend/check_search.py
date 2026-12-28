"""Перевірка пошуку на демо-тексті: на якому місці уривок, у якому є відповідь.

    python backend/check_search.py

Іншу модель пошуку можна порівняти через змінну EMBEDDING_MODEL.
"""
import json
import sys

from langchain_chroma import Chroma

from config import DEMO_TEXT, EMBEDDING_MODEL
from ingest import load_embeddings, make_passages
from rag_bot import DEMO_PASSAGES


def check_search(embeddings):
    """[(запитання, місце)] і кількість уривків."""
    passages = make_passages(DEMO_TEXT, embeddings)
    store = Chroma.from_documents(passages, embeddings, collection_name="check")
    places = []
    for item in json.loads(DEMO_TEXT.with_name("questions.json").read_text(encoding="utf-8")):
        found = store.similarity_search(item["question"], k=len(passages))
        places.append((item["question"], next(i for i, doc in enumerate(found, 1) if item["fact"] in doc.page_content)))
    return places, len(passages)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    places, passages = check_search(load_embeddings())
    for question, place in places:
        print(f"{place:3}  {question}")
    print(f"\n{EMBEDDING_MODEL}, {passages} passages, {len(places)} questions")
    print(f"first: {sum(p == 1 for _, p in places)}, in the first {DEMO_PASSAGES}: {sum(p <= DEMO_PASSAGES for _, p in places)}")
    # Модель ділить текст по-своєму, тому й випадковий рівень у кожної свій
    print(f"{DEMO_PASSAGES} random passages: about {len(places) * DEMO_PASSAGES / passages:.0f}")
