from typing import Annotated, Literal

from pydantic import BaseModel, StringConstraints

Language = Literal["uk", "en"]


class ChatRequest(BaseModel):
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    lang: Language = "uk"  # який із двох демо-текстів читати. Для власного файлу мова не важить


class Source(BaseModel):
    section: str
    text: str
    quotes: list[str]  # речення уривка, на яких тримається відповідь


class ChatResponse(BaseModel):
    answer: str | None  # з номерами джерел [1], [2]. None: у тексті відповіді немає
    sources: list[Source]
    unknown: list[str] = []  # назви із запитання, яких у тексті немає; лише разом з answer = None


class Status(BaseModel):
    book: str | None  # файл користувача, None: демо-текст
    model: str | None  # мовна модель, None: відповідь складено з речень тексту
    passages: int
    sections: list[str]
