#!/usr/bin/env python3
"""Convierte los PDF de HESAKA a CSV.

  data/raw/mensual/AAAA/AAAA-MM.pdf      -> data/planillas/planilla_AAAA-MM.csv
  data/raw/resumen_anual/resumen_AAAA.pdf -> data/resumen/resumen_AAAA.csv

Uso: .venv/bin/python scripts/extract.py [--solo 2026-09] [--procesos 8]
Deja un informe en data/work/extract_report.json (filas, totales, cosas raras).
"""
import csv, json, re, sys, argparse, statistics
from pathlib import Path
from collections import Counter
from multiprocessing import Pool
sys.path.insert(0, str(Path(__file__).parent))
from pdftext import Reader, fix_text

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
NUM = re.compile(r"^-?\d[\d.]*$")
YEAR = re.compile(r"^(19|20)\d\d$")
class _Relaciones:
    """Valores de la columna 'Relación Laboral' tal como aparecen en las planillas (con sus variantes)."""
    rx = re.compile(r"^(NOMBRADOS?|CONTRATADOS?|JORNALEROS?|HONORARIOS?|COMISIONADOS?(\s+JM)?|PERMANENTES?)$")
    def __contains__(self, t):
        return bool(self.rx.match(t))
RELACIONES = _Relaciones()

def to_int(s):
    s = s.replace(".", "").replace(",", "")
    try:
        return int(s)
    except ValueError:
        return None

def clean_cells(row):
    out = []
    for u0, u1, t, size in row:
        t2 = fix_text(t)
        if t2:
            out.append((u0, u1, t2))
    return out

GLUED = re.compile(r"^(-?\d{1,3}(?:\.\d{3})+|-?\d+|#+)\s*((?:\d+\s?%|[^\d\s.,#%-]).*)$")
PORCENTAJE = re.compile(r"^\d{1,3}\s?%")   # conceptos como '30% NOCTURNO': no son un número pegado

def unglue(cells):
    """En algunos PDF un número alineado a la derecha queda pegado al texto de la celda siguiente
    ('77600SACHERO...', '30.000GRATIFICACION', '###SUELDO BASICO'): se separa en dos celdas.
    La segunda lleva la marca True: su posición inicial es estimada."""
    out = []
    for u0, u1, t in cells:
        m = GLUED.match(t)
        if m and not YEARISH.match(t) and not PORCENTAJE.match(t):
            mid = u0 + (u1 - u0) * len(m.group(1)) / max(1, len(t))
            out.append((u0, mid, m.group(1), False)); out.append((mid, u1, m.group(2), True))
        else:
            out.append((u0, u1, t, False))
    return out

YEARISH = re.compile(r"^(19|20)\d\d$|^[12]\.[09]\d\d$")

def as_year(t):
    t = t.replace(".", "")
    return t if YEAR.match(t) else None

# ——— Planilla mensual ———

