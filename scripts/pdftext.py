"""Lee una página de PDF como filas de celdas, aunque el texto esté "roto".

Cada letra se identifica por su dibujo (ver glyphs.py) cuando la fuente no trae ToUnicode.
Las letras se recorren en el orden en que el PDF las dibuja: LibreOffice/Excel escriben
cada celda de corrido, así que un salto de posición marca el comienzo de otra celda.
"""
import json, re
from pathlib import Path
import pymupdf
from glyphs import glyph_print, open_embedded

ROOT = Path(__file__).resolve().parent.parent
_DB = None

def glyph_db():
    global _DB
    if _DB is None:
        _DB = json.loads((ROOT / "data" / "work" / "glyph_db.json").read_text(encoding="utf-8"))
    return _DB

C1 = {i: bytes([i]).decode("cp1252", "replace") for i in range(0x80, 0xA0)}

class FontTable:
    """Para una fuente del PDF: índice de glifo -> letra."""
    def __init__(self, doc, xref, name):
        self.name = re.sub(r"^[A-Z]{6}\+", "", name)
        self.has_tounicode = doc.xref_get_key(xref, "ToUnicode")[0] == "xref"
        self.table = None
        self.unknown = {}
        if not self.has_tounicode:
            tt = open_embedded(doc, xref)
            if tt is not None:
                db = glyph_db()
                self.table = []
                for gid, g in enumerate(tt.getGlyphOrder()):
                    fp = glyph_print(tt, g)
                    ch = db.get(fp) if fp else None
                    if ch is None and fp:
                        self.unknown[gid] = fp
                    self.table.append(ch)

    def char(self, ucs, gid):
        if self.table is not None:
            ch = self.table[gid] if gid < len(self.table) else None
            if ch is None:
                return "�"
        else:
            ch = chr(ucs)
        if len(ch) == 1 and 0x80 <= ord(ch) < 0xA0:
            ch = C1[ord(ch)]
        return ch


class Reader:
    def __init__(self, path):
        self.doc = pymupdf.open(path)
        self.fonts = {}          # xref -> FontTable
        self.unknown_used = {}   # huella -> veces

    def _page_fonts(self, pn):
        out = []
        for f in self.doc.get_page_fonts(pn, full=True):
            xref, name = f[0], f[3]
            if xref not in self.fonts:
                self.fonts[xref] = FontTable(self.doc, xref, name)
            out.append(self.fonts[xref])
        return out

    def rows(self, pn):
        """[[(u0, u1, texto, tamaño), ...] por fila], ordenadas de arriba a abajo y de izquierda a derecha."""
        page = self.doc[pn]
        pf = self._page_fonts(pn)
        cells = []
        cur = None
        for sp in page.get_texttrace():
            fname = sp["font"]
            ft = next((f for f in pf if f.name == fname), None) or next((f for f in pf if f.name.startswith(fname)), None)
            dx, dy = sp["dir"]
            size = sp["size"]
            if size < 1.5 or ft is None:   # texto invisible / marcas
                cur = None
                continue
            for ucs, gid, (ox, oy), (bx0, by0, bx1, by1) in sp["chars"]:
                u = ox * dx + oy * dy
                v = -ox * dy + oy * dx
                # extremo del glifo en la dirección del texto
                ends = (bx0 * dx + by0 * dy, bx1 * dx + by1 * dy)
                u1 = max(max(ends), u)
                ch = ft.char(ucs, gid)
                if ch == "�" and ft.table is not None and gid in ft.unknown:
                    k = ft.unknown[gid]; self.unknown_used[k] = self.unknown_used.get(k, 0) + 1
                if (cur is not None and abs(v - cur[4]) < 0.3 * size and abs(size - cur[3]) < 0.01
                        and -0.12 * size <= u - cur[1] <= 0.22 * size):
                    cur[1] = u1; cur[2].append(ch)
                else:
                    cur = [u, u1, [ch], size, v]
                    cells.append(cur)
            # un span nuevo puede continuar la misma celda (misma fuente): no se corta acá
        # agrupar por fila
        cells.sort(key=lambda c: c[4])
        rows, row, last_v = [], [], None
        for c in cells:
            if last_v is not None and c[4] - last_v > 0.45 * c[3]:
                rows.append(row); row = []
            row.append(c); last_v = c[4]
        if row:
            rows.append(row)
        out = []
        for row in rows:
            row.sort(key=lambda c: c[0])
            merged = []
            for c in row:
                # una celda puede cambiar de fuente por una sola letra (ej. una Ñ): se vuelve a unir
                if merged and -0.5 * c[3] <= c[0] - merged[-1][1] <= 0.22 * c[3]:
                    merged[-1][1] = max(merged[-1][1], c[1]); merged[-1][2] = merged[-1][2] + c[2]
                else:
                    merged.append([c[0], c[1], list(c[2]), c[3]])
            out.append([(c[0], c[1], "".join(c[2]), c[3]) for c in merged])
        return out


_MOJI = re.compile(r"[ÃÂ][\u0080-ÿŒœŠšŸŽžƒˆ˜–-›€™]")

def fix_text(s: str) -> str:
    """Arregla los acentos que la Municipalidad publicó mal codificados (ej. 'Ã‘' -> 'Ñ') y espacios."""
    if "Ã" in s or "Â" in s:
        def rep(m):
            try:
                return m.group(0).encode("cp1252").decode("utf-8")
            except Exception:
                return m.group(0)
        s = _MOJI.sub(rep, s)
    s = s.replace(" ", " ")
    return re.sub(r"\s+", " ", s).strip()
