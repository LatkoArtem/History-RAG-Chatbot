"""Текст і відповідь без бібліотек пошуку: читання файлу, поділ на уривки, вибір речень.

Сервер і демо в браузері (frontend/src/browser) виконують цей самий файл.
"""
import re

from utils import clean_text

OVERLAP = 30  # токенів
# Заголовок розділу: «# Назва» або «§ 7. Назва» з нового рядка
HEADING = re.compile(r"(?m)^(?:#{1,6}[^\S\n]+|(?=§[^\S\n]*\d+\.))(\S.*)$")
# Межа речень: пробіл після крапки, коли далі велика літера або цифра
SENTENCE_END = r"(?<=[.!?…]) (?=[«\"(]?[А-ЯІЇЄҐA-Z\d])"


def read_text(path):
    """Текст файлу, у якому кожен заголовок починається з «#»."""
    suffix = path.suffix.lower()
    if suffix in (".txt", ".md"):
        try:
            text = path.read_text(encoding="utf-8-sig")
        except UnicodeDecodeError:
            raise ValueError(f"{path.name}: save the file as UTF-8.") from None
        return re.sub(r"<!--.*?-->", "", text, flags=re.S)
    if suffix != ".docx":
        raise ValueError(f"{path.name}: only .txt, .md and .docx files are supported.")

    import docx  # у браузері python-docx завантажується лише для такого файлу
    from docx.table import Table
    blocks = []
    for block in docx.Document(path).iter_inner_content():
        if isinstance(block, Table):
            for row in block.rows:
                # Об'єднана клітинка повторюється в кожному стовпці. Однаковий текст буває і в різних, тому порівнюємо самі клітинки
                cells = {cell._tc: cell.text for cell in row.cells}.values()
                if any(text.strip() for text in cells):
                    blocks.append(" | ".join(cells))
        elif block.text.strip():
            heading = block.style.name.startswith(("Heading", "Title"))
            blocks.append(f"# {' '.join(block.text.split())}" if heading else block.text)
    return "\n\n".join(blocks)


def split_sections(text):
    """[(назва розділу, очищений текст)]. Розділи без тексту пропущено."""
    before, *rest = HEADING.split(text)
    sections = [("", before), *zip(rest[::2], rest[1::2])]
    return [(clean_text(title), body) for title, raw in sections if (body := clean_text(raw))]


def split_body(text, count, limit, overlap, ends=("\n\n", "\n", SENTENCE_END, " ")):
    """Ділить на межі абзаців. Де абзац задовгий, на межі рядків, потім речень, слів і врешті будь-де."""
    if count(text) <= limit:
        return [text]
    cuts = [m.end() for m in re.finditer(ends[0], text)] if ends else range(limit // 2, len(text), limit // 2)
    passages, current = [], []
    for start, end in zip([0, *cuts], [*cuts, len(text)]):
        piece = text[start:end]
        if count(piece) > limit:
            passages += ["".join(current), *split_body(piece, count, limit, overlap, ends[1:])]
            current = []
            continue
        if count("".join(current) + piece) > limit:
            passages.append("".join(current))
            # Кінець уривка повторюється на початку наступного
            while current and (count("".join(current)) > overlap or count("".join(current) + piece) > limit):
                current.pop(0)
        current.append(piece)
    return [passage for raw in [*passages, "".join(current)] if (passage := raw.strip())]


def make_passages(path, count, limit, tokens=None, overlap=OVERLAP):
    """[{"section", "part", "text"}]. part: який це за порядком уривок розділу. count рахує токени, limit: скільки їх читає модель пошуку.

    Усе, що довше, модель мовчки відкидає, і знайти відкинуте вже не можна.
    """
    tokens = tokens or limit
    if not 0 <= overlap < tokens <= limit:
        raise ValueError(f"A passage can have up to {limit} tokens, and the overlap must be shorter than the passage.")
    sections = split_sections(read_text(path))
    if not sections:
        raise ValueError(f"{path.name}: the file has no text.")
    return [{"section": title, "part": part, "text": text}
            for title, body in sections for part, text in enumerate(split_body(body, count, tokens, overlap), 1)]


def all_text(passages):
    """Увесь текст із назвами розділів: у ньому answer.py шукає назви із запитання."""
    return "\n".join(f"{p['section']}. {p['text']}" for p in passages)


def split_sentences(text):
    return [s for s in re.split(rf"\n+|{SENTENCE_END}", text) if s]
