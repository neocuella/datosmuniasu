"""Identifica letras por la forma del glifo.

La mayoría de los PDF mensuales de HESAKA pasaron por PostScript -> Ghostscript y perdieron
la tabla que dice qué letra es cada código (no tienen ToUnicode): al copiar el texto sale
basura. Pero la fuente incrustada conserva el dibujo de cada letra. Acá se arma una "huella"
del dibujo (los puntos del contorno) y se la compara con huellas de letras conocidas, que
salen de:
  - los PDF de HESAKA que sí tienen texto legible (mismas fuentes: DejaVu, Carlito, Liberation, Calibri)
  - las fuentes Arial y Times New Roman del sistema
"""
import io, re, hashlib
import pymupdf
from fontTools.ttLib import TTFont

pymupdf.TOOLS.mupdf_display_errors(False)
pymupdf.TOOLS.mupdf_display_warnings(False)


def base_name(name: str) -> str:
    """'KOMDLQ+LiberationSansFID220HGSet2' -> 'LiberationSans'"""
    name = re.sub(r"^[A-Z]{6}\+", "", name)
    name = re.sub(r"FID\d+HGSet\d+$", "", name)
    return name.replace(",", "-").replace(" ", "")


def glyph_print(tt: TTFont, gname: str):
    """Huella de un glifo: hash de los puntos del contorno, en milésimas de em."""
    upm = tt["head"].unitsPerEm
    glyf = tt["glyf"]
    try:
        coords, ends, _flags = glyf[gname].getCoordinates(glyf)
    except Exception:
        return None
    if len(coords) == 0:
        return "vacio"
    k = 1000 / upm
    pts = tuple((round(x * k), round(y * k)) for x, y in coords)
    return hashlib.md5(repr((pts, tuple(ends))).encode()).hexdigest()[:16]


def open_embedded(doc, xref):
    name, ext, typ, buf = doc.extract_font(xref)
    if not buf or ext not in ("ttf", "otf"):
        return None
    try:
        tt = TTFont(io.BytesIO(buf), lazy=False)
    except Exception:
        return None
    return tt if "glyf" in tt else None


def parse_tounicode(stream: bytes):
    """CMap ToUnicode -> {codigo: texto}"""
    s = stream.decode("latin-1")
    out = {}
    def u(hexs):
        b = bytes.fromhex(hexs)
        try:
            return b.decode("utf-16-be")
        except Exception:
            return ""
    for blk in re.findall(r"beginbfchar(.*?)endbfchar", s, flags=re.S):
        for a, b in re.findall(r"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>", blk):
            out[int(a, 16)] = u(b)
    for blk in re.findall(r"beginbfrange(.*?)endbfrange", s, flags=re.S):
        for a, b, c in re.findall(r"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>", blk):
            lo, hi, start = int(a, 16), int(b, 16), int(c, 16)
            for i in range(hi - lo + 1):
                try:
                    out[lo + i] = chr(start + i)
                except ValueError:
                    pass
        for a, b, arr in re.findall(r"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[(.*?)\]", blk, flags=re.S):
            lo = int(a, 16)
            for i, hx in enumerate(re.findall(r"<([0-9A-Fa-f]+)>", arr)):
                out[lo + i] = u(hx)
    return out


def code_to_glyph(doc, xref, tt):
    """{codigo de caracter en el PDF: nombre de glifo en la fuente incrustada}"""
    obj = doc.xref_object(xref, compressed=True)
    order = tt.getGlyphOrder()
    if "/Type0" in obj:  # Identity-H: el código es el índice del glifo
        return {i: g for i, g in enumerate(order)}
    out = {}
    cm = tt["cmap"] if "cmap" in tt else None
    if cm:
        t10 = next((t for t in cm.tables if (t.platformID, t.platEncID) == (1, 0)), None)
        t30 = next((t for t in cm.tables if (t.platformID, t.platEncID) == (3, 0)), None)
        t31 = next((t for t in cm.tables if (t.platformID, t.platEncID) == (3, 1)), None)
        if t30:
            for c, g in t30.cmap.items():
                out[c & 0xFF] = g
        if t10:
            for c, g in t10.cmap.items():
                out.setdefault(c, g)
        if t31 and not out:
            for c, g in t31.cmap.items():
                if c < 256:
                    out[c] = g
    return out


def fonts_of(doc, max_pages=None):
    """{xref: nombre base} de todas las fuentes usadas en el documento."""
    seen = {}
    n = doc.page_count if max_pages is None else min(doc.page_count, max_pages)
    for pn in range(n):
        for f in doc.get_page_fonts(pn, full=True):
            seen.setdefault(f[0], f[3])
    return seen
