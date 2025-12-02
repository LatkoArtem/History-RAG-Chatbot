import os
from langchain_community.document_loaders import TextLoader
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_chroma import Chroma
from langchain_groq import ChatGroq
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import StrOutputParser
from langchain_core.runnables import RunnablePassthrough, RunnableParallel

# Імпортуємо наші налаштування та утиліти
from config import DOCUMENT_PATH, EMBEDDING_MODEL, LLM_MODEL, GROQ_API_KEY
from utils import clean_text, format_docs

def setup_rag_pipeline():
    print("Ініціалізація RAG-системи...")

    if not os.path.exists(DOCUMENT_PATH):
        raise FileNotFoundError(f"Файл {DOCUMENT_PATH} не знайдено!")

    # 1. ЗАВАНТАЖЕННЯ ФАЙЛУ
    loader = TextLoader(DOCUMENT_PATH, encoding="utf-8")
    docs = loader.load()

    # 2. ОЧИЩЕННЯ ТЕКСТУ
    cleaned_text = clean_text(docs[0].page_content)
    docs[0].page_content = cleaned_text
    print(f"Очищений текст: {len(cleaned_text)} символів")

    # --- ЗАПУСКАЄМО ЛИШЕ ОДИН РАЗ ЩОБ ПРОСТО ПЕРЕВІРИТИ ЯК ВИГЛЯДАЄ ОЧИЩЕНИЙ ФАЙЛ ---
    # ЗБЕРЕЖЕННЯ РЕЗУЛЬТАТУ ДЛЯ ПЕРЕВІРКИ ВИГЛЯДУ ФАЙЛУ
    output_filename = "scool_books\check_cleaned.txt"
    with open(output_filename, "w", encoding="utf-8") as f:
        f.write(cleaned_text)

    print(f"Файл '{output_filename}' для перевірки створено.")
    # --------------------------------------------------------------------------------

    # 3. РОЗБИТТЯ НА ЧАНКИ
    text_splitter = RecursiveCharacterTextSplitter(
        chunk_size=1200,
        chunk_overlap=300,
        add_start_index=True
    )
    splits = text_splitter.split_documents(docs)
    print(f"Документ розбито на {len(splits)} фрагментів.")

    # 4. ВЕКТОРИЗАЦІЯ (Embeddings & Vector Store)
    print("Завантаження моделі Embeddings...")
    embeddings = HuggingFaceEmbeddings(model_name=EMBEDDING_MODEL)
    vectorstore = Chroma.from_documents(documents=splits, embedding=embeddings)
    retriever = vectorstore.as_retriever(search_kwargs={"k": 10}) # Повертаємо 10 найближчих

    # 5. ПІДКЛЮЧЕННЯ LLM
    if not GROQ_API_KEY:
        raise ValueError("Немає GROQ_API_KEY!")

    llm = ChatGroq(api_key=GROQ_API_KEY, model=LLM_MODEL, temperature=0.1)

    # 6. ПРОМПТ
    system_prompt = """
    Ти — експертний помічник з історії (11 клас).
    Використовуй наведений нижче контекст для відповіді на запитання.

    Правила:
    1. Відповідай ТІЛЬКИ на основі контексту.
    2. Якщо відповіді немає в контексті, скажи: "На жаль, я не зміг знайти відповідь на це запитання у підручнику".
    3. Відповідай українською мовою.

    Контекст:
    {context}

    Запитання: {question}
    """
    prompt = ChatPromptTemplate.from_template(system_prompt)

    # 7. БУДУЄМО ЛАНЦЮЖОК (RAG Chain)
    chain = (
        RunnableParallel(
            {"context": retriever, "question": RunnablePassthrough()}
        )
        .assign(answer=(
            RunnablePassthrough.assign(
                context=(lambda x: format_docs(x["context"]))
            )
            | prompt
            | llm
            | StrOutputParser()
        ))
    )
    print("RAG-бот готовий до роботи!")
    return chain