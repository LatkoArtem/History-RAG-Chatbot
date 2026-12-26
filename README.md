<p>
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/header.webp">
  <img src="assets/header-motion.webp" alt="History RAG: a gravitational lens drawn with the project's own code" width="100%">
</picture>
</p>

Answers questions about a history text and shows every passage it read to answer, so you can check it. You give it a book or your notes as a file and ask in Ukrainian. The interface is in Ukrainian.

It works right after the install: the repository has a short text about the world after 1945, written for this demo. Without an API key it runs in demo mode, where the answer is two sentences quoted from the text, not written by a language model.

| **24 of 24** | **19 of 24** | **about 5 of 24** |
|---|---|---|
| questions where the passage with the answer is among the five on the screen | questions where it is the very first one | what five passages picked at random would give |

This is a check of the search on the demo text: 24 questions, 24 passages. The text and the questions were written for this project, so the numbers say little about a real textbook. They do not measure the answers of the language model. To repeat it, run `python backend/check_search.py` after the install.

The search model has to know Ukrainian. With `all-MiniLM-L6-v2`, made for English and set in `EMBEDDING_MODEL`, the passage is among the five for 4 of 24 questions. That model gets the text in 38 passages, so a random pick would give about 3.

<img src="assets/screens/answer.webp" alt="Chat in Ukrainian. Question: what happened to Rosa Parks on the bus. The answer quotes two sentences from the text, and below it are the closest passages with the names of their sections. A yellow bar says that this is demo mode" width="100%">

<img src="assets/divider.webp" alt="" width="100%">

## One question, start to finish

```mermaid
flowchart LR
  A["Question<br/>in Ukrainian"]:::warm --> B["Search by meaning<br/>MiniLM, Chroma"]:::soft --> C["10 closest<br/>passages"]:::soft --> D["Language model<br/>Groq"]:::soft --> E["Answer and<br/>the passages"]:::cool
  E ~~~ F[" "]:::gap ~~~ G[" "]:::gap
  classDef warm fill:#0C0F18,stroke:#FF4A1C,color:#F4F6FF
  classDef soft fill:#0C0F18,stroke:#FFB35C,color:#F4F6FF
  classDef cool fill:#0C0F18,stroke:#2F6BFF,color:#F4F6FF
  classDef gap fill:none,stroke:none
```

This is called RAG, retrieval-augmented generation: first find the right passages, then let the model answer from them.

| Step | What happens |
|---|---|
| [Clean](backend/utils.py) | Joins words split by a hyphen, at the end of a line or inside it, but leaves phrases like "pre- and post-war". Removes list marks and extra spaces |
| [Split](backend/ingest.py) | Cuts every section into passages, at the end of a sentence where it can. The search model reads 128 tokens (pieces of words) and ignores the rest, so a passage is never longer |
| [Search](backend/ingest.py) | `paraphrase-multilingual-MiniLM-L12-v2` turns text into vectors on your computer, Chroma finds the closest ones |
| [Answer](backend/rag_bot.py) | The language model gets the question and 10 passages and is told to answer only from them, or to say that it found nothing |
| [Show](frontend/src/App.jsx) | The page lists the same 10 passages with the names of their sections. Demo mode finds and shows 5 |

The server is FastAPI, the search and the request to the model go through LangChain, the interface is React.

The model does not say which passage it used, so read them before you trust the answer.

## Run it

You need Python 3.12, and Node 22.12 or newer. Start the server:

```bash
git clone https://github.com/LatkoArtem/History-RAG-Chatbot
cd History-RAG-Chatbot
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\Scripts\activate
pip install -r backend/requirements.txt
uvicorn main:app --app-dir backend --port 8000
```

The first start downloads the search model from Hugging Face, about 500 MB. No account is needed. When the server says "Application startup complete", start the interface in a second terminal in the same folder:

```bash
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173 and pick one of the example questions.

### Your own text

```bash
python backend/ingest.py path/to/book.docx
```

Then restart the server and reload the page. The command takes `.txt` and `.md` files in UTF-8 and `.docx` files. A new file replaces the previous one. Lines like `# Title` or `§ 7. Title` and Word headings become the names of the sections.

`--tokens` makes the passages shorter and `--overlap` sets how much neighbouring passages share. The index is in `backend/index`. To go back to the demo text, stop the server, delete this folder and start the server again.

The first version of the project answered from a Ukrainian school textbook on world history. The book is protected by copyright, so this version does not include it.

### Answers from a language model

Copy `.env.example` to `.env`, set `GROQ_API_KEY` from [Groq](https://console.groq.com/keys), restart the server and reload the page. The default model is `openai/gpt-oss-20b`, `LLM_MODEL` changes it. The question and the 10 passages are then sent to Groq. In demo mode your text and questions stay on your computer.

The same file explains the other variables: `EMBEDDING_MODEL`, `INDEX_DIR`, `CORS_ORIGINS` and `VITE_API_URL`. If a port is taken, set the new one in two places and restart both:

- Interface: `npm run dev -- --port 5174` and `CORS_ORIGINS=http://localhost:5174`.
- Server: `--port 8001` in the `uvicorn` command and `VITE_API_URL=http://127.0.0.1:8001`.

## Tests

From the root of the project, with the same virtual environment:

```bash
pip install -r backend/requirements-dev.txt
python -m pytest
```

They cover the cleaning of the text, `.txt`, `.md` and `.docx` files, the replacement of an index, the search check above and the server over HTTP. The search in the tests uses the real model. GitHub Actions runs them together with the linter and the build of the interface.

What was checked and how:

- Demo mode and a file of your own: in a browser and in the tests.
- Requests to Groq: only against a local stub server that repeats the format from its documentation.

## What it does not do yet

- The quality of the answers from the language model is not measured, and this version was not run with a live Groq key.
- Demo mode quotes the closest sentences even when the text has no answer to the question.
- It does not remember the previous question, so every question has to be complete.
- It searches by meaning only. There is no search by exact words next to it.
- One text at a time, no PDF. In a DOCX it reads the paragraphs and tables of the page itself. Pictures, footnotes, headers and footers, text boxes, content controls, tables inside other tables and text added with Track Changes but not accepted yet are skipped.
- There are no accounts and no limit on requests. Run it on your own computer, not on a public server.
