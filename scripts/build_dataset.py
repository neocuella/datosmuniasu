#!/usr/bin/env python3
"""Arma public/data/muni.json, lo único que lee el sitio.

Entra:  data/planillas/*.csv (PDF mensuales ya convertidos), el CSV del visor (último mes),
        data/resumen/*.csv (resúmenes anuales) y data/referencias.csv
Sale:   muni.json: las personas, el último mes (una fila por persona) y la serie mensual.
        meses/AAAA-MM.json: la foto de cada uno de los otros meses (se baja al elegir ese mes).
        desglose/AAAA-MM.json: lo que cobró cada persona, concepto por concepto (al abrir una ficha).
        inicio.json: lo que el sitio necesita antes que la planilla: las medidas del estadio (para
        dibujarlo mientras baja muni.json) y cuánto pesa muni.json (para la barra de carga).

Cada persona va con su nombre, tal como lo publica la planilla, y sin cédula: el orden es al azar.
La planilla no dice el sexo de nadie: se estima por el nombre de pila (ver sexo_estimado).
Uso: .venv/bin/python scripts/build_dataset.py
"""
import csv, json, random, re, sys, unicodedata
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLAN = ROOT / "data" / "planillas"
RES = ROOT / "data" / "resumen"
VISOR = ROOT / "data" / "raw" / "visor"
OUT = ROOT / "public" / "data" / "muni.json"
DESGLOSE = OUT.parent / "desglose"   # una planilla por archivo, fila por fila: se baja solo al abrir una ficha
MESES = OUT.parent / "meses"         # la foto de cada mes que no es el último: se baja al elegir ese mes
INICIO = OUT.parent / "inicio.json"  # las medidas del estadio y el peso de muni.json, para arrancar antes
MES_FOTO = 10            # se compara octubre contra octubre (es el último mes publicado)
MAL_ROTULADOS = {"2025-03"}   # el enlace "Marzo 2025" del portal baja la planilla de marzo de 2024
VINCULOS = ["NOMBRADO", "JORNALERO", "CONTRATADO", "COMISIONADO", "HONORARIOS", "SIN DATO"]
BASICOS = ("SUELDO BASICO", "SUELDO", "SALARIO MENSUAL")
NOMBRES_SEXO = ROOT / "data" / "nombres_sexo.csv"   # lista armada a mano: nombre de pila -> M (mujer), H (hombre), ? o X
SEXO_A_MANO = ROOT / "data" / "sexo_a_mano.csv"     # personas que el nombre no alcanza a decidir: nombre completo -> M o H
LARGO_NOMBRE = 30        # los PDF cortan el nombre a 30 letras: la última palabra puede venir trunca
PARTICULAS = {"DE", "DEL", "LA", "LAS", "LOS", "DA", "DO", "DOS", "Y"}
VIUDA = re.compile(r"\bVDA\b|\bVIUDA\b")                        # 'VILLALBA VDA DE ROMERO'
CASADA = re.compile(r"\S DE (?!LA\b|LAS\b|LOS\b)\S")            # 'GONZALEZ DE ESPINOLA': el apellido del marido
RARO = re.compile(r"[^A-Za-zÁÉÍÓÚÑÜáéíóúñü ,.'-]")   # letras que no deberían estar en un nombre

def vinculo(r):
    r = r.upper().strip()
    for pref, v in (("NOMBR", 0), ("JORNAL", 1), ("CONTRAT", 2), ("COMISION", 3), ("HONOR", 4)):
        if r.startswith(pref):
            return v
    return 5

def sin_acentos(s):
    s = unicodedata.normalize("NFD", s)
    return "".join(ch for ch in s if unicodedata.category(ch) != "Mn")

def dep_key(name):
    """'DIR.DE SERVICIOS URBANOS' y 'DIRECCION DE SERVICIOS URBANOS' -> 'SERVICIOSURBANOS'"""
    s = sin_acentos(name.upper()).replace("�", "")
    s = re.sub(r"[^A-Z0-9 ]", " ", s)
    toks = s.split()
    while toks and re.match(r"^(DIREC+I?ON|DIRECC?|DIR|DIRECTORA?|GRAL|GENERAL|DE|DEL|LA|LAS|LOS|SE)$", toks[0]):
        toks.pop(0)
    return "".join(toks)

