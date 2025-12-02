import os

DOCUMENT_PATH = "backend\scool_books\check_cleaned.txt"  # Файл, який аналізуємо (результат попередньої чистки)

def analyze_chars():
    """
    Код для перевірки усіх символів, які залишилися після очистки,
    для того щоб перевірити.
    """
    if not os.path.exists(DOCUMENT_PATH):
        print(f"Файл {DOCUMENT_PATH} не знайдено. Спочатку запустіть скрипт очищення.")
        return

    with open(DOCUMENT_PATH, "r", encoding="utf-8") as f:
        text = f.read()

    # Витягуємо унікальні символи і сортуємо їх
    unique_chars = sorted(list(set(text)))

    print(f"Всього унікальних символів: {len(unique_chars)}")

    print("ВСІ СИМВОЛИ РЯДКОМ:")
    print("".join(unique_chars))

    # Виводимо детальний список (код -> символ) для підозрілих знаків
    print("ДЕТАЛІ (Спецсимволи та пунктуація):")
    for char in unique_chars:
        if not char.isalnum(): # Якщо це не буква і не цифра
            code = f"\\u{ord(char):04x}"
            # Замінюємо невидимі символи на опис, щоб їх було видно
            display_char = char
            if char == '\n': display_char = '\\n (Enter)'
            if char == '\t': display_char = '\\t (Tab)'
            if char == ' ': display_char = "' ' (Space)"

            print(f"{code} : {display_char}")

if __name__ == "__main__":
    analyze_chars()