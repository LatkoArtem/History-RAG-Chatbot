"""Кроки з answer.py для браузера: моделі там запускає JavaScript, а правила лишаються тут."""
import json
from pathlib import Path

from answer import answer
from passages import make_passages

steps = None


def split(path, count, limit):
    return json.dumps(make_passages(Path(path), count, limit))


def begin(question, text):
    global steps
    steps = answer(question, text, has_model=False)
    return advance("null")


def advance(result):
    try:
        return json.dumps({"step": steps.send(json.loads(result))})
    except StopIteration as done:
        return json.dumps({"done": done.value})
