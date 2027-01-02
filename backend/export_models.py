"""Готує обидві моделі пошуку для демо в браузері: з 942 МБ лишається 91.

    pip install onnx onnxruntime
    python backend/export_models.py

Модель знає сто мов, і майже вся її вага це словник. Лишаємо слова українськими літерами й найуживаніші
латиницею, а числа округлюємо до 8 бітів (4 біти легші лише на 20 МБ, але вдвічі повільніші). Результат лежить у frontend/public/models. Наприкінці те саме, що
check_answers.py, але вже з цими моделями.
"""
import json
import re
import shutil
import sys
from pathlib import Path

import numpy as np
import onnxruntime
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from tokenizers import Tokenizer
from transformers import AutoModel, AutoModelForSequenceClassification, AutoTokenizer

from check_answers import check
from config import DEMO_TEXTS, EMBEDDING_MODEL, RANKING_MODEL, ROOT
from passages import all_text, make_passages
from rag_bot import Book

FOLDER = ROOT / "frontend/public/models"
MOST_USED = 60_000  # слова у словнику стоять від найчастішого
UKRAINIAN = "а-яіїєґА-ЯІЇЄҐ"
FOREIGN = re.compile(rf"[^\W\d_a-zA-Z{UKRAINIAN}]")  # літера не з латинки й не з української абетки


def words_to_keep(vocabulary):
    service = {0, 1, 2, 3, len(vocabulary) - 1}
    return [i for i, (word, _) in enumerate(vocabulary) if i in service
            or not FOREIGN.search(word) and (i < MOST_USED or re.search(f"[{UKRAINIAN}]", word))]


class FirstOutput(torch.nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, input_ids, attention_mask):
        return self.model(input_ids=input_ids, attention_mask=attention_mask, return_dict=False)[0]


def export(name, kind, output, folder):
    model, tokenizer = kind.from_pretrained(name).eval(), AutoTokenizer.from_pretrained(name)
    description = json.loads(tokenizer.backend_tokenizer.to_str())
    vocabulary = description["model"]["vocab"]
    keep = words_to_keep(vocabulary)
    description["model"]["vocab"] = [vocabulary[i] for i in keep]
    for token in description["added_tokens"]:
        token["id"] = keep.index(token["id"])
    embeddings = model.get_input_embeddings()
    embeddings.weight = torch.nn.Parameter(embeddings.weight[keep].detach())
    model.config.vocab_size = len(keep)

    shutil.rmtree(folder, ignore_errors=True)
    (folder / "onnx").mkdir(parents=True)
    tokenizer.save_pretrained(folder)
    (folder / "tokenizer.json").write_text(json.dumps(description, ensure_ascii=False), encoding="utf-8")
    model.config.save_pretrained(folder)
    full = folder / "full.onnx"
    sizes = {0: "batch", 1: "length"}
    example = torch.tensor([[0, 5, 2]])
    torch.onnx.export(FirstOutput(model), (example, torch.ones_like(example)), full, dynamo=False, opset_version=17,
                      input_names=["input_ids", "attention_mask"], output_names=[output],
                      dynamic_axes={"input_ids": sizes, "attention_mask": sizes, output: sizes})
    quantize_dynamic(full, folder / "onnx/model_quantized.onnx", weight_type=QuantType.QInt8, per_channel=True, reduce_range=True)
    full.unlink()
    size = sum(f.stat().st_size for f in folder.rglob("*") if f.is_file())
    print(f"{folder.name}: {len(vocabulary)} -> {len(keep)} words, {size / 1e6:.0f} MB")


class Small:
    """Готова модель, запущена так само, як у браузері."""

    def __init__(self, folder):
        self.tokenizer = Tokenizer.from_file(str(folder / "tokenizer.json"))
        self.tokenizer.enable_truncation(512)
        self.model = onnxruntime.InferenceSession(folder / "onnx/model_quantized.onnx")

    def __call__(self, *texts):
        ids = np.array([self.tokenizer.encode(*texts).ids])
        return self.model.run(None, {"input_ids": ids, "attention_mask": np.ones_like(ids)})[0][0]


class SmallBook(Book):
    def __init__(self, path, search, ranking):
        count = lambda text: len(search.tokenizer.encode(text, add_special_tokens=False).ids)  # noqa: E731
        self.found = make_passages(path, count, 126)
        self.text = all_text(self.found)
        self.model, self.ranking = search, ranking
        self.vectors = np.array([self.vector(p["text"]) for p in self.found])

    def vector(self, text):
        mean = self.model(text).mean(0)
        return mean / np.linalg.norm(mean)

    def search(self, question, k):
        return [self.found[i] for i in np.argsort(-self.vectors @ self.vector(question))[:k]]

    def rank(self, question, texts):
        return [float(self.ranking(question, text)[0]) for text in texts]


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    export(EMBEDDING_MODEL, AutoModel, "last_hidden_state", FOLDER / "search")
    export(RANKING_MODEL, AutoModelForSequenceClassification, "logits", FOLDER / "ranking")
    search, ranking = Small(FOLDER / "search"), Small(FOLDER / "ranking")
    for lang, path in DEMO_TEXTS.items():
        for part, questions in json.loads(path.with_name("questions.json").read_text(encoding="utf-8"))[lang].items():
            counts, failures = check(SmallBook(path, search, ranking), questions)
            print(f"\n{lang}, {part}:", ", ".join(f"{name} {n}" for name, n in counts.items()))
            print(*failures, sep="\n")
