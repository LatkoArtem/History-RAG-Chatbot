from pydantic import BaseModel
from typing import List

class ChatRequest(BaseModel):
    question: str

class Source(BaseModel):
    content: str
    page_start: int = 0

class ChatResponse(BaseModel):
    answer: str
    sources: List[str]