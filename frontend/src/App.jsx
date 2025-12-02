import { useState, useRef, useEffect } from "react";
import "./App.css";

function App() {
  const [question, setQuestion] = useState("");
  const [chatHistory, setChatHistory] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const chatEndRef = useRef(null);

  // Автопрокрутка вниз
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatHistory]);

  const handleSend = async (e) => {
    e.preventDefault();
    if (!question.trim()) return;

    // Додаємо питання користувача в історію
    const userMessage = { role: "user", content: question };
    setChatHistory((prev) => [...prev, userMessage]);
    setQuestion("");
    setIsLoading(true);

    try {
      const response = await fetch("http://127.0.0.1:8000/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: userMessage.content }),
      });

      const data = await response.json();

      // Додаємо відповідь бота
      const botMessage = {
        role: "bot",
        content: data.answer,
        sources: data.sources,
      };
      setChatHistory((prev) => [...prev, botMessage]);
    } catch (error) {
      console.error("Error:", error);
      setChatHistory((prev) => [...prev, { role: "bot", content: "❌ Помилка з'єднання з сервером." }]);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="app-container">
      <header className="chat-header">
        <h1>History AI Tutor</h1>
      </header>

      <div className="chat-window">
        {chatHistory.length === 0 && (
          <div className="welcome-message">
            <h2>Привіт! Я твій помічник з історії.</h2>
            <p>Введи своє запитання в поле нижче, і я знайду відповідь у підручнику.</p>
            {/* Блок suggestions видалено */}
          </div>
        )}

        {chatHistory.map((msg, index) => (
          <div key={index} className={`message ${msg.role}`}>
            <div className="message-bubble">
              <p>{msg.content}</p>

              {/* Блок джерел (тільки для бота) */}
              {msg.sources && msg.sources.length > 0 && (
                <div className="sources-box">
                  <strong>Джерела (з підручника):</strong>
                  <ul>
                    {msg.sources.map((src, idx) => (
                      <li key={idx}>...{src}</li>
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
        <div ref={chatEndRef} />
      </div>

      <form onSubmit={handleSend} className="input-area">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Напишіть запитання..."
          disabled={isLoading}
        />
        <button type="submit" disabled={isLoading || !question.trim()}>
          {isLoading ? "..." : "Відправити"}
        </button>
      </form>
    </div>
  );
}

export default App;
