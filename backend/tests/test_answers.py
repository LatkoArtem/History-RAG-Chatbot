"""Правила з answer.py: спершу без моделей, потім на демо-текстах зі справжніми."""
import json
import re

import pytest

from answer import NONE, answer, unknown_names
from check_answers import check
from config import DEMO_TEXTS
from ingest import open_demo
from rag_bot import Book

PASSAGES = [
    {"section": "Місяць", "text": "Армстронг ступив на Місяць. Коллінз чекав на орбіті."},
    {"section": "Берлін", "text": "Мур звели 1961 року. Його відкрили 1989 року."},
]
TEXT = "\n".join(p["text"] for p in PASSAGES)


def run(question, written=None):
    """Замість моделей: уривки за порядком, оцінка дорівнює кількості спільних слів."""
    words = lambda text: set(re.findall(r"\w+", text.lower()))  # noqa: E731
    does = {
        "search": lambda _, k: PASSAGES[:k],
        "rank": lambda q, texts: [len(words(q) & words(text)) for text in texts],
        "write": lambda *_: written,
    }
    steps, result = answer(question, TEXT, has_model=written is not None), None
    try:
        while True:
            name, *values = steps.send(result)
            result = does[name](*values)
    except StopIteration as done:
        return done.value


def test_quote_comes_with_the_number_of_its_source():
    reply = run("Якого року його відкрили?")
    assert reply["answer"] == "«Його відкрили 1989 року.» [1]"
    assert reply["sources"][0] == {**PASSAGES[1], "quotes": ["Його відкрили 1989 року."]}  # друга модель поставила цей уривок першим
    assert reply["sources"][1]["quotes"] == []


def test_a_name_that_is_not_in_the_text_means_no_answer():
    assert run("Коли звели мур у Відні?")["answer"] is None
    assert unknown_names("Хто воював у В'єтнамі та Кореї?", "Війна в Корея.") == ["В'єтнамі"]
    assert unknown_names("Що сталося з Розою?", "Роза Паркс") == [] == unknown_names("Скільки дала Америка?", "американська допомога")
    assert unknown_names("Коли обрали президента ПАР?", "Африка") == []  # скорочення в тексті часто розписане
    assert unknown_names("Who led Vietnam after King’s speech about Vietnam?", "king of France") == ["Vietnam"]
    assert unknown_names("Хто це був? Розкажи про Відень.", "Мур у Берліні") == ["Відень"]  # перше слово речення не назва


def test_model_text_is_tied_to_sentences_of_the_sources():
    reply = run("Що сталося?", "Мур звели 1961 року [1, 2]. На Місяць ступив Армстронг [1].[7]")
    assert reply["answer"] == "Мур звели 1961 року [1][2]. На Місяць ступив Армстронг [1]."  # джерела 7 немає
    assert reply["sources"][1]["quotes"] == ["Мур звели 1961 року."]
    assert "Армстронг ступив на Місяць." in reply["sources"][0]["quotes"]


def test_model_can_say_that_there_is_no_answer():
    reply = run("Що сталося?", f"{NONE}.")
    assert reply["answer"] is None and len(reply["sources"]) == 2


@pytest.mark.parametrize("part", ["tune", "test"])
@pytest.mark.parametrize("lang", DEMO_TEXTS)
def test_numbers_in_the_readme(embeddings, ranking, lang, part):
    questions = json.loads(DEMO_TEXTS[lang].with_name("questions.json").read_text(encoding="utf-8"))[lang][part]
    counts, failures = check(Book(open_demo(embeddings, lang), ranking), questions)
    expected = {  # перший уривок, факт у цитаті, відмова без відповіді в тексті
        ("uk", "tune"): (20, 19, 11), ("en", "tune"): (23, 21, 10),
        ("uk", "test"): (12, 11, 10), ("en", "test"): (12, 11, 11),
    }[lang, part]
    # Одне запитання запасу: на іншому процесорі числа моделі відрізняються в останніх знаках
    assert all(got >= want - 1 for got, want in zip((counts["first"], counts["fact quoted"], counts["missing refused"]), expected)), (counts, failures)
    assert counts["in 5"] == counts["answered"]
