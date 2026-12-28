"""Будує пошуковий індекс із вашого файлу. Новий файл замінює попередній.

    python backend/ingest.py book.docx
"""
import argparse
import logging
import re
import sys
from pathlib import Path

import chromadb
import docx
from docx.table import Table
from langchain_chroma import Chroma
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_text_splitters import RecursiveCharacterTextSplitter

from config import DEMO_TEXT, EMBEDDING_MODEL, INDEX_DIR
from utils import clean_text

COLLECTION = "book"
OVERLAP = 30  # токенів
# Токенізатор попереджає про довгий текст, але ми лише рахуємо токени, щоб його поділити
logging.getLogger("transformers.tokenization_utils_base").setLevel(logging.ERROR)
# Заголовок розділу: «# Назва» або «§ 7. Назва» з нового рядка
HEADING = re.compile(r"(?m)^(?:#{1,6}[^\S\n]+|(?=§[^\S\n]*\d+\.))(\S.*)$")
# Межа речень: пробіл після крапки, коли далі велика літера або цифра
SENTENCE_END = r"(?<=[.!?…]) (?=[«\"(]?[А-ЯІЇЄҐA-Z\d])"


def read_text(path):
    """Текст файлу, у якому кожен заголовок починається з «#»."""
    suffix = path.suffix.lower()
    if suffix in (".txt", ".md"):
        try:
            text = path.read_text(encoding="utf-8-sig")
        except UnicodeDecodeError:
            raise ValueError(f"{path.name}: save the file as UTF-8.") from None
        return re.sub(r"<!--.*?-->", "", text, flags=re.S)
    if suffix != ".docx":
        raise ValueError(f"{path.name}: only .txt, .md and .docx files are supported.")

    blocks = []
    for block in docx.Document(path).iter_inner_content():
        if isinstance(block, Table):
            for row in block.rows:
                # Об'єднана клітинка повторюється в кожному стовпці. Однаковий текст буває і в різних, тому порівнюємо самі клітинки
                cells = {cell._tc: cell.text for cell in row.cells}.values()
                if any(text.strip() for text in cells):
                    blocks.append(" | ".join(cells))
        elif block.text.strip():
            heading = block.style.name.startswith(("Heading", "Title"))
            blocks.append(f"# {' '.join(block.text.split())}" if heading else block.text)
    return "\n\n".join(blocks)


def split_sections(text):
    """[(назва розділу, очищений текст)]. Розділи без тексту пропущено."""
    before, *rest = HEADING.split(text)
    sections = [("", before), *zip(rest[::2], rest[1::2])]
    return [(clean_text(title), body) for title, raw in sections if (body := clean_text(raw))]


def load_embeddings():
    return HuggingFaceEmbeddings(model_name=EMBEDDING_MODEL, encode_kwargs={"normalize_embeddings": True})


def make_passages(path, embeddings, tokens=None, overlap=OVERLAP):
    """Ділить розділи на уривки, які модель пошуку читає цілком.

    Усе, що довше за її межу (128 токенів), модель мовчки відкидає, і знайти відкинуте вже не можна.
    """
    model = embeddings._client  # HuggingFaceEmbeddings не показує токенізатора й межу інакше
    limit = model.max_seq_length - 2  # два службові токени
    tokens = tokens or limit
    if not 0 <= overlap < tokens <= limit:
        raise ValueError(f"A passage can have up to {limit} tokens, and the overlap must be shorter than the passage.")
    splitter = RecursiveCharacterTextSplitter.from_huggingface_tokenizer(
        model.tokenizer, chunk_size=tokens, chunk_overlap=overlap,
        separators=["\n\n", "\n", SENTENCE_END, " ", ""], is_separator_regex=True, keep_separator="end",
    )
    sections = split_sections(read_text(path))
    if not sections:
        raise ValueError(f"{path.name}: the file has no text.")
    return splitter.create_documents([body for _, body in sections], [{"section": title} for title, _ in sections])


def build_index(path, embeddings, tokens=None, overlap=OVERLAP):
    """Записує індекс на диск і повертає кількість уривків."""
    passages = make_passages(path, embeddings, tokens, overlap)
    client = chromadb.PersistentClient(str(INDEX_DIR))
    names = [c.name for c in client.list_collections()]
    # Старий індекс зникає лише тоді, коли новий готовий
    if "new" in names:
        client.delete_collection("new")
    Chroma.from_documents(passages, embeddings, client=client, collection_name="new",
                          collection_metadata={"book": path.name, "embedding_model": EMBEDDING_MODEL})
    if COLLECTION in names:
        # ponytail: Chroma лишає на диску теку старих векторів (близько 13 МБ на підручник), її прибирає видалення INDEX_DIR
        client.delete_collection(COLLECTION)
    client.get_collection("new").modify(name=COLLECTION)
    return len(passages)


def open_index(embeddings):
    """(сховище, назва файлу). Без власного індексу будує в пам'яті індекс демо-тексту."""
    if INDEX_DIR.exists():
        client = chromadb.PersistentClient(str(INDEX_DIR))
        if COLLECTION in [c.name for c in client.list_collections()]:
            info = client.get_collection(COLLECTION).metadata
            if info["embedding_model"] != EMBEDDING_MODEL:
                raise RuntimeError(f"The index was built with {info['embedding_model']}. Run ingest.py again.")
            return Chroma(COLLECTION, embeddings, client=client), info["book"]
    passages = make_passages(DEMO_TEXT, embeddings)
    # Сховища в пам'яті спільні для процесу. Зі сталими ids повторний запуск замінює уривки, а не додає копії
    return Chroma.from_documents(passages, embeddings, ids=[str(i) for i in range(len(passages))]), None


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