def dep_label(name):
    s = name.strip().rstrip(".")
    s = re.sub(r"^(DIREC+I[OÓ]N|DIRECC?(?:\.|\b)|DIR(?:\.|\b))\s*(GENERAL|GRAL\.?)?\s*(DE LA|DE LOS|DEL|DE)?\s*", "", s, flags=re.I)
    s = re.sub(r"\s+", " ", s).strip()
    small = {"de", "del", "la", "las", "los", "y", "en", "al", "a"}
    out = []
    for i, w in enumerate(s.split(" ")):
        lw = w.lower()
        if re.match(r"^\(?[A-Z]{2,4}\)?$", w) and lw.strip("()") not in small and len(w.strip("()")) <= 4 and w.strip("()") in ("IMA", "PMT", "CPJ", "DEB", "DAMA", "DM", "AS"):
            out.append(w)
        elif lw in small and i > 0:
            out.append(lw)
        else:
            out.append(lw[:1].upper() + lw[1:])
    return " ".join(out) or name

PORTUGUESES = {"JOÃO", "SIMÃO", "ADÃO", "SEBASTIÃO", "ESTEVÃO", "CONCEIÇÃO"}

def limpiar_nombre(s):
    """Algunos PDF traen rotas la Ñ y la Ü ('NU?EZ', 'NUĂ‘EZ', 'NUÃEZ', 'ARGÃELLO') y algún cero
    en lugar de la O ('J0RGE'). Se arreglan solo esos casos, que no dejan dudas."""
    s = s.replace("â€˜", "‘")              # la misma rotura, dos veces: 'CARMIĂ�â€˜A'
    s = re.sub(r"[ĂÃ]\ufffd?‘", "Ñ", s)
    s = re.sub(r"(?<=[A-ZÑ])\?(?=[A-ZÑ])", "Ñ", s)
    def palabra(m):
        w = m.group(0)
        if w in PORTUGUESES:
            return w
        w = re.sub(r"(?<=G)[ÃĂ](?=[EI])", "Ü", w)
        return re.sub(r"(?<=[A-ZÑ])[ÃĂ](?=[A-ZÑ])", "Ñ", w)
    s = re.sub(r"[A-ZÑÃĂÁÉÍÓÚÜÇ]+", palabra, s)
    s = re.sub(r"(?<=[A-ZÑ])0|0(?=[A-ZÑ])", "O", s)
    return re.sub(r"\s+", " ", s).strip()

def limpiar_dep(s):
    """Las roturas del PDF en los nombres de las dependencias: la Ó sale como 'Ă“', 'Ã', 'Ë' o '�'
    ('DIRECCIĂ“N', 'DIRECCI �N'), la Ñ como 'Ă‘', 'Ð', 'Ã' o '?' ('NI?EZ'), la Í como 'Ă�'
    ('POLICLĂ�NICO') y el número del mercado como 'Nro', 'N°', 'NÂş' o 'N?'."""
    s = s.replace("Ă“", "Ó").replace("Ă‘", "Ñ").replace("Ð", "Ñ")
    s = re.sub(r"[ĂÃ]\ufffd", "Í", s)
    s = re.sub(r"I\s*[ËÃ\ufffd]\s*N\b", "IÓN", s)
    s = re.sub(r"\bN(?:RO\.?|Âş|Â|°|º|\?)\s*(?=\d)", "Nº ", s, flags=re.I)
    s = re.sub(r"(?<=[A-Z])[?Ã](?=[A-Z])", "Ñ", s)
    s = s.replace("\ufffd", "")
    s = re.sub(r"\s+", " ", s).strip()
    return re.sub(r"POLICL[^A-Z]*NICO", "POLICLÍNICO", s)

def sexo_de_palabra(w, lista):
    """'M' (mujer) o 'H' (hombre) para un nombre de pila; '?' si no se sabe o sirve para los dos
    ('CRUZ', 'ALEXIS'); 'X' si ni siquiera es un nombre (un apellido en el lugar del nombre).
    Primero la lista armada a mano; si no está, la última letra (-A mujer, -O hombre), que en
    estos nombres casi no falla."""
    w = w.strip(".")
    if w == "MA" or w.startswith("MA."):   # 'MA.' y 'MA.ELENA': María, abreviado
        return "M"
    if w in lista:
        return lista[w]
    if len(w) > 2 and w[-1] in "AO":
        return "M" if w[-1] == "A" else "H"
    return "?"

