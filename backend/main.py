"""Сервер. Помилка приходить коротким кодом у "detail", а пояснення двома мовами є на сторінці (frontend/src/texts.js)."""
import logging
import tempfile
from contextlib import asynccontextmanager
from pathlib import Path
from threading import Lock
from typing import Annotated

import groq
from chromadb.errors import NotFoundError
from fastapi import Body, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware

from config import CORS_ORIGINS, DEMO_TEXTS, GROQ_API_KEY, LLM_MODEL
from ingest import build_index, load_embeddings, open_demo, open_index, remove_index
from models import ChatRequest, ChatResponse, Language, Status
from rag_bot import Book, load_ranking

MAX_FILE = 20 * 1024 * 1024

log = logging.getLogger("uvicorn.error")
one_file_at_a_time = Lock()


@asynccontextmanager
async def lifespan(app: FastAPI):
    state = app.state
    state.embeddings, state.ranking = load_embeddings(), load_ranking()
    state.demo = {lang: Book(open_demo(state.embeddings, lang), state.ranking) for lang in DEMO_TEXTS}
    open_own(app)
    log.info("Text: %s", state.own.name if state.own else "demo")
    log.info("Language model: %s", LLM_MODEL if GROQ_API_KEY else "none, GROQ_API_KEY is not set, answers are quoted sentences")
    yield


def open_own(app):
    own = open_index(app.state.embeddings)
    app.state.own = Book(own[0], app.state.ranking, own[1]) if own else None


app = FastAPI(title="History RAG", lifespan=lifespan)

app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])


@app.get("/status")
def status(request: Request, lang: Language = "uk") -> Status:
    state = request.app.state
    book = state.own or state.demo[lang]
    return Status(book=book.name, model=LLM_MODEL if GROQ_API_KEY else None, passages=book.passages, sections=book.sections)


@app.post("/chat", response_model_exclude_unset=True)
def chat(body: ChatRequest, request: Request) -> ChatResponse:
    state = request.app.state
    try:
        return (state.own or state.demo[body.lang]).ask(body.question)
    except NotFoundError:  # ingest.py замінив індекс, поки сервер працював
        raise HTTPException(503, "restart")
    except groq.APIError as error:
        log.error("Groq: %s", error)
        if isinstance(error, groq.AuthenticationError):
            raise HTTPException(502, "groq_key")
        if isinstance(error, groq.RateLimitError):
            raise HTTPException(503, "groq_limit")
        raise HTTPException(502, "groq_failed")


@app.put("/text")
def replace_text(name: str, content: Annotated[bytes, Body(media_type="application/octet-stream")], request: Request) -> Status:
    """Файл зі сторінки стає текстом, до якого ставлять запитання."""
    if len(content) > MAX_FILE:
        raise HTTPException(413, "too_big")
    suffix = Path(name).suffix.lower()
    if suffix not in (".txt", ".md", ".docx"):
        raise HTTPException(415, "bad_type")
    with one_file_at_a_time, tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / f"text{suffix}"
        path.write_bytes(content)
        try:
            build_index(path, request.app.state.embeddings, name=Path(name).name)
        except Exception as error:  # пошкоджений DOCX кидає помилки різних бібліотек
            log.warning("%s: %s", name, error)
            raise HTTPException(422, "bad_file")
        open_own(request.app)
    return status(request)


@app.delete("/text")
def back_to_demo(request: Request, lang: Language = "uk") -> Status:
    with one_file_at_a_time:
        remove_index()
        request.app.state.own = None
    return status(request, lang)
