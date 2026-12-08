"""El barrio alrededor del Defensores (Sajonia), de OpenStreetMap, para la maqueta.

Baja una vez el pedazo de mapa alrededor del estadio (data/raw/osm_barrio.json) y deja en
public/data/barrio.json solo lo que dibuja el sitio, en el sistema del dibujo: metros desde el medio
de la cancha, x a lo largo de la cancha hacia la cabecera roja (la gradería sur del estadio) y z
hacia preferencias (el oeste). Todo en decímetros enteros, para que el archivo sea chico.

  edificios: [alto, x0, z0, x1, z1, ...]   la planta de cada casa, sin repetir el primer punto
  calles:    [ancho, x0, z0, x1, z1, ...]  el eje de cada calle
  arboles:   [x, z, radio, ...]            un árbol por copa, repartidos en las manchas de árboles

Lo que cae en la manzana del estadio no va: ahí está el dibujo. Datos © colaboradores de
OpenStreetMap, ODbL.

    python3 scripts/build_barrio.py
"""

import json
import math
import random
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "osm_barrio.json"
OUT = ROOT / "public" / "data" / "barrio.json"

CENTRO = (-25.2921, -57.6574)  # cerca del medio de la cancha (lat, lon)
MEDIO_LADO = 0.0045  # grados: unos 500 m para cada lado
RADIO = 420  # metros: más allá no se ve, se pierde en el fondo
CANCHA = 124632032  # el polígono de la cancha en OpenStreetMap: de ahí salen el centro y el giro

# la manzana del estadio, en el sistema del dibujo (ver MANZANA en src/scene/stadium.js), un poco más
# grande para que no quede ninguna casa pegada a la tribuna
MANZANA = [(-93.0, -103.7), (108.7, -99.2), (100.0, 102.3), (-101.2, 98.8)]
ANCHOS = {"primary": 12, "secondary": 11, "tertiary": 10, "residential": 8, "unclassified": 8,
          "living_street": 6, "service": 5, "pedestrian": 5}


def bajar():
    if RAW.exists():
        return
    la, lo = CENTRO
    bbox = f"{lo - MEDIO_LADO * 1.1:.5f},{la - MEDIO_LADO:.5f},{lo + MEDIO_LADO * 1.1:.5f},{la + MEDIO_LADO:.5f}"
    RAW.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["curl", "-sf", "--max-time", "120", "-A", "muniasu-maqueta/1.0", "-o", str(RAW),
                    f"https://api.openstreetmap.org/api/0.6/map.json?bbox={bbox}"], check=True)


def adentro(p, poly):
    x, z = p
    c = False
    for (x1, z1), (x2, z2) in zip(poly, poly[1:] + poly[:1]):
        if (z1 > z) != (z2 > z) and x < x1 + (z - z1) * (x2 - x1) / (z2 - z1):
            c = not c
    return c


PASO = 20  # metros: la grilla para buscar calles y casas cerca de cada árbol


def celda(x, z):
    return (math.floor(x / PASO), math.floor(z / PASO))


def caja(pts):
    xs = [p[0] for p in pts]
    zs = [p[1] for p in pts]
    return (min(xs), min(zs), max(xs), max(zs))


def celdas(seg, margen):
    """Las celdas que toca la caja de un tramo o de una casa, agrandada en margen."""
    x0, z0, x1, z1 = seg
    x0, x1 = sorted((x0, x1))
    z0, z1 = sorted((z0, z1))
    for i in range(math.floor((x0 - margen) / PASO), math.floor((x1 + margen) / PASO) + 1):
        for j in range(math.floor((z0 - margen) / PASO), math.floor((z1 + margen) / PASO) + 1):
            yield (i, j)