def contexto_sexo(nombres, lista):
    """Lo que dice la planilla entera de los nombres que la lista sola no resuelve:
    - pilas: las palabras que van primeras después de la coma en dos personas o más (son nombres de
      pila, aunque alguna vez aparezcan antes de la coma);
    - enteros: cada nombre de pila que aparece completo, con su sexo (en qué puede terminar uno cortado);
    - votos: para cada primer nombre, cuántos de quienes lo llevan son mujer u hombre según el segundo
      ('ALEXIS RAMON', 'ALEXIS DAVID'...)."""
    primeros = Counter(); enteros = {}; votos = defaultdict(Counter)
    for w, sx in lista.items():
        if sx in ("M", "H"):
            enteros[w] = sx
    for n in nombres:
        if "," not in n:
            continue
        dados = [w.strip(".") for w in n.split(",", 1)[1].split()]
        if len(n) == LARGO_NOMBRE:
            dados = dados[:-1]                 # la última puede venir trunca
        if not dados:
            continue
        primeros[dados[0]] += 1
        for w in dados:
            sx = sexo_de_palabra(w, lista) if w not in PARTICULAS else "?"
            if sx in ("M", "H"):
                enteros.setdefault(w, sx)
        if len(dados) > 1 and dados[1] not in PARTICULAS:
            sx = sexo_de_palabra(dados[1], lista)
            if sx in ("M", "H"):
                votos[dados[0]][sx] += 1
    return {"pilas": {w for w, c in primeros.items() if c >= 2}, "enteros": enteros, "votos": votos}

def sexo_votado(w, ctx):
    """Para un primer nombre que no decide ('ALEXIS', uno raro), lo que dicen los demás que lo llevan
    primero: si son 3 o más y 4 de cada 5 son del mismo sexo según su segundo nombre, ese."""
    v = ctx["votos"].get(w)
    if not v:
        return "?"
    total = sum(v.values()); cual, cuantos = v.most_common(1)[0]
    return cual if total >= 3 and cuantos >= 0.8 * total else "?"

def sexo_de_cortada(w, lista, ctx):
    """La última palabra de un nombre de 30 letras justas puede venir trunca ('ANGEL' por 'ANGELA'):
    decide solo si todos los nombres enteros en los que puede terminar son del mismo sexo
    ('ROGELIO' sí; 'DANIEL', que puede ser 'DANIELA', no)."""
    sx = sexo_de_palabra(w, lista)
    if sx == "X":
        return sx
    sexos = {v for u, v in ctx["enteros"].items() if u.startswith(w) and u != w}
    if sx in ("M", "H"):
        sexos.add(sx)
    return sexos.pop() if len(sexos) == 1 else "?"

