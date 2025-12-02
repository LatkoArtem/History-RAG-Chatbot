import uvicorn
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

# Імпортуємо логіку з інших файлів
from rag_bot import setup_rag_pipeline
from models import ChatRequest, ChatResponse

# --- ГЛОБАЛЬНА ЗМІННА ДЛЯ ЛАНЦЮЖКА ---
# Тут буде жити наш бот, щоб не створювати його заново при кожному запиті
rag_chain = None

# --- Керування запуском ---
@asynccontextmanager
async def lifespan(app: FastAPI):
    global rag_chain
    try:
        rag_chain = setup_rag_pipeline()
    except Exception as e:
        print(f"Критична помилка при запуску: {e}")
    yield
    print("Сервер зупиняється...")

# --- APP ---
app = FastAPI(title="History RAG Bot", lifespan=lifespan)

# --- 2. НАЛАШТУВАННЯ CORS ---
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- ЕНДПОІНТИ ---
@app.post("/chat", response_model=ChatResponse)
async def chat_endpoint(request: ChatRequest):
    if not rag_chain:
        raise HTTPException(status_code=500, detail="Бот не ініціалізований.")

    try:
        result = rag_chain.invoke(request.question)

        # Формуємо список джерел (перші 350 символів для прикладів)
        sources_preview = [
            doc.page_content.replace('\n', ' ')[:350] + "..."
            for doc in result['context'][:5] # Показуємо лишее 5 джерел
        ]

        return ChatResponse(
            answer=result['answer'],
            sources=sources_preview
        )

    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/")
async def root():
    return {"message": "History RAG API is running!"}

if __name__ == "__main__":
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)