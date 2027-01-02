"""Сервер через HTTP: ті самі запити, що їх надсилає frontend/src/server.js."""
import json
import re
import threading
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

import ingest
import main
import rag_bot
from config import DEMO_TEXTS


def ask(client, question, lang="uk"):
    return client.post("/chat", json={"question": question, "lang": lang})


def send(client, name, content):
    return client.put("/text", params={"name": name}, content=content, headers={"Content-Type": "application/octet-stream"})


@pytest.mark.parametrize("lang, question, sentence, section", [
    ("uk", "  Як звали першу жінку в космосі? ", "«У червні 1963 року в космосі побувала перша жінка, Валентина Терешкова.»", "Космічні перегони"),
    ("en", "What was the name of the first woman in space?", "“In June 1963 the first woman went to space, Valentina Tereshkova.”", "The space race"),
])
def test_demo_quotes_the_text_word_for_word(start, lang, question, sentence, section):
    start()
    client = start()  # другий запуск не подвоює уривків
    status = client.get("/status", params={"lang": lang}).json()
    assert (status["book"], status["model"], len(status["sections"])) == (None, None, 12)
    reply = ask(client, question, lang).json()
    assert reply["answer"] == f"{sentence} [1]"
    first = reply["sources"][0]
    assert first["section"] == section and first["quotes"] == [sentence[1:-1]] and sentence[1:-1] in first["text"]
    assert len({source["text"] for source in reply["sources"]}) == 5
    text = DEMO_TEXTS[lang].read_text(encoding="utf-8")
    assert all(line in text for source in reply["sources"] for line in source["text"].splitlines())


def test_no_answer_in_the_text(start):
    reply = ask(start(), "Яка столиця Австралії?").json()
    assert reply["answer"] is None and len(reply["sources"]) == 5
    assert not any(source["quotes"] for source in reply["sources"])
    assert reply["unknown"] == ["Австралії"]  # сторінка пояснює, чого саме в тексті немає


def test_file_from_the_page_and_back_to_the_demo(start):
    client = start()
    status = send(client, "Замки & мости.md", "# Замки\nЗамок збудували 1410 року.".encode())
    assert status.json() == {"book": "Замки & мости.md", "model": None, "passages": 1, "sections": ["Замки"]}
    assert ask(client, "Коли збудували замок?", "en").json() == {
        "answer": "«Замок збудували 1410 року.» [1]",
        "sources": [{"section": "Замки", "part": 1, "text": "Замок збудували 1410 року.", "quotes": ["Замок збудували 1410 року."]}],
        "sure": True,
        "context": [""],
    }
    assert start().get("/status").json()["book"] == "Замки & мости.md"  # файл лишається й після перезапуску
    send(client, "new.txt", "Замок збудували 1530 року.".encode())
    assert "1530" in ask(client, "Коли збудували замок?").json()["answer"]
    assert client.delete("/text", params={"lang": "en"}).json()["sections"][0] == "The founding of the UN"
    assert start().get("/status").json()["book"] is None


@pytest.mark.parametrize("name, content, code, detail", [
    ("book.pdf", b"%PDF", 415, "bad_type"),
    ("empty.txt", b" \n", 422, "bad_file"),
    ("old.txt", "Історія".encode("cp1251"), 422, "bad_file"),
    ("broken.docx", b"not a zip", 422, "bad_file"),
    ("big.txt", b"a" * (20 * 1024 * 1024 + 1), 413, "too_big"),
])
def test_bad_file_changes_nothing(start, name, content, code, detail):
    client = start()
    reply = send(client, name, content)
    assert (reply.status_code, reply.json()["detail"]) == (code, detail)
    assert client.get("/status").json()["book"] is None


def test_index_replaced_under_a_running_server(start, tmp_path, embeddings):
    path = tmp_path / "Замки.txt"
    path.write_text("Замок збудували 1410 року.", encoding="utf-8")
    ingest.build_index(path, embeddings)
    client = start()
    path.write_text("Замок збудували 1530 року.", encoding="utf-8")
    ingest.build_index(path, embeddings)
    response = ask(client, "Коли збудували замок?")
    assert (response.status_code, response.json()["detail"]) == (503, "restart")
    assert "1530" in ask(start(), "Коли збудували замок?").json()["answer"]


@pytest.mark.parametrize("body", [{}, {"question": ""}, {"question": " \n "}, {"question": "а" * 501}, {"question": 5}, {"question": "Хто?", "lang": "de"}])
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
    groq_server["reply"] = (200, "Стіну звели після 13 серпня 1961 року [1].")
    client = start()
    assert client.get("/status").json()["model"] == "openai/gpt-oss-20b"
    reply = ask(client, "Коли збудували Берлінський мур?").json()
    assert reply["answer"] == "Стіну звели після 13 серпня 1961 року [1]."
    [quote] = reply["sources"][0]["quotes"]
    assert "13 серпня 1961 року" in quote and quote in reply["sources"][0]["text"]
    [(path, key, body)] = groq_server["requests"]
    assert (path, key, body["model"]) == ("/openai/v1/chat/completions", "Bearer test-key", "openai/gpt-oss-20b")
    prompt = body["messages"][0]["content"]
    assert "Запитання: Коли збудували Берлінський мур?" in prompt
    # README обіцяє: відповідати лише з уривків або сказати, що відповіді немає
    assert "ТІЛЬКИ на основі уривків" in prompt and "напиши одне слово: НЕМАЄ" in prompt
    # на сторінці видно все, що прочитала модель, під тими самими номерами
    context = "\n\n".join(f"[{n}] {source['section']}\n{source['text']}" for n, source in enumerate(reply["sources"], 1))
    assert len(reply["sources"]) == 10 and f"Уривки:\n{context}\n\nЗапитання:" in prompt


@pytest.mark.parametrize("status, code, detail", [(401, 502, "groq_key"), (429, 503, "groq_limit"), (404, 502, "groq_failed"), (500, 502, "groq_failed")])
def test_groq_error_is_explained_without_details(start, groq_server, status, code, detail):
    groq_server["reply"] = (status, "internal details org_123")
    response = ask(start(), "Коли збудували Берлінський мур?")
    assert (response.status_code, response.json()) == (code, {"detail": detail})
