#!/usr/bin/env python3
"""Build the bundled Delphin offline SQLite dictionary.

Generates `Sources/DelphinCore/Resources/delphin_offline_dict.sqlite` from a
JSON lexicon file (default: `Scripts/seed_lexicon.json`).

Usage:
    python3 Scripts/build_offline_dict.py
    python3 Scripts/build_offline_dict.py --input custom.json --output path/to/dict.sqlite
"""

from __future__ import annotations

import argparse
import json
import sqlite3
from pathlib import Path


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS entries (
    word TEXT PRIMARY KEY NOT NULL COLLATE NOCASE,
    lemma TEXT NOT NULL,
    word_len INTEGER NOT NULL,
    kk_phonetic TEXT,
    definitions_json TEXT NOT NULL,
    examples_json TEXT NOT NULL DEFAULT '[]'
);

CREATE INDEX IF NOT EXISTS idx_entries_word_len ON entries(word_len);
CREATE INDEX IF NOT EXISTS idx_entries_lemma ON entries(lemma);
"""


def build_database(input_path: Path, output_path: Path) -> int:
    with input_path.open("r", encoding="utf-8") as f:
        records = json.load(f)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    if output_path.exists():
        output_path.unlink()

    conn = sqlite3.connect(output_path)
    try:
        conn.executescript(SCHEMA_SQL)
        rows = []
        for item in records:
            word = item["word"].strip().lower()
            lemma = item.get("lemma", word).strip().lower()
            kk = item.get("kkPhonetic")
            definitions = item.get("definitions", [])
            examples = item.get("examples", [])
            rows.append(
                (
                    word,
                    lemma,
                    len(word),
                    kk,
                    json.dumps(definitions, ensure_ascii=False),
                    json.dumps(examples, ensure_ascii=False),
                )
            )

        conn.executemany(
            """
            INSERT OR REPLACE INTO entries
                (word, lemma, word_len, kk_phonetic, definitions_json, examples_json)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            rows,
        )
        conn.commit()
        conn.execute("VACUUM")
        return len(rows)
    finally:
        conn.close()


def main() -> None:
    script_dir = Path(__file__).resolve().parent
    package_dir = script_dir.parent
    parser = argparse.ArgumentParser(description="Build Delphin offline SQLite dictionary")
    parser.add_argument(
        "--input",
        type=Path,
        default=script_dir / "seed_lexicon.json",
        help="Path to JSON lexicon input",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=package_dir / "Sources" / "DelphinCore" / "Resources" / "delphin_offline_dict.sqlite",
        help="Output SQLite database path",
    )
    args = parser.parse_args()
    count = build_database(args.input, args.output)
    print(f"Built {args.output} with {count} entries.")


if __name__ == "__main__":
    main()
