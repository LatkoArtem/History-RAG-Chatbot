"""Правила з answer.py: спершу без моделей, потім на демо-текстах зі справжніми."""
import json
import re

import pytest

from answer import NONE, answer, respell
from check_answers import check
from config import DEMO_TEXTS
from ingest import open_demo
from passages import all_text, make_passages
from rag_bot import Book

PASSAGES = [
    {"section": "Місяць", "text": "Армстронг ступив на Місяць. Коллінз чекав на орбіті."},
    {"section": "Берлін", "text": "Мур звели 1961 року. Його відкрили 1989 року."},
]
unknown_names = lambda question, text: respell(question, text)[1]  # noqa: E731


def run(question, written=None, passages=PASSAGES):
    """Замість моделей: уривки за порядком, оцінка дорівнює подвоєній кількості спільних слів."""
    words = lambda text: set(re.findall(r"\w+", text.lower()))  # noqa: E731
    does = {
        "search": lambda _, k: passages[:k],
        "rank": lambda q, texts: [2 * len(words(q) & words(text)) for text in texts],
        "write": lambda *_: written,
    }
    steps, result = answer(question, all_text(passages), has_model=written is not None), None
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


@pytest.mark.parametrize("lang", DEMO_TEXTS)
def test_a_section_title_is_a_part_of_the_text(lang):
    passages = make_passages(DEMO_TEXTS[lang], len, 2000)
    assert [p["section"] for p in passages if unknown_names(f"? About {p['section']}", all_text(passages))] == []


@pytest.mark.parametrize("question, text, asked, unknown", [
    ("Tell me about Chernobyl", "the Chornobyl plant", "Tell me about Chornobyl", []),
    ("When was Pripyat evacuated?", "residents of Prypiat", "When was Prypiat evacuated?", []),
    ("Хто такий Джон Кенеді?", "Джон Кеннеді", "Хто такий Джон Кеннеді?", []),
    ("What year did the Soviet Union end?", "the USSR was ceasing to exist", "What year did the USSR end?", []),
    ("What year did the Soviet Union end?", "the Soviet Union and the USSR", "What year did the Soviet Union end?", []),
    ("Про розпад Радянського Союзу", "СРСР припиняє існування", "Про розпад СРСР", []),
    ("When did the European Union appear?", "the USSR in Europe", "When did the European Union appear?", ["Union"]),
    ("What is the capital of Australia?", "Austria joined later", "What is the capital of Australia?", ["Australia"]),
    ("Розкажи про Чорнобиль", "Чорнобильська катастрофа", "Розкажи про Чорнобиль", []),
    ("Де сталася аварія в Чорнобилі?", "Чорнобильської атомної станції", "Де сталася аварія в Чорнобилі?", []),
    ("Що було в Полтаві?", "Полтавська битва", "Що було в Полтаві?", []),
])
def test_a_name_can_be_spelled_in_another_way(question, text, asked, unknown):
    assert respell(question, text) == (asked, unknown)


def war(*sentences):
    return [{"section": "Війна", "part": 1, "text": " ".join(sentences)}]


def test_when_is_answered_with_a_date_of_the_right_end():
    passages = war("Війна почалася 1950 року.", "Коли війна йшла, загинув полковник.", "Війна тривала, і 1953 року підписали перемир'я.")
    assert run("Коли закінчилася війна?", passages=passages)["answer"].startswith("«Війна тривала, і 1953 року")
    assert run("Коли почалася війна?", passages=passages)["answer"] == "«Війна почалася 1950 року.» [1]"
    passages = war("The blockade of Berlin began in 1948.", "The blockade was lifted in 1949.")
    assert run("When did the blockade of Berlin end?", passages=passages)["sources"][0]["quotes"][0] == "The blockade was lifted in 1949."


def test_two_close_sentences_come_with_a_warning():
    reply = run("Хто підписав угоду?", passages=war("Угоду підписав Іваненко.", "Угоду підписав Петренко.", "Дощило."))
    assert reply["answer"] == "«Угоду підписав Іваненко.» [1]\n«Угоду підписав Петренко.» [1]" and reply["sure"] is False
    reply = run("Хто підписав угоду?", passages=war("Угоду підписав Іваненко.", "Дощило."))
    assert reply["answer"] == "«Угоду підписав Іваненко.» [1]" and reply["sure"] is True


def test_a_sentence_that_leans_on_the_previous_one_brings_it_along():
    passages = war("Референдум був 1 грудня 1991 року.", "Прийшли майже всі.", "Того самого дня обрали президента Кравчука.", "Його привітали.")
    context = lambda question: run(question, passages=passages)["context"][0]  # noqa: E731
    assert context("Коли обрали президента Кравчука?") == "Референдум був 1 грудня 1991 року. …"  # потрібен рік
    assert context("Кого обрали президентом того самого дня?") == "Прийшли майже всі."
    assert context("Чи прийшли майже всі?") == ""


def test_a_question_without_words_is_not_searched():
    for question in ("а" * 480, "???", "🙂"):
        assert run(question) == {"answer": None, "sources": []}


def test_model_text_is_tied_to_sentences_of_the_sources():
    reply = run("Що сталося?", "Мур звели 1961 року [1, 2]. На Місяць ступив Армстронг [1].[7]")
    assert reply["answer"] == "Мур звели 1961 року [1][2]. На Місяць ступив Армстронг [1]."  # джерела 7 немає
    assert reply["sources"][1]["quotes"] == ["Мур звели 1961 року."]
    assert "Армстронг ступив на Місяць." in reply["sources"][0]["quotes"]


def test_model_can_say_that_there_is_no_answer():
    reply = run("Що сталося?", f"{NONE}.")
    assert reply["answer"] is None and len(reply["sources"]) == 2


EXPECTED = {  # перший уривок, серед показаних, упевнена й правильна цитата, відмова без відповіді в тексті; упевнена, але хибна цитата
    ("uk", "tune"): (29, 36, 18, 12, 3), ("en", "tune"): (32, 36, 22, 11, 0),
    ("uk", "test"): (12, 12, 10, 10, 0), ("en", "test"): (12, 12, 9, 11, 0),
    ("uk", "plain"): (14, 15, 9, 11, 2), ("en", "plain"): (14, 16, 11, 12, 1),
}


@pytest.mark.parametrize("lang, part", EXPECTED)
def test_numbers_in_the_readme(embeddings, ranking, lang, part):
    questions = json.loads(DEMO_TEXTS[lang].with_name("questions.json").read_text(encoding="utf-8"))[lang][part]
    counts, failures = check(Book(open_demo(embeddings, lang), ranking), questions)
    *good, wrong = EXPECTED[lang, part]
    # Одне запитання запасу: на іншому процесорі числа моделі відрізняються в останніх знаках
    assert all(counts[name] >= want - 1 for name, want in zip(("first", "in 5", "sure and right", "missing refused"), good)), (counts, failures)
    assert counts["sure and wrong"] + counts["missing quoted"] <= wrong + 1, (counts, failures)
