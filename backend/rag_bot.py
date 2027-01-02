"""Виконує кроки з answer.py справжніми моделями."""
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_groq import ChatGroq
from sentence_transformers import CrossEncoder
from torch.nn import Identity

from answer import NONE, answer
from config import GROQ_API_KEY, LLM_MODEL, RANKING_MODEL
from passages import all_text

PROMPT = f"""
Ти — помічник з історії. Відповідай на запитання за уривками тексту.

Правила:
1. Відповідай ТІЛЬКИ на основі уривків.
2. Після кожного речення постав у квадратних дужках номер уривка, з якого воно взяте, наприклад [2].
3. Якщо відповіді в уривках немає, напиши одне слово: {NONE}
4. Відповідай мовою запитання, коротко.

Уривки:
{{context}}

Запитання: {{question}}
"""


def load_ranking():
    return CrossEncoder(RANKING_MODEL, activation_fn=Identity())


def number_sources(sources):
    return "\n\n".join(f"[{n}] {source['section']}\n{source['text']}" for n, source in enumerate(sources, 1))


class Book:
    """Один текст, до якого можна ставити запитання."""

    def __init__(self, store, ranking, name=None):
        self.store, self.ranking, self.name = store, ranking, name
        saved = store.get()
        self.text = all_text({"section": m["section"], "text": text} for m, text in zip(saved["metadatas"], saved["documents"]))
        self.sections = list(dict.fromkeys(m["section"] for m in saved["metadatas"] if m["section"]))
        self.passages = len(saved["documents"])

    def search(self, question, k):
        found = self.store.similarity_search(question, k=k)
        # Індекс, збудований до появи "part", його не має
        return [{"section": d.metadata["section"], "part": d.metadata.get("part"), "text": d.page_content} for d in found]

    def rank(self, question, texts):
        return self.ranking.predict([(question, text) for text in texts]).tolist()

    def write(self, question, sources):
        llm = ChatGroq(api_key=GROQ_API_KEY, model=LLM_MODEL, temperature=0.1, timeout=60)
        chain = ChatPromptTemplate.from_template(PROMPT) | llm | StrOutputParser()
        return chain.invoke({"context": number_sources(sources), "question": question})

    def ask(self, question):
        steps = answer(question, self.text, has_model=bool(GROQ_API_KEY))
        result = None
        try:
            while True:
                name, *arguments = steps.send(result)
                result = getattr(self, name)(*arguments)
        except StopIteration as done:
            return done.value
