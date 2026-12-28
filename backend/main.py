import logging
from contextlib import asynccontextmanager

import groq
from chromadb.errors import NotFoundError
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware

from config import CORS_ORIGINS, GROQ_API_KEY, LLM_MODEL
from models import ChatRequest, ChatResponse, Source, Status
from rag_bot import setup_rag_pipeline

log = logging.getLogger("uvicorn.error")


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.chain, app.state.book = setup_rag_pipeline()
    log.info("Text: %s", app.state.book or "demo")
    log.info("Language model: %s", LLM_MODEL if GROQ_API_KEY else "none, GROQ_API_KEY is not set, demo mode")
    yield


app = FastAPI(title="History RAG Bot", lifespan=lifespan)

app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])


@app.post("/chat")
def chat(body: ChatRequest, request: Request) -> ChatResponse:
    try:
        result = request.app.state.chain.invoke(body.question)
    except NotFoundError:  # ingest.py замінив індекс, поки сервер працював
        raise HTTPException(503, "Текст змінився. Перезапустіть сервер.")
    except groq.APIError as error:
        log.error("Groq: %s", error)
        if isinstance(error, groq.AuthenticationError):
            raise HTTPException(502, "Groq не прийняв ключ. Перевірте GROQ_API_KEY.")
        if isinstance(error, groq.RateLimitError):
            raise HTTPException(503, "Вичерпано ліміт запитів Groq. Спробуйте пізніше.")
        raise HTTPException(502, "Мовна модель не відповіла. Причину записано в журналі сервера.")

    # Усі уривки, з яких складено відповідь: інакше її не можна перевірити
    sources = [Source(section=d.metadata["section"], text=d.page_content) for d in result["context"]]
    return ChatResponse(answer=result["answer"], sources=sources)


@app.get("/status")
def status(request: Request) -> Status:
    return Status(book=request.app.state.book, model=LLM_MODEL if GROQ_API_KEY else None)