def planilla(pdf: Path):
    """Cada fila: cédula | nombre | relación | monto | concepto | dependencia | cargo | año de ingreso.
    Las columnas se reconocen por posición: de las filas "limpias" se aprende dónde empieza cada
    una, y con eso se ubican las celdas de todas las filas (algunos PDF parten las celdas por palabra)."""
    rd = Reader(str(pdf))
    pages = [[unglue(clean_cells(r)) for r in rd.rows(pn)] for pn in range(rd.doc.page_count)]
    is_ced = lambda t: t.replace(".", "").isdigit()
    KEYS = ("nombre", "monto_fin", "concepto", "dependencia", "cargo", "anio_fin")
    limpias = {k: Counter() for k in KEYS}   # filas sin celdas pegadas
    todas = {k: Counter() for k in KEYS}
    deps, cargos = set(), set()              # textos vistos en cada columna, para separar celdas que se tocan
    for rows in pages:
        for c in rows:
            # fila completa: cedula, nombre, relacion, monto, concepto, dependencia, [cargo], año
            if (len(c) in (7, 8) and is_ced(c[0][2]) and c[2][2].upper() in RELACIONES
                    and NUM.match(c[3][2]) and as_year(c[-1][2])):
                for learn in ((todas,) if any(x[3] for x in c) else (todas, limpias)):
                    learn["nombre"][round(c[1][0])] += 1; learn["monto_fin"][round(c[3][1])] += 1
                    learn["concepto"][round(c[4][0])] += 1; learn["dependencia"][round(c[5][0])] += 1
                    learn["anio_fin"][round(c[-1][1])] += 1
                    if len(c) == 8:
                        learn["cargo"][round(c[6][0])] += 1
                deps.add(c[5][2])
                if len(c) == 8:
                    cargos.add(c[6][2])
    learn = limpias if all(limpias.values()) else todas
    if not all(learn.values()):
        return None, {"archivo": pdf.name, "error": "no se encontraron filas completas para aprender las columnas",
                      "paginas": rd.doc.page_count, "aprendido": {k: v.most_common(2) for k, v in learn.items()}}
    col = {k: v.most_common(1)[0][0] for k, v in learn.items()}
    TOL = 3
    deps = sorted(deps, key=len, reverse=True); cargos = sorted(cargos, key=len, reverse=True)
    def cut(text, vocab):
        """'...JORN EXTDIRECCION DE HACIENDA' -> ('...JORN EXT', 'DIRECCION DE HACIENDA')"""
        for v in vocab:
            if len(text) > len(v) and text.endswith(v):
                return text[:-len(v)].strip(), v
        return None
    out, skipped, odd = [], [], Counter()
    for pn, rows in enumerate(pages):
        for cells in rows:
            if len(cells) < 4 or not is_ced(cells[0][2]) or cells[0][0] > col["nombre"]:
                txt = " | ".join(c[2] for c in cells)
                if txt:
                    skipped.append((pn + 1, txt[:160]))
                    if cells and is_ced(cells[0][2]) and len(cells) > 2:
                        odd["fila_con_cedula_salteada"] += 1
                continue
            rec = {"nombre": [], "relacion_laboral": [], "monto": None, "concepto": [], "dependencia": [], "cargo": [], "anio_ingreso": ""}
            ilegible = False
            for i, (u0, u1, t, pegada) in enumerate(cells[1:], start=1):
                if pegada:   # venía pegada a un número: después de la cédula es el nombre; después del monto, el concepto
                    sp = cut(t, deps) if (i > 1 and u1 > col["dependencia"] + 5) else None
                    if sp:
                        rec["concepto"].append(sp[0]); rec["dependencia"].append(sp[1]); odd["separada_concepto_dependencia"] += 1
                    else:
                        rec["nombre" if i == 1 else "concepto"].append(t)
                elif u0 >= col["cargo"] - TOL:
                    if (as_year(t) or t == "0") and abs(u1 - col["anio_fin"]) <= 6:
                        rec["anio_ingreso"] = as_year(t) or ""
                    else:
                        rec["cargo"].append(t)
                elif u0 >= col["dependencia"] - TOL:
                    # una dependencia larga puede tocar la columna del cargo y quedar pegada
                    sp = cut(t, cargos) if u1 > col["cargo"] + 5 else None
                    if sp:
                        rec["dependencia"].append(sp[0]); rec["cargo"].append(sp[1]); odd["separada_dependencia_cargo"] += 1
                    else:
                        rec["dependencia"].append(t)
                elif u0 >= col["concepto"] - TOL:
                    sp = cut(t, deps) if u1 > col["dependencia"] + 5 else None
                    if sp:
                        rec["concepto"].append(sp[0]); rec["dependencia"].append(sp[1]); odd["separada_concepto_dependencia"] += 1
                    else:
                        if u1 > col["dependencia"] + 5:
                            odd["concepto_pasa_de_columna"] += 1
                        rec["concepto"].append(t)
                elif NUM.match(t) and rec["monto"] is None:
                    rec["monto"] = to_int(t)
                elif set(t) == {"#"}:
                    ilegible = True      # la planilla original muestra ### (la columna era angosta)
                elif t.upper() in RELACIONES and u0 > col["nombre"] + 40:
                    rec["relacion_laboral"].append(t)
                else:
                    rec["nombre"].append(t)
            if rec["monto"] is None:
                odd["monto_ilegible" if ilegible else "sin_monto"] += 1
            if not rec["relacion_laboral"]:
                odd["sin_relacion"] += 1
            out.append({"cedula": cells[0][2].replace(".", ""), "pagina": pn + 1,
                        **{k: (" ".join(v) if isinstance(v, list) else v) for k, v in rec.items()}})
    titulo = next((s[1] for s in skipped if "Planilla de Salarios" in s[1]), "")
    info = {"archivo": pdf.name, "titulo_pdf": titulo, "paginas": rd.doc.page_count, "filas": len(out),
            "cedulas": len({r["cedula"] for r in out}), "monto_total": sum(r["monto"] or 0 for r in out),
            "salteadas": len(skipped),
            "muestra_salteadas": [s for s in skipped if not re.search(r"Planilla de Salarios|C[eé]dula.*Nombre|^P[aá]gina \d+|^\w+_20\d\d$", s[1])][:12],
            "raro": dict(odd), "letras_sin_identificar": sum(rd.unknown_used.values()),
            "relaciones": dict(Counter(r["relacion_laboral"] for r in out)), "columnas": col}
    return out, info

# ——— Resumen anual ———