def main():
    bajar()
    els = json.loads(RAW.read_text())["elements"]
    nodos = {e["id"]: e for e in els if e["type"] == "node"}
    vias = [e for e in els if e["type"] == "way"]

    la0, lo0 = CENTRO
    kx = 111320 * math.cos(math.radians(la0))
    ky = 110574

    def plano(n):
        return ((n["lon"] - lo0) * kx, (n["lat"] - la0) * ky)

    # el centro y el largo de la cancha, para girar todo como el dibujo
    cancha = next(v for v in vias if v["id"] == CANCHA)
    P = [plano(nodos[i]) for i in cancha["nodes"][:-1]]
    cx = sum(p[0] for p in P) / len(P)
    cy = sum(p[1] for p in P) / len(P)
    a, b, c = P[0], P[1], P[2]
    if math.dist(a, b) < math.dist(b, c):
        a, b = b, c
    giro = math.atan2(b[1] - a[1], b[0] - a[0])
    # el largo de la cancha apunta hacia la gradería sur: que x crezca para ese lado
    if math.cos(giro) < 0:
        giro += math.pi
    co, si = math.cos(-giro), math.sin(-giro)

    def dibujo(n):
        x, y = plano(n)
        x, y = x - cx, y - cy
        return (x * co - y * si, -(x * si + y * co))

    dm = lambda v: round(v * 10)  # noqa: E731
    lejos = lambda pts: all(math.hypot(*p) > RADIO for p in pts)  # noqa: E731

    edificios, calles, arboles, copas = [], [], [], []
    al = random.Random(7)
    for v in vias:
        t = v.get("tags", {})
        pts = [dibujo(nodos[i]) for i in v["nodes"] if i in nodos]
        if len(pts) < 2 or lejos(pts):
            continue
        if "building" in t and t["building"] not in ("stadium", "grandstand", "roof"):
            if pts[0] == pts[-1]:
                pts = pts[:-1]
            if len(pts) < 3 or any(adentro(p, MANZANA) for p in pts):
                continue
            pisos = t.get("building:levels")
            try:
                alto = 0.6 + 3.1 * float(pisos)
            except (TypeError, ValueError):
                # sin dato: casas de uno o dos pisos, como las del barrio
                alto = (3.4 if al.random() < 0.7 else 6.5) + al.uniform(-0.4, 0.4)
            if t["building"] in ("industrial", "warehouse", "commercial", "retail"):
                alto = max(alto, 7)
            edificios.append([dm(alto)] + [dm(c) for p in pts for c in p])
        elif t.get("highway") in ANCHOS:
            calles.append([ANCHOS[t["highway"]]] + [dm(c) for p in pts for c in p])
        elif t.get("landcover") == "trees" or t.get("natural") == "wood":
            if pts[0] == pts[-1]:
                pts = pts[:-1]
            if len(pts) < 3:
                continue
            xs = [p[0] for p in pts]
            zs = [p[1] for p in pts]
            paso = 6.5
            x = min(xs)
            while x < max(xs):
                z = min(zs)
                while z < max(zs):
                    q = (x + al.uniform(-2, 2), z + al.uniform(-2, 2))
                    if adentro(q, pts) and not adentro(q, MANZANA) and math.hypot(*q) < RADIO:
                        copas.append((q[0], q[1], al.uniform(2.2, 3.6), False))
                    z += paso
                x += paso
    # los árboles sueltos (natural=tree)
    for n in nodos.values():
        if n.get("tags", {}).get("natural") == "tree":
            q = dibujo(n)
            if math.hypot(*q) < RADIO and not adentro(q, MANZANA):
                copas.append((q[0], q[1], al.uniform(2.2, 3.4), True))

    # ningún árbol arriba de una calle ni de una casa: los sueltos (que en el mapa suelen estar en la
    # vereda) se corren hasta el borde de la calle; los de las manchas, si caen en una, no van
    tramos = {}
    for cl in calles:
        w = cl[0] / 2
        xz = [v / 10 for v in cl[1:]]
        for j in range(0, len(xz) - 3, 2):
            t = (xz[j], xz[j + 1], xz[j + 2], xz[j + 3], w)
            for k in celdas(t[:4], w + 6):
                tramos.setdefault(k, []).append(t)
    casas = {}
    for e in edificios:
        xz = [v / 10 for v in e[1:]]
        poly = list(zip(xz[::2], xz[1::2]))
        for k in celdas(caja(poly), 0):
            casas.setdefault(k, []).append(poly)

    def choca(x, z, r):
        """El tramo de calle más metido debajo de la copa: (cuánto hay que correrse, hacia dónde)."""
        peor = None
        for ax, az, bx, bz, w in tramos.get(celda(x, z), ()):
            dx, dz = bx - ax, bz - az
            l2 = dx * dx + dz * dz or 1
            t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / l2))
            px, pz = x - (ax + t * dx), z - (az + t * dz)
            d = math.hypot(px, pz)
            falta = w + r * 0.6 - d
            if falta > 0 and (peor is None or falta > peor[0]):
                if d < 1e-6:
                    px, pz, d = -dz, dx, math.sqrt(l2)
                peor = (falta, px / d, pz / d)
        return peor

    fuera = {"calle": 0, "casa": 0}
    for x, z, r, suelto in copas:
        for _ in range(3 if suelto else 0):
            c = choca(x, z, r)
            if not c:
                break
            x, z = x + c[1] * (c[0] + 0.1), z + c[2] * (c[0] + 0.1)
        if choca(x, z, r):
            fuera["calle"] += 1
        elif any(adentro((x, z), poly) for poly in casas.get(celda(x, z), ())):
            fuera["casa"] += 1
        else:
            arboles += [dm(x), dm(z), dm(r)]

    out = {"fuente": "© colaboradores de OpenStreetMap, ODbL", "edificios": edificios, "calles": calles, "arboles": arboles}
    OUT.write_text(json.dumps(out, separators=(",", ":")))
    print(f"{OUT.relative_to(ROOT)}: {OUT.stat().st_size / 1e3:.0f} kB, {len(edificios)} edificios, "
          f"{len(calles)} calles, {len(arboles) // 3} árboles (sin {fuera['calle']} en calles y {fuera['casa']} en casas), giro {math.degrees(giro):.1f}°")


if __name__ == "__main__":
    main()
