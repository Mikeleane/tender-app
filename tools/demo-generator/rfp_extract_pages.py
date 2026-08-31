import argparse
import json
from pypdf import PdfReader

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf", required=True)
    args = ap.parse_args()

    reader = PdfReader(args.pdf)
    pages = []
    for i, page in enumerate(reader.pages):
        try:
            text = page.extract_text() or ""
        except Exception:
            text = ""
        pages.append({"page": i + 1, "text": text})

    print(json.dumps({"pages": pages}, ensure_ascii=False))

if __name__ == "__main__":
    main()