import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

# Порожнє значення в .env означає те саме, що й відсутнє
GROQ_API_KEY = os.getenv("GROQ_API_KEY")
LLM_MODEL = os.getenv("LLM_MODEL") or "openai/gpt-oss-20b"
EMBEDDING_MODEL = os.getenv("EMBEDDING_MODEL") or "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
# Друга модель читає запитання разом з уривком: упорядковує знайдене й помічає, що відповіді немає
RANKING_MODEL = "cross-encoder/mmarco-mMiniLMv2-L12-H384-v1"
INDEX_DIR = ROOT / (os.getenv("INDEX_DIR") or "backend/index")
CORS_ORIGINS = (os.getenv("CORS_ORIGINS") or "http://localhost:5173,http://127.0.0.1:5173").replace(" ", "").split(",")

DEMO_TEXTS = {lang: ROOT / f"backend/demo/{lang}.md" for lang in ("uk", "en")}
