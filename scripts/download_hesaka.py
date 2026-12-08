#!/usr/bin/env python3
"""Descarga todo lo publicado en HESAKA (Municipalidad de Asunción).

Fuentes:
  1. Planillas mensuales en PDF (2018 -> hoy): paginas /hesaka, /hesaka/2 y /hesaka/hesaka-archivo
  2. Resumen de salarios anual en PDF (2016 -> 2025): /hesaka/resumen-de-salarios-anual
  3. Visor nuevo (hesaka.asuncion.gov.py): CSV del mes publicado + parametros + filtros

Uso:  python3 -I scripts/download_hesaka.py [carpeta_destino]
Escribe data/raw/manifest.json con cada archivo, su URL de origen, tamaño y sha256.
"""
import hashlib, html, json, re, sys, time, urllib.request, urllib.error
from pathlib import Path

UA = "Mozilla/5.0 (compatible; hesaka-archiver/1.0)"
BASE = "https://www.asuncion.gov.py"
APP = "https://hesaka.asuncion.gov.py"
MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
         "setiembre", "octubre", "noviembre", "diciembre"]
ALIAS = {"septiembre": "setiembre", "novimbre": "noviembre"}

def get(url, tries=4, timeout=180):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read(), dict(r.headers)
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            last = e
            time.sleep(2 + 3 * i)
    raise RuntimeError(f"no se pudo bajar {url}: {last}")

def main_html(url):
    raw, _ = get(url)
    s = raw.decode("utf-8", "replace")
    s = re.sub(r"<(script|style)[^>]*>.*?</\1>", "", s, flags=re.S)
    m = re.search(r"<main.*?</main>", s, flags=re.S)
    return m.group(0) if m else s

def month_links(page_html):
    """Devuelve [(anio, mes, url, etiqueta)] siguiendo los titulos de año de la pagina."""
    out, year = [], None
    # tokens: titulos con un año, o enlaces a PDF
    for m in re.finditer(r"<h\d[^>]*>(.*?)</h\d>|<a[^>]+href=\"([^\"]+\.pdf)\"[^>]*>(.*?)</a>", page_html, flags=re.S | re.I):
        if m.group(1) is not None:
            t = re.sub(r"<[^>]+>", "", m.group(1))
            y = re.search(r"\b(20\d\d)\b", t)
            if y:
                year = int(y.group(1))
            continue
        url = html.unescape(m.group(2))
        label = html.unescape(re.sub(r"<[^>]+>", "", m.group(3))).strip()
        if label.lower().startswith(("descarga", "desargar")):
            continue
        key = re.sub(r"[^a-záéíóú]", " ", label.lower()).split()
        mes = None
        for w in key:
            w = ALIAS.get(w, w)
            if w in MESES:
                mes = MESES.index(w) + 1
        if mes is None:  # la etiqueta no tiene el mes: probar con el nombre del archivo
            fn = url.rsplit("/", 1)[-1].lower()
            for i, mm in enumerate(MESES):
                if mm in fn or (mm == "noviembre" and "novimbre" in fn):
                    mes = i + 1
        out.append((year, mes, url, label))
    return out

def save(dest: Path, data: bytes):
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(data)

def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "data/raw").resolve()
    manifest, problems = [], []

    def fetch(url, rel, kind, **meta):
        dest = root / rel
        if dest.exists() and dest.stat().st_size > 0:
            data = dest.read_bytes(); headers = {}
            status = "ya estaba"
        else:
            data, headers = get(url)
            save(dest, data)
            status = "ok"
            time.sleep(0.4)
        if rel.endswith(".pdf") and not data.startswith(b"%PDF"):
            problems.append(f"{rel}: no parece PDF")
        manifest.append({"tipo": kind, "archivo": rel, "url": url, "bytes": len(data),
                         "sha256": hashlib.sha256(data).hexdigest(),
                         "last_modified": headers.get("Last-Modified"), **meta})
        print(f"[{status}] {rel}  {len(data)/1e6:.2f} MB", flush=True)

    # 1) planillas mensuales
    seen = set()
    for page in (f"{BASE}/hesaka", f"{BASE}/hesaka/2", f"{BASE}/hesaka/hesaka-archivo"):
        for year, mes, url, label in month_links(main_html(page)):
            if url in seen:
                continue
            seen.add(url)
            if not year or not mes:
                problems.append(f"sin año/mes: {url} ({label})")
                continue
            try:
                fetch(url, f"mensual/{year}/{year}-{mes:02d}.pdf", "planilla_mensual",
                      anio=year, mes=mes, etiqueta=label, pagina=page)
            except RuntimeError as e:
                problems.append(str(e))

    # 2) resumen anual
    page = f"{BASE}/hesaka/resumen-de-salarios-anual"
    for m in re.finditer(r"<a[^>]+href=\"([^\"]+\.pdf)\"[^>]*>(.*?)</a>", main_html(page), flags=re.S | re.I):
        url = html.unescape(m.group(1)); label = re.sub(r"<[^>]+>", "", m.group(2)).strip()
        if url in seen:
            continue
        seen.add(url)
        y = re.search(r"(20\d\d)", label) or re.search(r"(20\d\d)\.pdf", url)
        year = int(y.group(1))
        try:
            fetch(url, f"resumen_anual/resumen_{year}.pdf", "resumen_anual", anio=year, etiqueta=label, pagina=page)
        except RuntimeError as e:
            problems.append(str(e))

    # 3) visor nuevo
    params = json.loads(get(f"{APP}/api/parametros")[0])
    tag = f"{params['anio']}-{int(params['mes']):02d}"
    for ep, rel in (("api/parametros", f"visor/{tag}/parametros.json"),
                    ("api/filtros", f"visor/{tag}/filtros.json"),
                    ("api/export/csv", f"visor/{tag}/{params.get('archivoCsv', 'Planilla_Salarios.csv')}")):
        try:
            fetch(f"{APP}/{ep}", rel, "visor", anio=params["anio"], mes=params["mes"])
        except RuntimeError as e:
            problems.append(str(e))

    (root / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    total = sum(x["bytes"] for x in manifest)
    print(f"\n{len(manifest)} archivos, {total/1e6:.1f} MB en {root}")
    if problems:
        print("PROBLEMAS:"); [print("  -", p) for p in problems]

if __name__ == "__main__":
    main()