def sexo_estimado(nombre, lista, ctx):
    """0 mujer, 1 hombre, -1 sin determinar. Manda el primer nombre ('MARIA JOSE' es mujer y
    'JOSE MARIA', hombre). Si el primero no decide, se prueba con el segundo y, si tampoco, con el
    tercero ('ANGIE STEPHANIE FABIOLA').
    Es una estimación para mirar el conjunto, no un dato de cada persona."""
    apellidos, _, resto = nombre.partition(",")
    dados = [w.strip(".") for w in resto.split()]
    cortado = len(nombre) == LARGO_NOMBRE
    # a veces la planilla pone los nombres antes de la coma ('MARIA STELLA, CHAPARRO DE GODOY'): se
    # nota porque lo que va después es un apellido; entonces manda lo de antes, si es un nombre de pila
    primero = next((w for w in dados if w not in PARTICULAS), "")
    antes = apellidos.split()
    if sexo_de_palabra(primero, lista) == "X" and antes and (antes[0] in ctx["pilas"] or lista.get(antes[0]) in ("M", "H")):
        sx = sexo_de_palabra(antes[0], lista)
        if sx in ("M", "H"):
            return 0 if sx == "M" else 1
    vistos = 0
    pila = ""             # el primer nombre, por si al final hay que preguntarle al resto de la planilla
    tras_apellido = False
    for k, w in enumerate(dados):
        if vistos == 3:
            break
        if w in PARTICULAS:
            if vistos == 0:                    # 'DEL ROSARIO': el nombre es lo que sigue
                continue
            break                              # 'NATIVIDAD DE JESUS': lo que sigue no es otro nombre
        if tras_apellido and lista.get(w) not in ("M", "H"):
            break                              # después de un apellido, vale solo un nombre de la lista
        vistos += 1
        ultima = cortado and k == len(dados) - 1
        sx = sexo_de_cortada(w, lista, ctx) if ultima else sexo_de_palabra(w, lista)
        if sx in ("M", "H"):
            return 0 if sx == "M" else 1
        if sx == "X":
            if vistos == 1 and not tras_apellido:   # 'ACOSTA, NIÑO RUBEN': un apellido corrido de lugar
                tras_apellido = True; vistos = 0
                continue
            break
        if vistos == 1 and not ultima:
            pila = w
    if pila:
        sx = sexo_votado(pila, ctx)
        if sx in ("M", "H"):
            return 0 if sx == "M" else 1
    # si el nombre no alcanza: 'VDA' o 'APELLIDO DE APELLIDO' antes de la coma es casi siempre una
    # mujer casada (562 de cada 570 entre quienes el nombre sí dice el sexo)
    if VIUDA.search(apellidos) or CASADA.search(apellidos):
        return 0
    return -1

def load(per):
    if (VISOR / per).exists():
        f = next((VISOR / per).glob("*.csv"))
        return list(csv.DictReader(open(f, encoding="utf-8-sig"), delimiter=";"))
    return list(csv.DictReader(open(PLAN / f"planilla_{per}.csv", encoding="utf-8")))

def personas(rows):
    P = {}
    for r in rows:
        p = P.setdefault(r["cedula"], {"t": 0, "b": 0, "rel": Counter(), "dep": Counter(), "cargo": Counter(), "ing": Counter(), "nom": Counter(), "n": 0})
        m = int(r["monto"] or 0)
        p["t"] += m; p["n"] += 1
        if r["nombre"].strip():
            p["nom"][r["nombre"].strip()] += 1
        if r["concepto"].upper().strip() in BASICOS:
            p["b"] += m
        p["rel"][vinculo(r["relacion_laboral"])] += max(m, 1)
        if r["dependencia"]:
            p["dep"][r["dependencia"].strip()] += max(m, 1)
        if r["cargo"].strip():
            p["cargo"][r["cargo"].strip().upper()] += max(m, 1)
        y = (r["anio_ingreso"] or "").strip()
        if y.isdigit() and 1950 <= int(y) <= 2030:
            p["ing"][int(y)] += 1
    return P

