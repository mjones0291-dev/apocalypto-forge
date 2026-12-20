"""Extract a rulebook PDF to page-marked text for the local extraction tools.

    python -I tools/extract/pdf_extract.py <book-id> <pdf-path>

Writes tools/extract/_src/<book-id>.txt (gitignored: book text never enters the repository),
with "=== PDF PAGE n ===" before each page as the older _work/src extracts have, and with the
purchaser watermark lines removed. Needs pdftotext (Git for Windows ships one).
"""

import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
WATERMARK = re.compile(r"Matthew Jones \(Order")


def main() -> None:
    book, pdf = sys.argv[1], Path(sys.argv[2])
    out = HERE / "_src" / f"{book}.txt"
    out.parent.mkdir(exist_ok=True)
    text = subprocess.run(
        ["pdftotext", "-layout", "-enc", "UTF-8", str(pdf), "-"],
        check=True,
        capture_output=True,
    ).stdout.decode("utf-8")
    pages = text.split("\f")
    with out.open("w", encoding="utf-8", newline="\n") as f:
        for n, page in enumerate(pages, start=1):
            if not page.strip():
                continue
            lines = [ln for ln in page.splitlines() if not WATERMARK.search(ln)]
            f.write(f"=== PDF PAGE {n} ===\n")
            f.write("\n".join(lines).rstrip() + "\n\n")
    print(f"{out}: {len(pages)} pages")


if __name__ == "__main__":
    main()
