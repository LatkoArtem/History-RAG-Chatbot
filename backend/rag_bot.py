import re

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnableLambda, RunnableParallel, RunnablePassthrough
from langchain_core.vectorstores import InMemoryVectorStore
from langchain_groq import ChatGroq

from config import GROQ_API_KEY, LLM_MODEL
from ingest import SENTENCE_END, load_embeddings, open_index
from utils import format_docs

PASSAGES = 10  # стільки найближчих уривків читає мовна модель
DEMO_PASSAGES = 5  # стільки їх показує демо-режим

PROMPT = """
Ти — експертний помічник з історії.
Використовуй наведений нижче контекст для відповіді на запитання.

Правила:
1. Відповідай ТІЛЬКИ на основі контексту.
2. Якщо відповіді немає в контексті, скажи: "На жаль, я не зміг знайти відповідь на це запитання в тексті".
3. Відповідай українською мовою.

Контекст:
{context}

Запитання: {question}
"""


def quote_sentences(embeddings):
    """Демо без ключа: два речення з трьох найближчих уривків, найближчі до запитання, слово в слово."""
    def answer(data):
        text = "\n".join(doc.page_content for doc in data["context"][:3])
        sentences = list(dict.fromkeys(re.split(rf"\n+|{SENTENCE_END}", text)))  # сусідні уривки мають спільні речення
        found = InMemoryVectorStore.from_texts(sentences, embeddings).similarity_search(data["question"], k=2)
        return "\n".join(f"«{doc.page_content}»" for doc in found)

    return RunnableLambda(answer)


def setup_rag_pipeline():
    """(ланцюжок, назва файлу). Назви немає, коли працює демо-текст."""
    embeddings = load_embeddings()
    store, book = open_index(embeddings)

    if GROQ_API_KEY:
        llm = ChatGroq(api_key=GROQ_API_KEY, model=LLM_MODEL, temperature=0.1, timeout=60)
        answer = (
            RunnablePassthrough.assign(context=lambda x: format_docs(x["context"]))
            | ChatPromptTemplate.from_template(PROMPT)
            | llm
            | StrOutputParser()
        )
    else:
        answer = quote_sentences(embeddings)

    retriever = store.as_retriever(search_kwargs={"k": PASSAGES if GROQ_API_KEY else DEMO_PASSAGES})
    chain = RunnableParallel({"context": retriever, "question": RunnablePassthrough()}).assign(answer=answer)
    return chain, book
