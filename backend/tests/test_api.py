"""Сервер через HTTP: ті самі запити, що їх надсилає frontend/src/App.jsx."""
import json
import re
import threading
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

import ingest
import main
import rag_bot
from config import DEMO_TEXT


def ask(client, question):
    return client.post("/chat", json={"question": question})


def test_demo_quotes_the_text_word_for_word(start):
    start()
    client = start()  # другий запуск не подвоює уривків
    assert client.get("/status").json() == {"book": None, "model": None}
    reply = ask(client, "  Як звали першу жінку в космосі? ").json()
    assert "«У червні 1963 року в космосі побувала перша жінка, Валентина Терешкова.»" in reply["answer"]
    text = DEMO_TEXT.read_text(encoding="utf-8")
    quotes = re.findall("(?m)^«(.+)»$", reply["answer"])
    assert len(quotes) == 2 and all(quote in text for quote in quotes)
    assert len({source["text"] for source in reply["sources"]}) == 5
    assert reply["sources"][0]["section"] == "Космічні перегони"
    assert all(line in text for source in reply["sources"] for line in source["text"].splitlines())


def test_server_uses_the_file_of_the_user(start, tmp_path, embeddings):
    path = tmp_path / "Замки.txt"
    path.write_text("Замок збудували 1410 року.", encoding="utf-8")
    ingest.build_index(path, embeddings)
    client = start()
    assert client.get("/status").json()["book"] == "Замки.txt"
    assert ask(client, "Коли збудували замок?").json() == {
        "answer": "«Замок збудували 1410 року.»",
        "sources": [{"section": "", "text": "Замок збудували 1410 року."}],
    }


def test_index_replaced_under_a_running_server(start, tmp_path, embeddings):
    path = tmp_path / "Замки.txt"
    path.write_text("Замок збудували 1410 року.", encoding="utf-8")
    ingest.build_index(path, embeddings)
    client = start()
    path.write_text("Замок збудували 1530 року.", encoding="utf-8")
    ingest.build_index(path, embeddings)
    response = ask(client, "Коли збудували замок?")
    assert response.status_code == 503 and "Перезапустіть" in response.json()["detail"]
    assert "1530" in ask(start(), "Коли збудували замок?").json()["answer"]


@pytest.mark.parametrize("body", [{}, {"question": ""}, {"question": " \n "}, {"question": "а" * 501}, {"question": 5}])
def test_bad_question_is_rejected(start, body):
    assert start().post("/chat", json=body).status_code == 422


def test_only_the_interface_may_read_the_answers(start):
    client = start()
    allowed = lambda origin: client.get("/status", headers={"Origin": origin}).headers.get("access-control-allow-origin")  # noqa: E731
    assert allowed("http://localhost:5173") == "http://localhost:5173"
    assert allowed("https://example.com") is None


def test_parallel_questions(start):
    client = start()
    questions = ["Хто першим ступив на Місяць?", "Коли об'єдналася Німеччина?", "Хто сказав «Я маю мрію»?"] * 8
    alone = {q: ask(client, q).json() for q in set(questions)}
    with ThreadPoolExecutor(8) as pool:
        assert list(pool.map(lambda q: ask(client, q).json(), questions)) == [alone[q] for q in questions]


@pytest.fixture
def groq_server(monkeypatch):
    """Заглушка замість https://api.groq.com. Формат відповіді й помилки з console.groq.com/docs."""
    state = {"requests": [], "reply": (200, "У 1961 році.")}

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            state["requests"].append((self.path, self.headers["Authorization"], body))
            status, text = state["reply"]
            answer = {"error": {"message": text, "type": "invalid_request_error"}} if status != 200 else {
                "id": "chatcmpl-1", "object": "chat.completion", "created": 1730241104, "model": body["model"],
                "choices": [{"index": 0, "logprobs": None, "finish_reason": "stop",
                             "message": {"role": "assistant", "content": text, "reasoning": "Думаю."}}],
                "usage": {"queue_time": 0.04, "prompt_tokens": 18, "prompt_time": 0.001, "completion_tokens": 5,
                          "completion_time": 0.01, "total_tokens": 23, "total_time": 0.011},
                "system_fingerprint": "fp_1", "x_groq": {"id": "req_1"},
            }
            data = json.dumps(answer).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Retry-After-Ms", "1")  # клієнт повторює запит сам, у тесті без паузи
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setenv("GROQ_API_BASE", f"http://127.0.0.1:{server.server_port}")
    for module in (main, rag_bot):
        monkeypatch.setattr(module, "GROQ_API_KEY", "test-key")
    yield state
    server.shutdown()
    server.server_close()


def test_model_answers_from_the_passages(start, groq_server):
    client = start()
    assert client.get("/status").json()["model"] == "openai/gpt-oss-20b"
    reply = ask(client, "Коли збудували Берлінський мур?").json()
    assert reply["answer"] == "У 1961 році."
    [(path, key, body)] = groq_server["requests"]
    assert (path, key, body["model"]) == ("/openai/v1/chat/completions", "Bearer test-key", "openai/gpt-oss-20b")
    prompt = body["messages"][0]["content"]
    assert "Запитання: Коли збудували Берлінський мур?" in prompt
    assert "[Падіння Берлінського муру]" in prompt
    # README обіцяє: відповідати лише з уривків або сказати, що відповіді немає
    assert "ТІЛЬКИ на основі контексту" in prompt
    assert "Якщо відповіді немає в контексті, скажи" in prompt
    # на сторінці видно все, що прочитала модель, і в тому самому порядку
    context = "\n\n".join(f"[{source['section']}]\n{source['text']}" for source in reply["sources"])
    assert len(reply["sources"]) == 10 and f"Контекст:\n{context}\n\nЗапитання:" in prompt


@pytest.mark.parametrize("status, code, message", [(401, 502, "GROQ_API_KEY"), (429, 503, "ліміт"), (404, 502, "журналі"), (500, 502, "журналі")])
def test_groq_error_is_explained_without_details(start, groq_server, status, code, message):
    groq_server["reply"] = (status, "internal details org_123")
    response = ask(start(), "Коли збудували Берлінський мур?")
    assert response.status_code == code
    assert message in response.json()["detail"] and "org_123" not in response.text
