import os
from dotenv import load_dotenv

# Завантаження змінних
load_dotenv()

# --- КОНФІГУРАЦІЯ ---
DOCUMENT_PATH = r"scool_books\11-klas-vsesvitnia-istoriia-gisem-2019-stan.txt"
EMBEDDING_MODEL = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
LLM_MODEL = "llama-3.1-8b-instant"
GROQ_API_KEY = os.getenv("GROQ_API_KEY")