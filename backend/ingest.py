"""Будує пошуковий індекс із вашого файлу. Новий файл замінює попередній. Те саме робить кнопка на сторінці.

    python backend/ingest.py book.docx
"""
import argparse
import logging
import sys
from pathlib import Path

import chromadb
from langchain_chroma import Chroma
from langchain_core.documents import Document
from langchain_huggingface import HuggingFaceEmbeddings

from config import DEMO_TEXTS, EMBEDDING_MODEL, INDEX_DIR
from passages import OVERLAP, make_passages

COLLECTION = "book"
# Токенізатор попереджає про довгий текст, але ми лише рахуємо токени, щоб його поділити
logging.getLogger("transformers.tokenization_utils_base").setLevel(logging.ERROR)


def load_embeddings():
    return HuggingFaceEmbeddings(model_name=EMBEDDING_MODEL, encode_kwargs={"normalize_embeddings": True})


def make_documents(path, embeddings, tokens=None, overlap=OVERLAP):
    model = embeddings._client  # HuggingFaceEmbeddings не показує токенізатора й межу інакше
    count = lambda text: len(model.tokenizer(text, add_special_tokens=False)["input_ids"])  # noqa: E731
    passages = make_passages(path, count, model.max_seq_length - 2, tokens, overlap)  # два токени службові
    return [Document(p["text"], metadata={"section": p["section"], "part": p["part"]}) for p in passages]


def build_index(path, embeddings, tokens=None, overlap=OVERLAP, name=None):
    """Записує індекс на диск і повертає кількість уривків."""
    documents = make_documents(path, embeddings, tokens, overlap)
    client = chromadb.PersistentClient(str(INDEX_DIR))
    names = [c.name for c in client.list_collections()]
    # Старий індекс зникає лише тоді, коли новий готовий
    if "new" in names:
        client.delete_collection("new")
    Chroma.from_documents(documents, embeddings, client=client, collection_name="new",
                          collection_metadata={"book": name or path.name, "embedding_model": EMBEDDING_MODEL})
    # ponytail: Chroma лишає на диску теку старих векторів (близько 13 МБ на підручник), її прибирає видалення INDEX_DIR
    remove_index()
    client.get_collection("new").modify(name=COLLECTION)
    return len(documents)


def remove_index():
    if INDEX_DIR.exists():
        client = chromadb.PersistentClient(str(INDEX_DIR))
        if COLLECTION in [c.name for c in client.list_collections()]:
            client.delete_collection(COLLECTION)


def open_index(embeddings):
    """(сховище, назва файлу) або None, якщо власного файлу немає."""
    if not INDEX_DIR.exists():
        return None
    client = chromadb.PersistentClient(str(INDEX_DIR))
    if COLLECTION not in [c.name for c in client.list_collections()]:
        return None
    info = client.get_collection(COLLECTION).metadata
    if info["embedding_model"] != EMBEDDING_MODEL:
        raise RuntimeError(f"The index was built with {info['embedding_model']}. Run ingest.py again.")
    return Chroma(COLLECTION, embeddings, client=client), info["book"]


def open_demo(embeddings, lang):
    """Індекс демо-тексту в пам'яті."""
    documents = make_documents(DEMO_TEXTS[lang], embeddings)
    # Сховища в пам'яті спільні для процесу. Зі сталими ids повторний запуск замінює уривки, а не додає копії
    return Chroma.from_documents(documents, embeddings, ids=[str(i) for i in range(len(documents))], collection_name=f"demo-{lang}")


def main():
    sys.stdout.reconfigure(encoding="utf-8")  # назва файлу може бути кирилицею
    sys.stderr.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="Builds the search index from a .txt, .md or .docx file.")
    parser.add_argument("file", type=Path)
    parser.add_argument("--tokens", type=int, help="longest passage (default: as much as the search model reads)")
    parser.add_argument("--overlap", type=int, default=OVERLAP, help=f"tokens shared by neighbouring passages (default: {OVERLAP})")
    args = parser.parse_args()
    if not args.file.is_file():
        sys.exit(f"There is no file {args.file}.")
    try:
        count = build_index(args.file, load_embeddings(), args.tokens, args.overlap)
    except ValueError as error:
        sys.exit(str(error))
    print(f"{args.file.name}: {count} passages in the index. Start or restart the server.")


if __name__ == "__main__":
    main()