def main():
    periodos = sorted(re.search(r"planilla_(\d{4}-\d\d)", f.name).group(1) for f in PLAN.glob("planilla_*.csv"))
    periodos = [p for p in periodos if p not in MAL_ROTULADOS]
    periodos += sorted(d.name for d in VISOR.iterdir() if re.match(r"^\d{4}-\d\d$", d.name) and d.name not in periodos)
    periodos.sort()
    ultimo = periodos[-1]
    fotos = [p for p in periodos if int(p[5:]) == MES_FOTO]
    if ultimo not in fotos:
        fotos.append(ultimo)

    serie, data = [], {}
    escritos = defaultdict(set)   # cedula -> todas las formas en que aparece su nombre, en cualquier mes
    ultimo_visto = defaultdict(dict)   # cedula -> forma del nombre -> último mes en que figura (desempata)
    ultimo_nom, ultimo_ing = {}, {}   # el último dato disponible manda
    for per in periodos:
        P = personas(load(per))
        for c, p in P.items():
            escritos[c].update(p["nom"])
            for nm in p["nom"]:
                ultimo_visto[c][limpiar_nombre(nm)] = per
            if p["nom"]:
                n = p["nom"].most_common(1)[0][0]
                # un mes con el nombre roto no pisa uno bueno de antes
                if c not in ultimo_nom or not RARO.search(limpiar_nombre(n)):
                    ultimo_nom[c] = n
            if p["ing"]:
                ultimo_ing[c] = p["ing"].most_common(1)[0][0]
        rel = Counter(p["rel"].most_common(1)[0][0] for p in P.values())
        serie.append({"p": per, "n": len(P), "t": sum(p["t"] for p in P.values()),
                      "v": [rel.get(i, 0) for i in range(len(VINCULOS))], "f": "planilla"})
        # de cada mes queda lo justo para armar su foto: (cobró, vínculo, dependencia, cargo)
        data[per] = {c: (p["t"], p["rel"].most_common(1)[0][0],
                         sys.intern(limpiar_dep(p["dep"].most_common(1)[0][0])) if p["dep"] else "",
                         sys.intern(p["cargo"].most_common(1)[0][0]) if p["cargo"] else "")
                     for c, p in P.items()}
    # meses sin planilla mensual: se completan con el resumen anual (solo cantidad con pago y total)
    tengo = {s["p"] for s in serie}
    for f in sorted(RES.glob("resumen_*.csv")):
        y = int(re.search(r"(\d{4})", f.name).group(1))
        n = [0] * 12; t = [0] * 12
        for r in csv.DictReader(open(f, encoding="utf-8")):
            if r["concepto"] != "__TOTAL__":
                continue
            for m in range(12):
                v = int(r[f"m{m+1:02d}"] or 0)
                if v > 0:
                    n[m] += 1; t[m] += v
        for m in range(12):
            per = f"{y}-{m+1:02d}"
            if per not in tengo and t[m] > 0:
                serie.append({"p": per, "n": n[m], "t": t[m], "v": None, "f": "resumen"})
    serie.sort(key=lambda s: s["p"])
    anual = []
    for f in sorted(RES.glob("resumen_*.csv")):
        y = int(re.search(r"(\d{4})", f.name).group(1))
        tot = 0; ceds = 0
        for r in csv.DictReader(open(f, encoding="utf-8")):
            if r["concepto"] == "__TOTAL__":
                s = sum(int(r[f"m{m:02d}"] or 0) for m in range(1, 13))
                tot += s; ceds += 1 if s > 0 else 0
        anual.append({"anio": y, "t": tot, "n": ceds})

    # ——— dependencias: mismo nombre escrito de varias formas / cortado a 30, 40 o 45 letras ———
    # se unifican con los nombres de los octubres; los demás meses se acomodan después a esos nombres
    raw = Counter()
    for per in fotos:
        for (_, _, dep, _) in data[per].values():
            if dep:
                raw[dep] += 1
    keys = defaultdict(Counter)
    for name, n in raw.items():
        keys[dep_key(name)][name] += n
    cortado = {k for k, c in keys.items() if all(len(n) in (30, 40, 44, 45) for n in c)}
    alias, ambiguo = {}, {}
    for k in sorted(cortado, key=len):
        cands = [o for o in keys if o != k and o.startswith(k) and len(k) >= 8]
        if len(cands) == 1:
            alias[k] = cands[0]
        elif len(cands) > 1:
            ambiguo[k] = cands
    def resolve(k):
        seen = set()
        while k in alias and k not in seen:
            seen.add(k); k = alias[k]
        return k
    # lo ambiguo se resuelve por persona: dónde figura esa misma persona en otra foto
    donde = defaultdict(Counter)   # cedula -> clave resuelta -> veces
    for per in fotos:
        for c, (_, _, dep, _) in data[per].items():
            if dep:
                k = resolve(dep_key(dep))
                if k not in ambiguo:
                    donde[c][k] += 1
    conocidas = {resolve(k) for k in keys if k not in ambiguo}   # las cortadas con dudas no cuentan
    nuevas = defaultdict(Counter)   # dependencias que no figuran en ningún octubre: clave -> nombres
    peso = Counter()   # cuánta gente tiene cada dependencia en los octubres
    for kk, cc in keys.items():
        peso[resolve(kk)] += sum(cc.values())
    def acomodar(k, dep, c):
        """Una clave de otro mes que no está en los octubres se lleva a la de un octubre cuando es el
        mismo nombre cortado ('CODENI', 'POLICIA MUNICIPAL DE TR'), le falta el comienzo ('NIÑEZ Y
        ADOLESCENCIA') o le sobra un agregado al final. Si hay varias, la de esa persona en otros
        meses; si no, la más grande."""
        if k in conocidas or not k:
            return k
        cands = {o for o in conocidas if o.startswith(k)} if len(k) >= 5 else set()
        if not cands and len(k) >= 10:
            cands = {o for o in conocidas if o.endswith(k)}
        if not cands:
            pref = [o for o in conocidas if len(o) >= 8 and k.startswith(o)]
            if pref:
                return max(pref, key=len)
        if cands:
            for cand, _ in donde[c].most_common():
                if cand in cands:
                    return cand
            return max(cands, key=lambda o: peso[o])
        nuevas[k][dep] += 1
        return k
    def dep_of(c, dep):
        if not dep:
            return ""
        k = resolve(dep_key(dep))
        if k not in keys and k not in alias:
            return acomodar(k, dep, c)
        if k in ambiguo:
            cands = {resolve(o) for o in ambiguo[k]}
            for cand, _ in donde[c].most_common():
                if cand in cands:
                    return cand
            return resolve(max(ambiguo[k], key=lambda o: sum(keys[o].values())))
        return k

    # ——— personas: en orden al azar, con su nombre y sin cédula ———
    cedulas = sorted(set().union(*[set(P) for P in data.values()]))
    random.Random(20261207).shuffle(cedulas)
    idx = {c: i for i, c in enumerate(cedulas)}
    N = len(cedulas)
    ingreso = [0] * N
    nombres = [""] * N
    for c, y in ultimo_ing.items():
        ingreso[idx[c]] = y
    for c, n in ultimo_nom.items():
        nombres[idx[c]] = limpiar_nombre(n)
    # en qué mes figura cada persona por última vez (para ir a buscarla desde el buscador)
    visto = [0] * N
    for k, per in enumerate(periodos):
        for c in data[per]:
            visto[idx[c]] = k

    # la planilla corta algunos nombres a 30 letras: si otro mes trae el mismo nombre entero, va ese
    completados = 0
    for c, i in idx.items():
        n = nombres[i]
        if len(n) != LARGO_NOMBRE:
            continue
        enteros = [o for o in ultimo_visto[c] if len(o) > len(n) and o.startswith(n) and not RARO.search(o)]
        if enteros:
            nombres[i] = max(enteros, key=lambda o: (len(o), ultimo_visto[c][o])); completados += 1
    lista_sexo = {r["nombre"]: r["sexo"] for r in csv.DictReader(open(NOMBRES_SEXO, encoding="utf-8"))}
    ctx_sexo = contexto_sexo(nombres, lista_sexo)
    sexo = [sexo_estimado(n, lista_sexo, ctx_sexo) for n in nombres]
    # las pocas personas que el nombre no alcanza a decidir (sin nombre de pila, uno cortado, uno que
    # en la planilla llevan mujeres y hombres), decididas a mano, nombre por nombre
    for r in csv.DictReader(open(SEXO_A_MANO, encoding="utf-8")):
        cuales = [i for i, n in enumerate(nombres) if n == r["nombre"]]
        assert cuales and r["sexo"] in ("M", "H"), f"sexo_a_mano.csv: {r}"
        for i in cuales:
            sexo[i] = 0 if r["sexo"] == "M" else 1

    # el orden de las listas sale de los octubres (como siempre); lo que aparece solo en otros meses va al final
    dep_count = Counter(); cargo_count = Counter(); resolved = {}
    dep_otros = Counter(); cargo_otros = Counter()
    for per in periodos:
        w = 3 if per == ultimo else 1
        for c, (_, _, dep, cargo) in data[per].items():
            k = dep_of(c, dep); resolved[(per, c)] = k
            if per in fotos:
                dep_count[k] += w
                if cargo:
                    cargo_count[cargo] += w
            else:
                dep_otros[k] += 1
                if cargo:
                    cargo_otros[cargo] += 1
    def best_label(k):
        if not k:
            return "Sin dato"
        names = Counter(nuevas.get(k, {}))
        for kk, c in keys.items():
            if resolve(kk) == k:
                names.update(c)
        full = [n for n in names if len(n) not in (30, 40, 44, 45)] or list(names)
        return dep_label(max(full, key=lambda n: (len(n), names[n])))
    deps = [k for k, _ in dep_count.most_common()]
    deps += [k for k, _ in dep_otros.most_common() if k not in dep_count]
    dep_i = {k: i for i, k in enumerate(deps)}
    cargos = [k for k, _ in cargo_count.most_common()]
    cargos += [k for k, _ in cargo_otros.most_common() if k not in cargo_count]
    cargo_i = {k: i for i, k in enumerate(cargos)}

    def foto(per):
        """(índices, cobró, vínculo, dependencia, cargo) de las personas de ese mes, en orden de índice."""
        filas_ = sorted((idx[c], t, v, dep_i[resolved[(per, c)]], cargo_i[cargo] if cargo else -1)
                        for c, (t, v, _, cargo) in data[per].items())
        return [list(col) for col in zip(*filas_)]

    snap = {}
    for per in fotos:
        ii, pp, vv, dd, cc = foto(per)
        pago = [-1] * N; vin = [-1] * N; dep = [-1] * N; car = [-1] * N
        for k, i in enumerate(ii):
            pago[i] = pp[k]; vin[i] = vv[k]; dep[i] = dd[k]; car[i] = cc[k]
        snap[per] = {"pago": pago, "vinculo": vin, "dep": dep, "cargo": car,
                     "n": len(ii), "total": sum(pp)}

    # ——— los otros meses: un archivo cada uno, solo con las personas que figuran ———
    # "di" son los índices como saltos desde el anterior (así pesan menos); el resto va en el mismo orden.
    # Solo el último mes va dentro de muni.json: con él se abre el sitio, y así muni.json pesa la
    # tercera parte. Los otros octubres van acá, como cualquier mes, y el sitio los baja al usarlos.
    MESES.mkdir(parents=True, exist_ok=True)
    tam_mes = []
    for per in periodos:
        if per == ultimo:
            continue
        ii, pp, vv, dd, cc = foto(per)
        sale = {"periodo": per, "n": len(ii), "total": sum(pp),
                "di": [ii[0]] + [ii[k] - ii[k - 1] for k in range(1, len(ii))],
                "pago": pp, "vinculo": vv, "dep": dd, "cargo": cc}
        f = MESES / f"{per}.json"
        f.write_text(json.dumps(sale, separators=(",", ":")), encoding="utf-8")
        tam_mes.append(f.stat().st_size)

    # ——— desglose: de qué se compone lo que cobró cada persona, concepto por concepto ———
    # Una fila por concepto pagado (sin las de monto 0), de mayor a menor: [concepto, monto].
    # Si la fila es de otro vínculo, otra dependencia u otro cargo que los que muestra la ficha
    # (alguien con dos puestos), se agregan: [concepto, monto, vínculo, dependencia, cargo], con -1
    # en lo que no cambia y sin los -1 del final. Las filas sin cargo no cuentan (las bonificaciones
    # casi nunca lo traen), salvo un sueldo sin cargo de alguien que sí tiene: ese va con el cargo "",
    # que en el sitio se lee "sin cargo en la planilla".
    DESGLOSE.mkdir(parents=True, exist_ok=True)
    tam = {}
    for per in periodos:
        conceptos, cidx, otras, didx, ocargos, oidx = [], {}, [], {}, [], {}
        por = defaultdict(list)
        vin_de = {c: v for c, (_, v, _, _) in data[per].items()}
        cargo_de = {c: k for c, (_, _, _, k) in data[per].items()}
        for r in load(per):
            m = int(r["monto"] or 0)
            if m <= 0:
                continue
            c = r["cedula"]; i = idx[c]
            lab = " ".join(r["concepto"].upper().split())
            if lab not in cidx:
                cidx[lab] = len(conceptos); conceptos.append(lab)
            fila = [cidx[lab], m]
            v = vinculo(r["relacion_laboral"])
            dv = v if v != vin_de[c] else -1
            dd = -1
            dn = limpiar_dep(r["dependencia"])
            if dn:
                k = dep_of(c, dn)   # igual que la dependencia de la persona: así se comparan bien
                if k != resolved[(per, c)]:
                    etiqueta = best_label(k) if k in dep_i else dep_label(dn)
                    if etiqueta not in didx:
                        didx[etiqueta] = len(otras); otras.append(etiqueta)
                    dd = didx[etiqueta]
            dc = -1
            cn = r["cargo"].strip().upper()
            sueldo_sin_cargo = not cn and cargo_de[c] and lab in BASICOS
            if (cn and cn != cargo_de[c]) or sueldo_sin_cargo:
                if cn not in oidx:
                    oidx[cn] = len(ocargos); ocargos.append(cn)
                dc = oidx[cn]
            extra = [dv, dd, dc]
            while extra and extra[-1] < 0:
                extra.pop()
            fila += extra
            por[i].append(fila)
        for v in por.values():
            v.sort(key=lambda f: -f[1])
        sale = {"periodo": per, "conceptos": conceptos, "basicos": sorted(cidx[b] for b in BASICOS if b in cidx),
                "dependencias": otras, "cargos": ocargos, "p": {str(i): por[i] for i in sorted(por)}}
        f = DESGLOSE / f"{per}.json"
        f.write_text(json.dumps(sale, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        tam[per] = (f.stat().st_size, len(conceptos), sum(1 for v in por.values() if any(len(x) > 2 for x in v)))

    refs = {r["id"]: {"valor": float(r["valor"]), "unidad": r["unidad"], "desc": r["descripcion_es"], "fuente": r["fuente"], "url": r["url"]}
            for r in csv.DictReader(open(ROOT / "data" / "referencias.csv", encoding="utf-8"))}
    out = {"meta": {"fuente": "Municipalidad de Asunción, portal HESAKA", "url": "https://www.asuncion.gov.py/hesaka",
                    "ultimo": ultimo, "fotos": fotos, "personas": N, "meses": periodos},
           "vinculos": VINCULOS, "dependencias": [best_label(k) for k in deps], "cargos": cargos,
           "nombres": nombres, "sexo": sexo, "ingreso": ingreso, "visto": visto, "snap": {ultimo: snap[ultimo]},
           "serie": serie, "anual": anual, "referencias": refs}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{OUT.relative_to(ROOT)}: {OUT.stat().st_size/1e6:.2f} MB, {N} personas, fotos {fotos}")
    INICIO.write_text(json.dumps({"referencias": refs, "bytes_muni": OUT.stat().st_size}, ensure_ascii=False,
                                 separators=(",", ":")), encoding="utf-8")
    print("dependencias:", len(deps), "| alias por nombre cortado:", len(alias), "| ambiguas:", {k: v for k, v in ambiguo.items()})
    print("top dependencias:", [(best_label(k), dep_count[k]) for k in deps[:14]])
    print("cargos:", len(cargos), cargos[:12])
    print("dependencias que solo aparecen fuera de octubre:", [(best_label(k), dep_otros[k]) for k in deps if k not in dep_count])
    for per in fotos:
        s = snap[per]; print(f"  {per}: {s['n']} personas, Gs {s['total']:,}")
    raros = sum(1 for n in nombres if RARO.search(n))
    print("nombres:", sum(1 for n in nombres if n), "de", N, "| con algún carácter raro:", raros,
          "| cortados a 30 y completados con otro mes:", completados,
          "| siguen con 30 letras justas:", sum(1 for n in nombres if len(n) == LARGO_NOMBRE))
    cs = Counter(sexo)
    print(f"sexo estimado por el nombre: {cs[0]} mujeres, {cs[1]} hombres, {cs[-1]} sin determinar ({cs[-1]/N:.1%})")
    for per in fotos:
        c = Counter(sexo[i] for i in range(N) if snap[per]["pago"][i] >= 0)
        print(f"  {per}: {c[0]/snap[per]['n']:.1%} mujeres, {c[1]/snap[per]['n']:.1%} hombres, {c[-1]/snap[per]['n']:.1%} sin determinar")
    for per, (b, nc, dos) in tam.items():
        if per in fotos:
            print(f"  desglose {per}: {b/1e3:.0f} KB, {nc} conceptos, {dos} personas con filas de otro vínculo, cargo o dependencia")
    print(f"desglose: {len(tam)} archivos, {sum(b for b, _, _ in tam.values())/1e6:.1f} MB en total")
    print(f"meses: {len(tam_mes)} archivos, {sum(tam_mes)/1e6:.1f} MB en total, el más grande {max(tam_mes)/1e3:.0f} KB")
    print("serie:", len(serie), serie[0], serie[-1])
    print("anual:", anual)

if __name__ == "__main__":
    main()
