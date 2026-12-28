from typing import Annotated

from pydantic import BaseModel, StringConstraints


class ChatRequest(BaseModel):
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class Source(BaseModel):
    section: str
    text: str


class ChatResponse(BaseModel):
    answer: str
    sources: list[Source]


class Status(BaseModel):
    book: str | None  # файл користувача, None: демо-текст
    model: str | None  # мовна модель, None: демо-режим без ключа
