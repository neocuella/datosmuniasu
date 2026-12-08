#!/usr/bin/env python3
"""Arma data/work/glyph_db.json: huella de glifo -> letra, a partir de fuentes conocidas.

Uso: .venv/bin/python scripts/build_glyph_db.py
"""
import json, sys, glob
from pathlib import Path
from collections import defaultdict, Counter
import pymupdf
from fontTools.ttLib import TTFont
sys.path.insert(0, str(Path(__file__).parent))
from glyphs import base_name, glyph_print, open_embedded, parse_tounicode, code_to_glyph, fonts_of

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "data" / "work" / "glyph_db.json"

SYSTEM_FONTS = [
    "/System/Library/Fonts/Supplemental/Arial.ttf",
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    "/System/Library/Fonts/Supplemental/Times New Roman.ttf",
    "/System/Library/Fonts/Supplemental/Times New Roman Bold.ttf",
    "/System/Library/Fonts/Supplemental/Verdana.ttf",
]
WANTED = set(range(0x20, 0x7F)) | set(range(0xA0, 0x100)) | {0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022}

db = defaultdict(Counter)       # huella(str) -> Counter(letra)
families = defaultdict(set)     # huella -> familias donde se vio

def add(fp, ch, fam):
    if fp is None or not ch:
        return
    key = fp
    if ch == "\xad":
        ch = "-"
    db[key][ch] += 1
    families[key].add(fam)

# 1) fuentes del sistema
for path in SYSTEM_FONTS:
    if not Path(path).exists():
        continue
    tt = TTFont(path, lazy=False)
    cmap = tt.getBestCmap()
    n = 0
    for cp, g in cmap.items():
        if cp in WANTED:
            add(glyph_print(tt, g), chr(cp), Path(path).stem); n += 1
    print(f"sistema  {Path(path).name:32s} {n} glifos")

# 2) PDF legibles de HESAKA (tienen ToUnicode)
def harvest(pdf):
    doc = pymupdf.open(pdf)
    got = Counter()
    for xref, name in fonts_of(doc, max_pages=40).items():
        key = doc.xref_get_key(xref, "ToUnicode")
        if key[0] != "xref":
            continue
        tou = parse_tounicode(doc.xref_stream(int(key[1].split()[0])))
        tt = open_embedded(doc, xref)
        if tt is None or not tou:
            continue
        c2g = code_to_glyph(doc, xref, tt)
        fam = base_name(name)
        for code, text in tou.items():
            g = c2g.get(code)
            if g is None or len(text) != 1:
                continue
            add(glyph_print(tt, g), text, fam); got[fam] += 1
    return got

for pdf in sorted(glob.glob(str(RAW / "**" / "*.pdf"), recursive=True)):
    got = harvest(pdf)
    if got:
        print(f"pdf      {Path(pdf).relative_to(RAW)!s:34s} {dict(got)}")

# resolver conflictos: una huella debería ser siempre la misma letra
out, conflicts = {}, 0
for key, cnt in db.items():
    (ch, n), *rest = cnt.most_common()
    if rest and key != "vacio":
        conflicts += 1
        print("  conflicto", key, dict(cnt), families[key])
    if key.startswith("vacio"):
        ch = " "
    out[key] = ch
# 3) letras identificadas a ojo (hoja de contactos), para las formas que no aparecen en ninguna fuente conocida
manual = json.loads((Path(__file__).parent / "glyph_manual.json").read_text(encoding="utf-8"))
for key, v in manual.items():
    out.setdefault(key, v["letra"])
print(f"manual   {len(manual)} huellas")
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(out, ensure_ascii=False, indent=0, sort_keys=True), encoding="utf-8")
print(f"\n{len(out)} huellas, {conflicts} conflictos -> {OUT.relative_to(ROOT)}")
