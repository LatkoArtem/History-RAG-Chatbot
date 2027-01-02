<p>
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/header.webp">
  <img src="assets/header-motion.webp" alt="History RAG: a gravitational lens drawn with the project's own code" width="100%">
</picture>
</p>

Answers questions about a history text and quotes the sentence the answer comes from. Every quote ends with a label of its source: press it, and that sentence lights up in the passage next to the conversation. When the program is not sure, it says so and quotes two sentences. It works in Ukrainian and English, with a short demo text or with a file of your own.

**[Live demo](https://latkoartem.github.io/History-RAG-Chatbot/)** runs in your browser, without a server. The page downloads about 100 MB of models in the background. You can ask at once, the question waits for them. Your text and your questions are not sent anywhere. The demo only quotes the text, no language model writes its answers.

| Checked on 32 plain questions per language | Ukrainian, demo | Ukrainian, server | English, demo | English, server |
|---|---|---|---|---|
| **16 questions with an answer in the text** | | | | |
| The passage with the answer comes first, search by meaning only | 11 | 11 | 12 | 14 |
| The passage with the answer comes first after the second model | 15 | 15 | 14 | 15 |
| Quotes the right sentence | 12 | 12 | 11 | 14 |
| Says it is not sure, and one of the two quotes is right | 2 | 3 | 4 | 2 |
| Says it is not sure, and both quotes are wrong | 1 | 1 | 0 | 0 |
| Quotes a wrong sentence and does not warn | 0 | 0 | 0 | 0 |
| Says it found no answer | 1 | 0 | 1 | 0 |
| **16 questions without an answer in the text** | | | | |
| Says it found no answer | 11 | 10 | 10 | 11 |
| Says it is not sure and quotes the closest sentences | 4 | 5 | 4 | 1 |
| Quotes a sentence and does not warn | 1 | 1 | 2 | 4 |

The demo runs smaller models than the server, [see below](#the-models-in-the-browser), so the two differ a little. These are questions a person asks first, like "When was Rosa Parks arrested?". They were written before the last change of the rules and run once after it. That run led to one more rule: a question about a birth or a death gets an answer without a warning only if the sentence speaks about it. It turned one answer in the table into a warning: before it the English demo had 3 in the last row.

The other rules were chosen on 60 questions per language, and the questions of two earlier checks were run again. One of those questions, about the start of the Marshall Plan, showed a mistake that is now fixed:

| Right sentence without a warning, right one of two with a warning | Ukrainian, demo | Ukrainian, server | English, demo | English, server |
|---|---|---|---|---|
| 40 questions used to choose the rules, `tune` | 20 and 13 | 19 and 13 | 21 and 14 | 23 and 11 |
| 12 questions of the first check, `test` | 10 and 2 | 10 and 2 | 9 and 2 | 10 and 2 |
| 16 questions of the second check, `plain` | 9 and 5 | 9 and 5 | 11 and 4 | 11 and 3 |

All questions are in [backend/demo/questions.json](backend/demo/questions.json), and every wrong answer is listed in [results/answers.txt](results/answers.txt) for the server and [results/browser-models.txt](results/browser-models.txt) for the demo. The demo text and the questions were written for this project, so the numbers say little about a real textbook. They do not measure answers from a language model.

<img src="assets/screens/answer.webp" alt="A conversation in English. The question who was the first to step on the Moon, and the answer: a sentence in quotation marks with the label of its passage, The space race, 2. The panel Sources on the right shows that passage with the quoted sentence highlighted, and below it the other passages that were read" width="100%">

<img src="assets/divider.webp" alt="" width="100%">

## One question, start to finish

```mermaid
flowchart LR
  A["Question"]:::warm --> B["Search by meaning<br/>10 closest passages"]:::soft --> C["Second model reads<br/>the question with each"]:::soft --> D["Quote or<br/>language model"]:::soft --> E["Answer with<br/>numbered passages"]:::cool
  E ~~~ F[" "]:::gap ~~~ G[" "]:::gap
  classDef warm fill:#0C0F18,stroke:#FF4A1C,color:#F4F6FF
  classDef soft fill:#0C0F18,stroke:#FFB35C,color:#F4F6FF
  classDef cool fill:#0C0F18,stroke:#2F6BFF,color:#F4F6FF
  classDef gap fill:none,stroke:none
```

This is called RAG, retrieval-augmented generation: first find the right passages, then answer from them.

| Step | What happens |
|---|---|
| [Clean](backend/utils.py) | Joins words split by a hyphen, removes list marks and extra spaces |
| [Split](backend/passages.py) | Cuts every section into passages at the end of a sentence where it can. The search model reads 128 tokens (pieces of words), so a passage is never longer |
| [Search](backend/ingest.py) | `paraphrase-multilingual-MiniLM-L12-v2` turns text into vectors, Chroma finds the 10 closest passages |
| [Rank](backend/answer.py) | `mmarco-mMiniLMv2-L12-H384-v1` reads the question together with each passage and scores it. If the question names a person or a place the text never mentions, the answer is "This text does not have the answer" and the missing word. Another spelling of a name is understood: Chernobyl and Chornobyl, the Soviet Union and the USSR. If the best score is below `NOT_FOUND`, no sentence with the answer was found. In both cases the page shows the closest passages, and for the demo text also questions they can answer |
| [Answer](backend/answer.py) | Without an API key: the sentence of the two best passages that fits the question best, quoted word for word. A question with "when" gets a sentence with a date, and a sentence about the right end of the event, its beginning or its end, gets extra points. If the sentence leans on the one before it ("In the same year…"), that one comes first in grey. The page warns and quotes two sentences if the second one scores almost the same, or if the first one seems to be about something else: about the last when the question is about the first, about a woman when it is about anyone, or about a date but not about the beginning or the end. The second one may come from the third passage. With a [Groq](https://console.groq.com/keys) key: a language model gets the 10 numbered passages and has to put a number after every sentence |
| [Show](frontend/src/Entry.jsx) | A label after the quote names its passage. Point at it to read the passage, press it to open the panel with all of them: on the right, on a phone from the bottom. In an answer from a language model the label leads to the closest sentence of its passage |

The server is FastAPI, the interface is React. The rules of `answer.py`, `passages.py` and `utils.py` are the same in the browser demo: there they run in [Pyodide](https://pyodide.org), and the two models run through [Transformers.js](https://huggingface.co/docs/transformers.js).

### The models in the browser

Together the two models weigh 942 MB. [backend/export_models.py](backend/export_models.py) keeps every word in Ukrainian letters and, from the 60,000 most common words, those in Latin letters, numbers and signs: 53,903 of 250,002. It rounds the weights to 8 bits. That leaves 91 MB. What this costs in quality is in the columns "demo" and "server" of the first table. With 4 bits the models were 20 MB smaller but answered twice as slowly. The 8-bit models round all texts of one run together, so the page scores them one at a time: then the score of a text does not depend on its neighbours.

The files are in the release [browser-models-1](https://github.com/LatkoArtem/History-RAG-Chatbot/releases/tag/browser-models-1), the Demo workflow downloads them. Both models are published under Apache 2.0: [search](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2), [ranking](https://huggingface.co/cross-encoder/mmarco-mMiniLMv2-L12-H384-v1).

<img src="assets/screens/missing.webp" alt="The question when the Vietnam War began. The answer says that this text does not have the answer and never mentions Vietnam. Below are the three closest passages and three questions to ask instead" width="100%">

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

The first start downloads both models from Hugging Face, about 1 GB. No account is needed. When the server says "Application startup complete", start the interface in a second terminal in the same folder:

```bash
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173 and pick one of the example questions. The button in the top right corner switches the language of the page and of the demo text.

### Your own text

Press the paper clip or drop a file on the page: `.txt` or `.md` in UTF-8, or `.docx`, up to 20 MB. Lines like `# Title` or `§ 7. Title` and Word headings become the names of the sections. The file stays open after a restart of the server. The cross next to its name brings the demo text back. One text at a time: a new file replaces the previous one.

The same from the command line, then restart the server:

```bash
python backend/ingest.py path/to/book.docx
```

`--tokens` makes the passages shorter and `--overlap` sets how much neighbouring passages share. The index is in `backend/index`.

The first version of the project answered from a Ukrainian school textbook on world history. The book is protected by copyright, so this version does not include it.

### Answers from a language model

Copy `.env.example` to `.env`, set `GROQ_API_KEY`, restart the server and reload the page. The default model is `openai/gpt-oss-20b`, `LLM_MODEL` changes it. The question and the 10 passages are then sent to Groq. Without the key your text and questions stay on your computer.

The same file explains the other variables: `EMBEDDING_MODEL`, `INDEX_DIR`, `CORS_ORIGINS` and `VITE_API_URL`. If a port is taken, set the new one in two places and restart both:

- Interface: `npm run dev -- --port 5174` and `CORS_ORIGINS=http://localhost:5174`.
- Server: `--port 8001` in the `uvicorn` command and `VITE_API_URL=http://127.0.0.1:8001`.

### The browser demo on your computer

```bash
pip install onnx onnxruntime
python backend/export_models.py
cd frontend
npx vite build --mode pages
```

`export_models.py` writes the smaller models to `frontend/public/models` and checks them on the questions. `npx vite preview --mode pages` then serves the demo at http://localhost:4173/History-RAG-Chatbot/.

## Tests

From the root of the project, with the same virtual environment:

```bash
pip install -r backend/requirements-dev.txt
python -m pytest
```

They use the real models. They check the rules of `answer.py` without models, the numbers of the server in the tables above (one question may differ on another processor), the server over HTTP with files of your own and broken files, the cleaning of the text and `.txt`, `.md` and `.docx` files.

The interface has its own tests. They open the built page in Chrome, with replies in the format of the server instead of the server, and check the labels and the panel of sources, the queue of questions, a failed answer, a doubtful answer, a file of your own, the page without an answer, the button to the end of the conversation and the conversation after a reload:

```bash
cd frontend
npm run build
npm test
```

GitHub Actions runs both.

What was checked and how:

- The browser demo: in Chrome at widths 360, 390, 768 and 1440, in both languages, in the light and the dark theme, with a `.docx` of my own and a broken file, and with the download of the models blocked. The server version with both models: the same steps at 1440 in English and at 390 in Ukrainian.
- The numbers of the demo were measured with the same small models in Python. Then the 64 questions of the first table were asked on the page in Chrome: every answer fell into the same row of the table, and one had another second sentence.
- Requests to Groq: only against a local stub server that repeats the format from its documentation. How the page shows such an answer was checked with a made-up one.

<img src="assets/screens/phone.webp" alt="The page on a phone in Ukrainian. The sources are open from the bottom over the conversation, and the sentence about Armstrong is highlighted in passage 1, the space race" width="40%">

## What it does not do yet

- The quality of the answers from the language model is not measured, and this version was not run with a live Groq key.
- It answers with sentences of the text and does not explain or sum up. "Tell me about…" and "Who was…" often get only the closest passages.
- It can quote a wrong sentence without a warning, mostly when the text has no answer, see the first table: "How many people live in Berlin today?" gets the two million residents of the blockade. "When did the Berlin Wall fall?" gets a warning and two other dates: the sentence about the opened border does not mention the wall. "When did the Marshall Plan end?" gets a warning too, because the sentence with the years does not name the plan.
- It does not remember the previous question, so every question has to be complete.
- One text at a time, no PDF. In a DOCX it reads the paragraphs and tables of the page itself. Pictures, footnotes, headers and footers, text boxes, content controls, tables inside other tables and text added with Track Changes but not accepted yet are skipped.
- There are no accounts and no limit on requests. Run the server on your own computer, not on a public one.
