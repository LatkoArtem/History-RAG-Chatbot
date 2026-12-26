import { useState, useRef, useEffect } from "react";
import "./App.css";

const API_URL = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

// Запитання до демо-тексту, для власного файлу їх не показуємо
const EXAMPLES = [
  "Як постачали їжу місту, коли перекрили дороги?",
  "Хто першим ступив на Місяць?",
  "Що сталося з Розою Паркс в автобусі?",
];

function App() {
  const [question, setQuestion] = useState("");
  const [chatHistory, setChatHistory] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState(null); // { book, model } після відповіді сервера
  const lastQuestionRef = useRef(null);

  // Прокрутка до останнього запитання: відповідь одразу під ним, довгі джерела нижче
  useEffect(() => {
    lastQuestionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [chatHistory]);

  // На початку й після кожної відповіді: сервер могли перезапустити з іншим текстом чи ключем.
  // Якщо він мовчить (перший запуск завантажує модель пошуку), питаємо, доки відповість
  useEffect(() => {
    if (isLoading) return;
    let timer;
    let stopped = false;
    const ask = async () => {
      const next = await fetch(`${API_URL}/status`)
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null);
      if (stopped) return;
      setStatus(next);
      if (!next) timer = setTimeout(ask, 3000);
    };
    ask();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [isLoading]);

  const send = async (text) => {
    setChatHistory((prev) => [...prev, { role: "user", content: text }]);
    setQuestion("");
    setIsLoading(true);

    let botMessage;
    try {
      const response = await fetch(`${API_URL}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text }),
      });
      const data = await response.json().catch(() => ({}));
      botMessage = response.ok
        ? { role: "bot", content: data.answer, sources: data.sources }
        : { role: "bot", content: typeof data.detail === "string" ? data.detail : "Сервер не зміг відповісти." };
    } catch {
      botMessage = { role: "bot", content: "Немає з'єднання із сервером." };
    }
    setChatHistory((prev) => [...prev, botMessage]);
    setIsLoading(false);
  };

  const isDemo = status && !status.model;

  return (
    <div className="app-container">
      <header className="chat-header">
        <h1>History RAG</h1>
        <p>
          {!status && "Сервер не відповідає. Перший запуск завантажує модель пошуку, це може тривати кілька хвилин."}
          {status && (status.book ? `Текст: ${status.book}` : "Текст: короткий огляд історії після 1945 року, написаний для демо")}
        </p>
      </header>

      {isDemo && (
        <p className="demo-note">
          Демо-режим: немає ключа GROQ_API_KEY, тому відповідь складено з найближчих речень тексту, слово в слово.
        </p>
      )}

      <div className="chat-window" aria-live="polite">
        {chatHistory.length === 0 && (
          <div className="welcome-message">
            <h2>Привіт! Я ваш помічник з історії.</h2>
            <p>Введіть запитання в поле нижче, і я знайду відповідь у тексті.</p>
            {status && !status.book && (
              <div className="suggestions">
                {EXAMPLES.map((example) => (
                  <button key={example} onClick={() => send(example)}>
                    {example}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {chatHistory.map((msg, index) => (
          <div key={index} className={`message ${msg.role}`} ref={msg.role === "user" ? lastQuestionRef : null}>
            <div className="message-bubble">
              <p>{msg.content}</p>

              {/* Блок джерел (тільки для бота) */}
              {msg.sources && (
                <div className="sources-box">
                  <strong>Джерела, найближчі уривки тексту:</strong>
                  <ul>
                    {msg.sources.map((source, idx) => (
                      <li key={idx}>
                        {source.section && <b>{source.section}</b>}
                        {source.text}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        ))}

        {isLoading && (
          <div className="message bot">
            <div className="message-bubble loading">
              <span>.</span>
              <span>.</span>
              <span>.</span>
            </div>
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(question.trim());
        }}
        className="input-area"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Напишіть запитання..."
          aria-label="Запитання"
          maxLength={500}
          disabled={isLoading}
        />
        <button type="submit" disabled={isLoading || !status || !question.trim()}>
          Відправити
        </button>
      </form>
    </div>
  );
}

export default App;