def resumen(pdf: Path):
    rd = Reader(str(pdf))
    pages = [[clean_cells(r) for r in rd.rows(pn)] for pn in range(rd.doc.page_count)]
    # los montos están alineados a la derecha: sus bordes derechos marcan las 12 columnas (13 si hay total)
    ends = Counter()
    for rows in pages[:60]:
        for cells in rows:
            for u0, u1, t in cells[1:]:
                if NUM.match(t):
                    ends[round(u1)] += 1
    anchors = []
    for u, n in sorted(ends.items()):
        if anchors and u - anchors[-1][0] <= 6:
            if n > anchors[-1][1]:
                anchors[-1] = (u, n)
        else:
            anchors.append((u, n))
    top = max(n for _, n in anchors)
    anchors = [u for u, n in anchors if n >= top * 0.05]
    if len(anchors) not in (12, 13):
        return None, {"archivo": pdf.name, "error": f"se esperaban 12 o 13 columnas de montos, hay {len(anchors)}: {anchors}"}
    out, skipped, total_row = [], [], None
    cedula = None
    for pn, rows in enumerate(pages):
        for cells in rows:
            if not cells:
                continue
            label_cells = [c for c in cells if not NUM.match(c[2]) or c[1] < anchors[0] - 25]
            num_cells = [c for c in cells if c not in label_cells]
            label = " ".join(c[2] for c in label_cells)
            if not num_cells:
                if label:
                    skipped.append((pn + 1, label[:120]))
                continue
            vals = [0] * len(anchors)
            for u0, u1, t in num_cells:
                k = min(range(len(anchors)), key=lambda i: abs(anchors[i] - u1))
                vals[k] = to_int(t) or 0
            vals = vals[:12]
            if re.match(r"^\d[\d.]*$", label):
                cedula = label.replace(".", "")
                out.append([cedula, "__TOTAL__"] + vals)
            elif label.lower().startswith("total general"):
                total_row = vals
            elif cedula is not None:
                out.append([cedula, label] + vals)
            else:
                skipped.append((pn + 1, label[:120]))
    tot = [sum(r[2 + m] for r in out if r[1] == "__TOTAL__") for m in range(12)]
    info = {"archivo": pdf.name, "paginas": rd.doc.page_count, "filas": len(out),
            "cedulas": sum(1 for r in out if r[1] == "__TOTAL__"), "columnas": len(anchors),
            "total_por_mes": tot, "total_general_pdf": total_row,
            "coincide_total": (total_row == tot) if total_row else None,
            "salteadas": len(skipped), "muestra_salteadas": skipped[:8],
            "letras_sin_identificar": sum(rd.unknown_used.values())}
    return out, info

# ——— Tareas ———

def job(path_str):
    pdf = Path(path_str)
    try:
        if "resumen_anual" in path_str:
            rows, info = resumen(pdf)
            if rows:
                dest = ROOT / "data" / "resumen" / (pdf.stem.lower() + ".csv")
                dest.parent.mkdir(parents=True, exist_ok=True)
                with open(dest, "w", newline="", encoding="utf-8") as f:
                    w = csv.writer(f); w.writerow(["cedula", "concepto"] + [f"m{m:02d}" for m in range(1, 13)]); w.writerows(rows)
        else:
            rows, info = planilla(pdf)
            if rows:
                dest = ROOT / "data" / "planillas" / f"planilla_{pdf.stem}.csv"
                dest.parent.mkdir(parents=True, exist_ok=True)
                cols = ["cedula", "nombre", "relacion_laboral", "monto", "concepto", "dependencia", "cargo", "anio_ingreso", "pagina"]
                with open(dest, "w", newline="", encoding="utf-8") as f:
                    w = csv.DictWriter(f, fieldnames=cols); w.writeheader(); w.writerows(rows)
        info["pdf"] = str(pdf.relative_to(RAW))
        return info
    except Exception as e:
        import traceback
        return {"pdf": str(pdf.relative_to(RAW)), "error": repr(e), "trace": traceback.format_exc()[-600:]}

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--solo", help="filtra por texto en la ruta, ej. 2026-09 o resumen_2016")
    ap.add_argument("--procesos", type=int, default=8)
    a = ap.parse_args()
    pdfs = sorted(str(p) for p in list((RAW / "mensual").rglob("*.pdf")) + list((RAW / "resumen_anual").glob("*.pdf")))
    if a.solo:
        pdfs = [p for p in pdfs if a.solo in p]
    with Pool(min(a.procesos, max(1, len(pdfs)))) as pool:
        infos = []
        for info in pool.imap_unordered(job, pdfs):
            infos.append(info)
            if "error" in info:
                print(f"ERROR {info['pdf']}: {info['error']}", flush=True)
            else:
                extra = f"total Gs {info['monto_total']:,}" if "monto_total" in info else f"coincide_total={info.get('coincide_total')}"
                print(f"ok {info['pdf']:36s} filas={info['filas']:6d} cedulas={info['cedulas']:5d} salteadas={info['salteadas']:3d} sin_id={info['letras_sin_identificar']} {extra}", flush=True)
    infos.sort(key=lambda i: i["pdf"])
    rep = ROOT / "data" / "work" / "extract_report.json"
    if not a.solo:
        rep.write_text(json.dumps(infos, ensure_ascii=False, indent=1), encoding="utf-8")
    else:
        print(json.dumps(infos, ensure_ascii=False, indent=1)[:3500])

if __name__ == "__main__":
    main()
