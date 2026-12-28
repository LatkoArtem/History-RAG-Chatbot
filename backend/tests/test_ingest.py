import sys

import docx
import pytest

import ingest


def write(path, text, encoding="utf-8"):
    path.write_text(text, encoding=encoding)
    return path


def search(embeddings, question):
    store, book = ingest.open_index(embeddings)
    return store.similarity_search(question, k=1)[0], book


def test_sections_of_txt_and_md(tmp_path):
    txt = write(tmp_path / "book.txt", "\ufeffПередмова.\n§ 1.\tВступ\nПерший роз- діл.\n§ 2. Порожній\n§\u00a03. Війна\nТретій. Див. § 1 вище.\n§ без номера не є назвою.\n")
    assert ingest.split_sections(ingest.read_text(txt)) == [
        ("", "Передмова."), ("§ 1. Вступ", "Перший розділ."), ("§ 3. Війна", "Третій. Див. § 1 вище.\n§ без номера не є назвою.")]
    md = write(tmp_path / "book.md", "# Книга\n## Розділ\nТекст #1.\n<!-- нотатка\nавтора -->\n")
    assert ingest.split_sections(ingest.read_text(md)) == [("Розділ", "Текст #1.")]
    md.write_text("# Розділ\nТекст.", encoding="utf-8-sig")  # Блокнот Windows ставить на початку невидимий знак
    assert ingest.split_sections(ingest.read_text(md)) == [("Розділ", "Текст.")]


def test_docx_with_headings_and_table(tmp_path):
    document = docx.Document()
    document.add_heading("Стародавній Рим", 1)
    document.add_paragraph("За легендою, місто за\u00adснували у 753\u00a0році до н. е.")
    table = document.add_table(4, 3)
    table.cell(0, 0).merge(table.cell(0, 1)).text = "Перший імператор"
    table.cell(0, 2).text = "Октавіан Август"
    # однакові й порожні клітинки лишаються на своїх місцях, рядок без тексту зникає
    for column, text in enumerate(["Легіонів", "28", "28"]):
        table.cell(1, column).text = text
    table.cell(3, 2).text = "25"
    document.add_heading("Порожня таблиця", 1)
    document.add_table(2, 2)
    document.save(tmp_path / "Рим.docx")
    assert ingest.split_sections(ingest.read_text(tmp_path / "Рим.docx")) == [
        ("Стародавній Рим", "За легендою, місто заснували у 753 році до н. е.\n\n"
                            "Перший імператор | Октавіан Август\n\nЛегіонів | 28 | 28\n\n| | 25")]


def test_model_reads_every_passage_to_the_end(tmp_path, embeddings):
    """Модель пошуку читає 128 токенів і мовчки відкидає решту, тому довших уривків бути не може."""
    text = " ".join(f"Подія {i} сталася в місті номер {i * 7} за участю послів." for i in range(300)) + " " + "довге" * 300
    passages = ingest.make_passages(write(tmp_path / "long.txt", text), embeddings)
    model = embeddings._client
    assert max(len(model.tokenizer(p.page_content)["input_ids"]) for p in passages) <= model.max_seq_length
    together = " ".join(p.page_content for p in passages)
    assert all(f"Подія {i} сталася в місті номер {i * 7} за" in together for i in range(300))


def test_fact_at_the_end_of_a_long_section_is_found(tmp_path, embeddings):
    text = "# Господарство\n" + "Селяни вирощували пшеницю, жито та овес і продавали їх на ярмарках. " * 15
    text += "Першу залізницю в цьому краї збудували 1861 року.\n# Освіта\n" + "Школи відкривали при монастирях, учителів бракувало. " * 15
    ingest.build_index(write(tmp_path / "book.md", text), embeddings)
    passage, _ = search(embeddings, "Коли з'явилася залізниця?")
    assert "1861" in passage.page_content and passage.metadata["section"] == "Господарство"


def test_changed_file_with_the_same_strange_name_replaces_the_index(tmp_path, embeddings):
    name = "Моя історія & нотатки #1 (50%).txt"
    ingest.build_index(write(tmp_path / name, "Замок збудували 1410 року."), embeddings)
    ingest.build_index(write(tmp_path / name, "Замок збудували 1530 року."), embeddings)
    store, book = ingest.open_index(embeddings)
    assert book == name
    assert store.get()["documents"] == ["Замок збудували 1530 року."]


def test_failed_run_keeps_the_previous_index(tmp_path, embeddings, monkeypatch):
    ingest.build_index(write(tmp_path / "good.txt", "Замок збудували 1410 року."), embeddings)
    with monkeypatch.context() as patch:
        patch.setattr(type(embeddings), "embed_documents", lambda *_: 1 / 0)
        with pytest.raises(ZeroDivisionError):
            ingest.build_index(write(tmp_path / "next.txt", "Інший текст."), embeddings)
    assert search(embeddings, "Коли збудували замок?")[1] == "good.txt"
    ingest.build_index(tmp_path / "next.txt", embeddings)
    assert search(embeddings, "Що це?")[1] == "next.txt"


def test_index_of_another_model_is_refused(tmp_path, embeddings, monkeypatch):
    ingest.build_index(write(tmp_path / "book.txt", "Текст."), embeddings)
    monkeypatch.setattr(ingest, "EMBEDDING_MODEL", "other/model")
    with pytest.raises(RuntimeError, match="ingest.py"):
        ingest.open_index(embeddings)


@pytest.mark.parametrize("name, content, options, message", [
    ("book.pdf", b"%PDF", [], ".docx"),
    ("empty.txt", b" \n\n", [], "no text"),
    ("old.txt", "Історія".encode("cp1251"), [], "UTF-8"),
    ("missing.txt", None, [], "no file"),
    ("book.txt", b"Text.", ["--tokens", "127"], "126"),
    ("book.txt", b"Text.", ["--tokens", "20", "--overlap", "20"], "overlap"),
])
def test_command_explains_what_is_wrong(tmp_path, monkeypatch, name, content, options, message):
    if content is not None:
        (tmp_path / name).write_bytes(content)
    monkeypatch.setattr(sys, "argv", ["ingest.py", str(tmp_path / name), *options])
    with pytest.raises(SystemExit) as stop:
        ingest.main()
    assert message in str(stop.value)
    assert not (tmp_path / "index").exists()


def test_command_with_options(tmp_path, monkeypatch, capsys, embeddings):
    path = write(tmp_path / "book.txt", "Перше речення про замок. Друге речення про міст. Третє речення про млин.")
    monkeypatch.setattr(sys, "argv", ["ingest.py", str(path), "--tokens", "12", "--overlap", "0"])
    ingest.main()
    assert "book.txt: 3" in capsys.readouterr().out
    assert search(embeddings, "міст")[0].page_content == "Друге речення про міст."


def test_neighbouring_passages_share_the_overlap(tmp_path, monkeypatch, embeddings):
    path = write(tmp_path / "book.txt", "Перше речення про замок. Друге речення про міст. Третє речення про млин.")
    monkeypatch.setattr(sys, "argv", ["ingest.py", str(path), "--tokens", "20", "--overlap", "12"])
    ingest.main()
    assert ingest.open_index(embeddings)[0].get()["documents"] == [
        "Перше речення про замок. Друге речення про міст.", "Друге речення про міст. Третє речення про млин."]
