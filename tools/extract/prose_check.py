"""Flag summaries that share a run of words with a rulebook's text.

    python -I tools/extract/prose_check.py [words]      (default: 6)

Local only: needs the book extracts, which never enter the repository. Reads the compiled GM
ruleset and reports every summary or note that shares a run of N or more consecutive words
with any book text, so copied wording can be rewritten in our own words.
"""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
COMPILED = ROOT / "packages" / "data" / "compiled" / "apocalypto-2046-v2.gm.json"
BOOKS = [
    Path(r"C:\Users\mjone\Dropbox\Books - RPG\5 - Apocalypto\Apocalypto 2026\_work\src"),
    ROOT / "tools" / "extract" / "_src",
]
# Game terms and stock phrases that any paraphrase repeats.
ALLOWED = {"once per session", "as a free action", "the end of the"}


def words(text: str) -> list[str]:
    text = text.replace("’", "'").replace("‘", "'").replace("—", " ").replace("–", " ")
    return re.findall(r"[a-z0-9+']+", text.lower())


def main() -> None:
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 6
    grams: set[tuple[str, ...]] = set()
    for folder in BOOKS:
        for f in sorted(folder.glob("*.txt")):
            w = words(f.read_text(encoding="utf-8", errors="ignore"))
            grams.update(tuple(w[i : i + n]) for i in range(len(w) - n + 1))
    items = json.loads(COMPILED.read_text(encoding="utf-8"))["items"]
    hits = 0
    for it in items:
        for field in ("summary", "notes"):
            text = it.get(field)
            if not text:
                continue
            w = words(text)
            runs = {" ".join(w[i : i + n]) for i in range(len(w) - n + 1) if tuple(w[i : i + n]) in grams}
            runs = {r for r in runs if not any(a in r for a in ALLOWED)}
            if runs:
                hits += 1
                print(f"[{it['layer']}] {it['kind']} {it['id']} {field}: {' | '.join(sorted(runs))}")
    print(f"{hits} fields share a {n}-word run with a book")


if __name__ == "__main__":
    main()
