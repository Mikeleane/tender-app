import argparse, json, sys
from pathlib import Path

def extract_with_pypdf(pdf_path: Path) -> dict:
    from pypdf import PdfReader
    reader = PdfReader(str(pdf_path))
    texts = []
    for i, page in enumerate(reader.pages):
        try:
            t = page.extract_text() or ""
        except Exception:
            t = ""
        texts.append(t)
    full = "\n\n".join(texts).strip()
    return {"pages": len(reader.pages), "text": full}

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="infile", required=True)
    args = ap.parse_args()
    p = Path(args.infile)
    if not p.exists():
        print(json.dumps({"ok": False, "error": f"File not found: {p}"}))
        sys.exit(2)

    try:
        out = extract_with_pypdf(p)
        print(json.dumps({"ok": True, **out}, ensure_ascii=False))
    except Exception as e:
        print(json.dumps({"ok": False, "error": str(e)}))
        sys.exit(1)

if __name__ == "__main__":
    main()