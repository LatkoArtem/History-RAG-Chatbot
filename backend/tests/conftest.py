import os

import pytest

# Тести не бачать ключа й налаштувань розробника, навіть якщо є .env: load_dotenv не перезаписує вже задані змінні
for name in ("GROQ_API_KEY", "LLM_MODEL", "EMBEDDING_MODEL", "INDEX_DIR", "CORS_ORIGINS"):
    os.environ[name] = ""

from fastapi.testclient import TestClient  # noqa: E402

import ingest  # noqa: E402
import main  # noqa: E402
import rag_bot  # noqa: E402


@pytest.fixture(scope="session")
def embeddings():
    """Справжня модель пошуку, одна на всі тести."""
    return ingest.load_embeddings()


@pytest.fixture(scope="session")
def ranking():
    """Справжня модель, яка читає запитання разом з уривком."""
    return rag_bot.load_ranking()


@pytest.fixture(autouse=True)
def own_index(monkeypatch, tmp_path, embeddings, ranking):
    """Кожен тест має власну теку індексу і не чіпає індексу розробника."""
    monkeypatch.setattr(ingest, "INDEX_DIR", tmp_path / "index")
    monkeypatch.setattr(ingest, "load_embeddings", lambda: embeddings)
    monkeypatch.setattr(main, "load_embeddings", lambda: embeddings)
    monkeypatch.setattr(main, "load_ranking", lambda: ranking)


@pytest.fixture
def start():
    """Запускає сервер з нуля, як після перезапуску."""
    clients = []

    def run():
        clients.append(TestClient(main.app).__enter__())
        return clients[-1]

    yield run
    for client in clients:
        client.__exit__(None, None, None)
