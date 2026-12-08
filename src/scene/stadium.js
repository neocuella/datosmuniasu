// El Defensores de papel: la cancha es una planilla (1 celda = 1 m² = 1 persona), la gradería
// son escalones de hojas donde cada celda es una butaca, y todo está apoyado en una resma.
// Las medidas de la cancha y la cantidad de butacas vienen de data/referencias.csv.
// La forma de las tribunas sale de la imagen satelital y del contorno del estadio en OpenStreetMap
// (cuánto se separan de la cancha y cuánto miden de fondo), y los detalles, de fotos. El dibujo está
// girado: la platea, que en el estadio está al este, va al norte (z < 0), con la bandera en el medio,
// un alero; la cabecera azul (la gradería norte del estadio)
// va al oeste y la roja (la gradería sur) al este; al sur, preferencias, de dos bandejas y con las
// cabinas arriba, separada de las cabeceras por un hueco en cada esquina.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ARCO } from '../lib/layout.js';

const PAPEL = '#fbfaf6';
const GRILLA = '#d3d7dc';
const CABECERA = '#e9ecef';
const TINTA = '#3b3a40';

/** Forma de la gradería, en metros. Lo único que no sale de datos: es un estadio dibujado. */
export const FORMA = {
  margenX: 14, // del arco a la primera fila de la cabecera (en el satélite, 14 m)
  margenZ: 20, // del lateral a la primera fila de la platea y de preferencias (en el satélite, de 20 a 23 m)
  recta: 6, // las cabeceras empiezan a curvarse un poco antes de los banderines
  curva: 2.4, // 2 sería media elipse; con más, la cabecera queda más cuadrada
  fondo: 0.8, // de una fila a la siguiente
  hueco: 4, // medio hueco, en las esquinas, entre preferencias y cada cabecera
  borde: 5, // hoja alrededor de la cancha: 3 m en blanco y, afuera, las cabeceras de la planilla
};

/**
 * Cada tribuna, de la cancha hacia afuera: bandejas de filas y pasillos.
 * `vom`: [primera fila, cuántas filas, cada cuántos metros] de los vomitorios de esa bandeja.
 * Las filas de la última bandeja son un tope: se usan las que hacen falta para las butacas de la tribuna.
 */
const TRIBUNAS = {
  // la platea tiene filas más holgadas: en el satélite mide unos 42 m de fondo para sus 10.056 butacas
  norte: { tramos: [{ filas: 70, zocalo: 2, alza: 0.5, vom: [19, 4, 26] }], techo: true, fondo: 1.05 },
  cabecera: { tramos: [{ filas: 70, zocalo: 1.6, alza: 0.44, vom: [16, 4, 24] }] },
  sur: {
    tramos: [{ filas: 12, zocalo: 1.2, alza: 0.4 }, { pasillo: 2.4 }, { filas: 70, salto: 1.6, alza: 0.46, vom: [11, 4, 22] }],
    palco: true,
  },
};

// los colores de las butacas, lavados para que las camisetas se sigan leyendo encima
const COLOR = {
  rojo: '#f3c6bf',
  azul: '#c8d7f2',
  blanco: '#ffffff',
  pasillo: '#ebe8e0',
  vomitorio: '#8c8f96',
  muro: '#efece4',
  alero: '#e4e1d9',
  frente: '#cf5a4c',
  // por fuera: hormigón, la faja de arriba con los colores de la bandera, escaleras y locales
  hormigon: '#d3cfc6',
  losa: '#c6c2b9',
  costilla: '#ece8df',
  faja: '#a7b1c6',
  ventana: '#6f6e75',
  persiana: '#94929a',
  escalon: '#b3cea4',
};
const CARTELES = ['#e8a99f', '#abbfe2', '#b5d4a7', '#eed899', '#f4f1ea'];

/**
 * La espalda de las tribunas, como en las fotos de la calle: costillas de hormigón que suben pegadas
 * a la pared y al final se abren hacia afuera para sostener una faja azul, blanca (con ventanitas) y
 * roja; abajo, entre costilla y costilla, locales con su cartel, y algunas escaleras con escalones verdes.
 */
const FACHADA = {
  cada: 7.5, // de una costilla a la otra
  ancho: 0.6, // grosor de cada costilla
  pie: 1, // cuánto sale de la pared abajo
  vuelo: 2, // y arriba, donde agarra la faja
  fajas: [[0.6, 'faja'], [1.1, 'blanco'], [0.7, 'frente']], // de abajo hacia arriba: alto y color
  piso: 3.6, // entre losa y losa
  escalera: { ancho: 2.4, desde: 1.15, alza: 0.3, pisada: 0.5, descanso: 2 },
};
const ANCHO_VOM = 3;
/** Una butaca a lo largo de la fila: los hombros de una persona (0,52 m) y un poco de aire. */
export const ANCHO_BUTACA = 0.54;

/** A, B, …, Z, AA, AB… como las columnas de una planilla. */
function letraColumna(n) {
  let s = '';
  for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function texturaCancha(L, W, aniso) {
  const m = FORMA.borde;
  const P = 20; // píxeles por metro
  const c = document.createElement('canvas');
  c.width = (L + 2 * m) * P;
  c.height = (W + 2 * m) * P;
  const g = c.getContext('2d');
  const X = (x) => (x + m) * P;
  const Y = (y) => (y + m) * P;

  g.fillStyle = PAPEL;
  g.fillRect(0, 0, c.width, c.height);

  // pasto en franjas, como cuando lo cortan
  const franja = L / 15;
  for (let i = 0; i < 15; i++) {
    g.fillStyle = i % 2 ? '#9bd4a3' : '#aadcb0';
    g.fillRect(X(i * franja), Y(0), franja * P + 1, W * P);
  }

  // grilla de toda la hoja
  g.lineWidth = 1;
  g.strokeStyle = GRILLA;
  g.beginPath();
  for (let x = -m; x <= L + m; x++) {
    g.moveTo(X(x) + 0.5, 0);
    g.lineTo(X(x) + 0.5, c.height);
  }
  for (let y = -m; y <= W + m; y++) {
    g.moveTo(0, Y(y) + 0.5);
    g.lineTo(c.width, Y(y) + 0.5);
  }
  g.stroke();
  // sobre el pasto la grilla va en blanco
  g.strokeStyle = 'rgba(255,255,255,0.5)';
  g.beginPath();
  for (let x = 0; x <= L; x++) {
    g.moveTo(X(x) + 0.5, Y(0));
    g.lineTo(X(x) + 0.5, Y(W));
  }
  for (let y = 0; y <= W; y++) {
    g.moveTo(X(0), Y(y) + 0.5);
    g.lineTo(X(L), Y(y) + 0.5);
  }
  g.stroke();

  // cabeceras de columnas (arriba) y filas (izquierda), separadas de la cancha por unas celdas
  // en blanco: así no quedan debajo de la red de los arcos, que se mete 1,8 m detrás de la línea
  const F = -FORMA.borde; // borde de afuera de las cabeceras
  const D = F + 2; // borde de adentro: las cabeceras tienen 2 m
  g.fillStyle = CABECERA;
  g.fillRect(X(F), Y(F), (L - F) * P, 2 * P);
  g.fillRect(X(F), Y(F), 2 * P, (W - F) * P);
  g.strokeStyle = '#b9bec5';
  g.strokeRect(X(F) + 0.5, Y(F) + 0.5, (L - F) * P, 2 * P);
  g.strokeRect(X(F) + 0.5, Y(F) + 0.5, 2 * P, (W - F) * P);
  g.beginPath();
  for (let x = 0; x <= L; x++) {
    g.moveTo(X(x) + 0.5, Y(F));
    g.lineTo(X(x) + 0.5, Y(D));
  }
  for (let y = 0; y <= W; y++) {
    g.moveTo(X(F), Y(y) + 0.5);
    g.lineTo(X(D), Y(y) + 0.5);
  }
  g.stroke();
  g.fillStyle = '#5c626b';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 11px Geist, system-ui, sans-serif';
  for (let x = 0; x < L; x++) g.fillText(letraColumna(x), X(x + 0.5), Y(F + 1) + 1);
  for (let y = 0; y < W; y++) g.fillText(String(y + 1), X(F + 1), Y(y + 0.5) + 1);

  // líneas de cal
  g.strokeStyle = '#ffffff';
  g.fillStyle = '#ffffff';
  g.lineWidth = 0.24 * P;
  g.lineJoin = 'miter';
  const cx = L / 2;
  const cy = W / 2;
  g.strokeRect(X(0), Y(0), L * P, W * P);
  g.beginPath();
  g.moveTo(X(cx), Y(0));
  g.lineTo(X(cx), Y(W));
  g.stroke();
  g.beginPath();
  g.arc(X(cx), Y(cy), 9.15 * P, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.arc(X(cx), Y(cy), 0.3 * P, 0, Math.PI * 2);
  g.fill();
  for (const lado of [0, 1]) {
    const x0 = lado ? L : 0;
    const d = lado ? -1 : 1;
    g.strokeRect(X(Math.min(x0, x0 + d * 16.5)), Y(cy - 20.16), 16.5 * P, 40.32 * P);
    g.strokeRect(X(Math.min(x0, x0 + d * 5.5)), Y(cy - 9.16), 5.5 * P, 18.32 * P);
    g.beginPath();
    g.arc(X(x0 + d * 11), Y(cy), 0.3 * P, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    const a = Math.acos(5.5 / 9.15);
    g.arc(X(x0 + d * 11), Y(cy), 9.15 * P, lado ? Math.PI - a : -a, lado ? Math.PI + a : a);
    g.stroke();
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

/** Una celda con su borde, para repetir: butacas, mesa y los focos. */
function texturaCelda(w, h, aniso, fondo = '#ffffff', linea = GRILLA, grosor = 2) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = fondo;
  g.fillRect(0, 0, w, h);
  g.fillStyle = linea;
  g.fillRect(0, 0, w, grosor);
  g.fillRect(0, 0, grosor, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}

/** Canto de una resma: hojas apiladas. */
/**
 * Lo que se ve por una entrada abierta de noche: luz blanca de adentro, más fuerte abajo y en el
 * medio, y más oscura arriba, debajo del dintel.
 */
function texturaBoca() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 70, 4, 32, 70, 72);
  r.addColorStop(0, '#ffffff');
  r.addColorStop(0.55, '#e9edf5');
  r.addColorStop(1, '#7d828d');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const d = g.createLinearGradient(0, 0, 0, 14);
  d.addColorStop(0, 'rgba(40,42,48,0.85)');
  d.addColorStop(1, 'rgba(40,42,48,0)');
  g.fillStyle = d;
  g.fillRect(0, 0, 64, 14);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function texturaResma() {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#f1eee6';
  g.fillRect(0, 0, 8, 64);
  for (let y = 0; y < 64; y += 4) {
    g.fillStyle = y % 16 === 0 ? '#cfc9bb' : '#e2ddd0';
    g.fillRect(0, y, 8, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/**
 * La primera fila, como una línea cerrada: laterales rectos y cabeceras en superelipse.
 * u recorre esa línea en metros, desde el medio de la platea y como las agujas del reloj.
 * Las demás filas van hacia afuera por la normal, a `o` metros: como la línea es convexa,
 * la fila a `o` mide u + o·giro(u) hasta ese punto, y eso deja ir y volver entre filas.
 */
function trazarContorno(L, W) {
  const cx = L / 2 - FORMA.recta;
  const e = L / 2 + FORMA.margenX - cx;
  const b = W / 2 + FORMA.margenZ;
  const pot = (v) => Math.sign(v) * Math.abs(v) ** (2 / FORMA.curva);
  const P = [];
  const recta = (x0, x1, z, k) => {
    for (let i = 0; i < k; i++) P.push([x0 + ((x1 - x0) * i) / k, z]);
  };
  const cabecera = (t0, s, k) => {
    for (let i = 0; i < k; i++) {
      const t = t0 + (Math.PI * i) / k;
      P.push([s * cx + e * pot(Math.cos(t)), b * pot(Math.sin(t))]);
    }
  };
  recta(0, cx, -b, 30);
  cabecera(-Math.PI / 2, 1, 200);
  recta(cx, -cx, b, 60);
  cabecera(Math.PI / 2, -1, 200);
  recta(-cx, 0, -b, 30);

  const n = P.length;
  const S = new Float64Array(n + 1); // metros hasta cada punto
  const PSI = new Float64Array(n + 1); // hacia dónde mira la normal, sin saltos de 2π
  for (let i = 0; i < n; i++) {
    const [x0, z0] = P[i];
    const [x1, z1] = P[(i + 1) % n];
    S[i + 1] = S[i] + Math.hypot(x1 - x0, z1 - z0);
    const [xa, za] = P[(i + n - 1) % n];
    let psi = Math.atan2(-(x1 - xa), z1 - za); // normal = (tz, −tx): hacia afuera
    if (i > 0) while (psi < PSI[i - 1] - Math.PI) psi += 2 * Math.PI;
    PSI[i] = psi;
  }
  PSI[n] = PSI[0] + 2 * Math.PI;
  const L0 = S[n];

  // último índice j con A[j] ≤ v
  const buscar = (A, v, f = (j) => A[j]) => {
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (f(mid) <= v) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const tramo = (u) => {
    const j = buscar(S, Math.min(Math.max(u, 0), L0));
    return [j, (u - S[j]) / (S[j + 1] - S[j])];
  };

  const p = { x: 0, z: 0, nx: 0, nz: 0 };
  function at(u, o) {
    const [j, f] = tramo(u);
    const A = P[j];
    const B = P[(j + 1) % n];
    const psi = PSI[j] + f * (PSI[j + 1] - PSI[j]);
    p.nx = Math.cos(psi);
    p.nz = Math.sin(psi);
    p.x = A[0] + f * (B[0] - A[0]) + o * p.nx;
    p.z = A[1] + f * (B[1] - A[1]) + o * p.nz;
    return p;
  }
  const giro = (u) => {
    const [j, f] = tramo(u);
    return PSI[j] + f * (PSI[j + 1] - PSI[j]) - PSI[0];
  };
  /** Metros recorridos sobre la fila a `o`, desde u = 0 hasta u. */
  const metros = (u, o) => u + o * giro(u);
  /** Al revés: el u de la primera fila que queda a m metros sobre la fila a `o`. */
  function uDeMetros(m, o) {
    const mj = (j) => S[j] + o * (PSI[j] - PSI[0]);
    const j = buscar(S, m, mj);
    return S[j] + ((m - mj(j)) / (mj(j + 1) - mj(j))) * (S[j + 1] - S[j]);
  }
  /** El u donde la normal mira hacia `psi` (radianes, de −π/2 a 3π/2). */
  function uDePsi(psi) {
    const j = buscar(PSI, psi);
    const d = PSI[j + 1] - PSI[j];
    return S[j] + (d > 0 ? (psi - PSI[j]) / d : 0) * (S[j + 1] - S[j]);
  }
  /** Puntos de u entre u0 y u1: cada metro y medio en las rectas, más seguido en las curvas. */
  function muestras(u0, u1, extra = []) {
    const us = [u0];
    for (let u = u0; ; ) {
      const [j] = tramo(u);
      const k = (PSI[j + 1] - PSI[j]) / (S[j + 1] - S[j]);
      u += Math.min(1.5, 0.04 / Math.max(k, 1e-6));
      if (u >= u1 - 0.05) break;
      us.push(u);
    }
    us.push(u1, ...extra.filter((v) => v > u0 && v < u1));
    us.sort((x, y) => x - y);
    return us.filter((v, i) => i === 0 || v - us[i - 1] > 1e-4);
  }
  return { b, L0, at, metros, uDeMetros, uDePsi, muestras };
}

/** Las filas de una tribuna, de adelante hacia atrás: dónde empieza y termina cada escalón y a qué altura. */
function escalones(trib) {
  const out = [];
  const fondo = trib.fondo ?? FORMA.fondo;
  let o = 0;
  let y = 0;
  trib.tramos.forEach((t, nivel) => {
    if (t.pasillo) {
      out.push({ o0: o, o1: o + t.pasillo, y, asiento: false, nivel });
      o += t.pasillo;
      return;
    }
    for (let i = 0; i < t.filas; i++) {
      y = i === 0 ? (t.zocalo ?? y + t.salto) : y + t.alza;
      const vom = t.vom && i >= t.vom[0] && i < t.vom[0] + t.vom[1];
      out.push({ o0: o, o1: o + fondo, y, asiento: true, nivel, i, filas: t.filas, vom });
      o += fondo;
    }
  });
  return out;
}

/**
 * Las cuatro tribunas alrededor de la primera fila, cada una con exactamente sus butacas (`cupos`,
 * por id de sector) de ANCHO_BUTACA: la forma sale de las butacas, no al revés.
 * Primero va la bandeja alta de preferencias, la tribuna del sur, frente a la platea: es la más grande
 * que se puede mirar de frente desde la cancha, y entra todo un año de planilla. Ahí, y después en el
 * resto, la gente va llenando la gradería por u, como las agujas del reloj, desde la punta este de
 * preferencias: si sobran, siguen por la bandeja baja y después por la cabecera de al lado.
 */
function trazarTazon(L, W, cupos) {
  const c = trazarContorno(L, W);
  const g = Math.PI / 180;
  const h = FORMA.hueco;
  const uNE = c.uDePsi(-45 * g);
  const uSE = c.uDePsi(45 * g);
  const uSW = c.uDePsi(135 * g);
  const uNW = c.uDePsi(225 * g);
  // la platea queda partida en dos porque u = 0 cae justo en su medio. El VIP del estadio, entre la
  // cancha y la platea, no va: nadie de la planilla se sienta ahí y tapaba las letras de las columnas
  const sectores = [
    { id: 'norte', u0: 0, u1: uNE },
    { id: 'este', u0: uNE, u1: uSE - h },
    { id: 'sur', u0: uSE + h, u1: uSW - h },
    { id: 'oeste', u0: uSW + h, u1: uNW },
    { id: 'norte', u0: uNW, u1: c.L0 },
  ];
  const grupos = new Map(); // las tribunas que comparten forma: las dos cabeceras, las dos mitades de la platea
  for (const s of sectores) {
    s.trib = TRIBUNAS[s.id === 'este' || s.id === 'oeste' ? 'cabecera' : s.id];
    if (!grupos.has(s.trib)) grupos.set(s.trib, { esc: escalones(s.trib), sectores: [] });
    grupos.get(s.trib).sectores.push(s);
    // vomitorios repartidos parejo a lo largo de la tribuna
    const cada = s.trib.tramos.find((t) => t.vom)?.vom[2];
    const k = cada ? Math.max(1, Math.round((s.u1 - s.u0) / cada)) : 0;
    s.voms = Array.from({ length: k }, (_, i) => s.u0 + ((i + 0.5) * (s.u1 - s.u0)) / k);
  }
  // cuántos metros de fila quedan para sentarse en ese escalón de esa tribuna
  const libreDe = (s, e) => {
    const o = (e.o0 + e.o1) / 2;
    return c.metros(s.u1, o) - c.metros(s.u0, o) - (e.vom ? s.voms.length * ANCHO_VOM : 0);
  };
  // la última bandeja tiene las filas justas para que cada butaca mida ANCHO_BUTACA
  for (const { esc, sectores: ss } of grupos.values()) {
    const quiere = [...new Set(ss.map((s) => s.id))].reduce((t, id) => t + cupos[id], 0) * ANCHO_BUTACA;
    let libre = 0;
    let fin = 0;
    while (fin < esc.length && libre < quiere) {
      if (esc[fin].asiento) for (const s of ss) libre += libreDe(s, esc[fin]);
      fin++;
    }
    if (libre < quiere) throw new Error(`a la tribuna ${ss[0].id} le faltan filas: ${libre.toFixed(0)} m de ${quiere.toFixed(0)}`);
    const corto = esc.slice(0, fin);
    for (const s of ss) {
      s.esc = corto;
      s.fondo = corto[fin - 1].o1;
      s.alto = corto[fin - 1].y;
    }
  }

  // una tira por fila de cada tribuna, con los huecos de los vomitorios
  const tiras = [];
  for (const s of sectores) {
    for (const e of s.esc) {
      if (!e.asiento) continue;
      const o = (e.o0 + e.o1) / 2;
      const mA = c.metros(s.u0, o);
      const largo = c.metros(s.u1, o) - mA;
      const huecos = e.vom
        ? s.voms.map((uc) => {
            const m = c.metros(uc, o) - mA;
            return [m - ANCHO_VOM / 2, m + ANCHO_VOM / 2];
          })
        : [];
      tiras.push({ s, e, o, mA, largo, huecos, libre: largo - huecos.length * ANCHO_VOM, n: 0 });
    }
  }
  // cada tribuna con exactamente sus butacas, repartidas parejo entre sus filas
  for (const id of Object.keys(cupos)) {
    const suyas = tiras.filter((t) => t.s.id === id);
    const paso = suyas.reduce((t, f) => t + f.libre, 0) / cupos[id];
    let suma = 0;
    for (const t of suyas) suma += t.n = Math.round(t.libre / paso);
    const porLargo = [...suyas].sort((p1, p2) => p2.libre - p1.libre);
    for (let k = 0; suma !== cupos[id]; k = (k + 1) % porLargo.length) {
      const d = suma < cupos[id] ? 1 : -1;
      porLargo[k].n += d;
      suma += d;
    }
  }

  const n = Object.values(cupos).reduce((t, v) => t + v, 0);
  const sx = new Float32Array(n);
  const sy = new Float32Array(n);
  const sz = new Float32Array(n);
  const sr = new Float32Array(n);
  const su = new Float32Array(n);
  const alta = new Uint8Array(n); // 1 si la butaca es de la bandeja alta de preferencias
  let j = 0;
  for (const t of tiras) {
    for (let i = 0; i < t.n; i++, j++) {
      let m = ((i + 0.5) / t.n) * t.libre;
      for (const [a, b] of t.huecos) if (m >= a) m += b - a;
      const u = c.uDeMetros(t.mA + m, t.o);
      const q = c.at(u, t.o);
      sx[j] = q.x;
      sy[j] = t.e.y;
      sz[j] = q.z;
      sr[j] = Math.atan2(-q.nx, -q.nz);
      su[j] = u;
      alta[j] = t.s === sectores[2] && t.e.nivel === t.s.trib.tramos.length - 1 ? 1 : 0;
    }
  }
  const pref = sectores[2];
  // u contado desde donde empieza preferencias, con la bandeja alta una vuelta antes que todo lo demás
  const clave = (j) => (alta[j] ? 0 : c.L0) + ((su[j] - pref.u0 + c.L0) % c.L0);
  const orden = Uint32Array.from({ length: n }, (_, i) => i).sort((p1, p2) => clave(p1) - clave(p2));

  // la caja de preferencias, para la cámara, y cuántas butacas tiene su bandeja alta
  const caja = { n: 0, x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, alto: pref.alto };
  for (let j = 0; j < n; j++) caja.n += alta[j];
  for (const u of c.muestras(pref.u0, pref.u1)) {
    for (const o of [0, pref.fondo]) {
      const q = c.at(u, o);
      caja.x0 = Math.min(caja.x0, q.x);
      caja.x1 = Math.max(caja.x1, q.x);
      caja.z0 = Math.min(caja.z0, q.z);
      caja.z1 = Math.max(caja.z1, q.z);
    }
  }

  // las torres de luz, metidas entre las tribunas: en los huecos entre preferencias y cada cabecera, y
  // del lado de la platea, en el rincón que queda detrás de la cabecera, contra el costado de la platea
  const cab = sectores[1];
  const oHueco = cab.fondo - 4; // adentro del hueco, antes de la espalda de la cabecera
  const oRincon = cab.fondo + 3; // detrás de la cabecera, que es más baja que la platea
  const corrido = (u, o, m) => c.uDeMetros(c.metros(u, o) + m, o); // m metros a lo largo de la fila a o
  const torres = [
    [corrido(uNE, oRincon, 3), oRincon],
    [uSE, oHueco],
    [uSW, oHueco],
    [corrido(uNW, oRincon, -3), oRincon],
  ].map(([u, o]) => {
    const q = c.at(u, o);
    return [q.x, q.z];
  });

  // hasta dónde llega todo, para la resma y la cámara: la espalda de cada tribuna (con las cabinas)
  // y el pie de las torres
  const huella = [];
  for (const s of sectores) {
    for (const u of c.muestras(s.u0, s.u1)) {
      const q = c.at(u, s.fondo + FACHADA.escalera.desde + FACHADA.escalera.ancho + 0.3);
      huella.push([q.x, q.z]);
    }
    // las cabinas de prensa cuelgan detrás de la baranda (ver mallaTazon)
    if (s.trib.palco) huella.push([-14, c.b + s.fondo + 5.05], [14, c.b + s.fondo + 5.05]);
  }
  for (const [x, z] of torres) huella.push([x - 1.5, z - 1.5], [x + 1.5, z - 1.5], [x + 1.5, z + 1.5], [x - 1.5, z + 1.5]);
  const semiX = Math.max(...huella.map(([x]) => Math.abs(x)));
  const semiZ = Math.max(...huella.map(([, z]) => Math.abs(z)));

  return {
    c,
    b: c.b,
    sectores,
    tiras,
    torres,
    butacas: { n, x: sx, y: sy, z: sz, rot: sr, orden },
    pref: caja,
    alto: Math.max(...sectores.map((s) => s.alto)),
    huella,
    semiX,
    semiZ,
  };
}

/** Un número entre 0 y 1 que depende solo de i: los mismos locales en cada visita. */
function azar(i, k) {
  const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

/** El color de una butaca, como en las fotos: cada tribuna con lo suyo. */
const PANO = 6; // ancho de los paños rojos y blancos de la bandeja baja del sur, a lo largo de la fila

function pintar(id, e, x, u, uMedio) {
  if (id === 'este') return COLOR.rojo;
  if (id === 'oeste') return COLOR.azul;
  if (id === 'norte') {
    // de oeste a este: roja, blanca y azul
    if (Math.abs(x) < 14) return COLOR.blanco;
    return x < 0 ? COLOR.rojo : COLOR.azul;
  }
  // sur: la bandeja de abajo en paños rojos y blancos, la de arriba blanca
  if (e.nivel === 0) return Math.floor((u - uMedio) / PANO + 0.5) % 2 ? COLOR.rojo : COLOR.blanco;
  return COLOR.blanco;
}

/** El cartel del alero de la platea. */
function texturaCartel(aniso) {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 32;
  const g = c.getContext('2d');
  g.fillStyle = COLOR.frente;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 22px Geist, system-ui, sans-serif';
  g.letterSpacing = '38px';
  g.fillText('ESTADIO DEFENSORES DEL CHACO', c.width / 2, c.height / 2 + 1);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

function mallaTazon(tz, aniso) {
  const { c } = tz;
  const pos = [];
  const uv = [];
  const col = [];
  const posM = [];
  const colM = [];
  const color = new THREE.Color();
  const pt = (u, o) => {
    const q = c.at(u, o);
    return [q.x, q.z];
  };
  const quad = (out, A, B, C, D) => out.push(...A, ...B, ...C, ...B, ...D, ...C);
  const tinta = (out, hex, k = 1, n = 6) => {
    color.set(hex).multiplyScalar(k);
    for (let i = 0; i < n; i++) out.push(color.r, color.g, color.b);
  };
  const LISO = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]; // el medio de una celda: sin rayas
  /** Una pared vertical entre dos puntos de una fila, de y0 a y1. */
  const pared = (u0, u1, o, y0, y1, hex, k = 1) => {
    const [x0, z0] = pt(u0, o);
    const [x1, z1] = pt(u1, o);
    quad(posM, [x0, y0, z0], [x1, y0, z1], [x0, y1, z0], [x1, y1, z1]);
    tinta(colM, hex, k);
  };
  const extras = [];

  /** Una pared que sigue la curva de la fila a `o`, entre u0 y u1. */
  const faja = (u0, u1, o, y0, y1, hex, k = 1) => {
    const us = c.muestras(u0, u1);
    for (let j = 0; j < us.length - 1; j++) pared(us[j], us[j + 1], o, y0, y1, hex, k);
  };
  const cara = (A, B, C, D, hex, k = 1) => {
    quad(posM, A, B, C, D);
    tinta(colM, hex, k);
  };
  let nLocal = 0;
  // las entradas de abajo: de día, la persiana; de noche, abiertas y con luz de adentro (ver noche.js)
  const posE = [];
  const uvE = [];
  const entradas = [];
  const boca = (u0, u1, o, y0, y1) => {
    const us = c.muestras(u0, u1);
    for (let j = 0; j < us.length - 1; j++) {
      const [x0, z0] = pt(us[j], o);
      const [x1, z1] = pt(us[j + 1], o);
      quad(posE, [x0, y0, z0], [x1, y0, z1], [x0, y1, z0], [x1, y1, z1]);
      const f0 = (us[j] - u0) / (u1 - u0);
      const f1 = (us[j + 1] - u0) / (u1 - u0);
      uvE.push(f0, 0, f1, 0, f0, 1, f1, 0, f1, 1, f0, 1);
    }
  };
  const costillas = [];
  const perfiles = new Map();
  /** El perfil de una costilla de `alto` metros: recta contra la pared y, arriba, abierta hacia afuera. */
  const perfil = (alto) => {
    if (!perfiles.has(alto)) {
      const { pie, vuelo, ancho } = FACHADA;
      // la curva de arriba: una Bézier cuadrática de (pie, 0,4·alto) a (vuelo, alto), en 6 tramos
      const curva = [];
      for (let k = 1; k <= 6; k++) {
        const t = k / 6;
        const u = 1 - t;
        curva.push([u * u * pie + 2 * u * t * pie + t * t * vuelo, u * u * (alto * 0.4) + 2 * u * t * (alto * 0.9) + t * t * alto]);
      }
      const g = extruir([[-0.2, 0], [pie, 0], [pie, alto * 0.4], ...curva, [-0.2, alto]], ancho);
      g.translate(0, 0, -ancho / 2);
      g.deleteAttribute('uv');
      perfiles.set(alto, g);
    }
    return perfiles.get(alto);
  };

  function fachada(s, yTope) {
    const o = s.fondo;
    const oR = o + FACHADA.vuelo;
    const yR = yTope - FACHADA.fajas.reduce((a, [h]) => a + h, 0);
    const U = (m, oo = o) => c.uDeMetros(m, oo);
    const P = (m, oo, y) => {
      const [x, z] = pt(U(m), oo);
      return [x, y, z];
    };
    const mA = c.metros(s.u0, o);
    const mZ = c.metros(s.u1, o);

    // la pared, con la raya de cada losa
    faja(s.u0, s.u1, o, 0, yTope, COLOR.hormigon);
    for (let y = FACHADA.piso; y < yR - 1; y += FACHADA.piso) faja(s.u0, s.u1, o + 0.03, y - 0.35, y, COLOR.losa);

    // la faja de arriba, con su piso y su tapa, y las ventanitas en lo blanco
    let y = yR;
    for (const [h, color] of FACHADA.fajas) {
      faja(s.u0, s.u1, oR, y, y + h, COLOR[color]);
      y += h;
    }
    const us = c.muestras(s.u0, s.u1);
    for (const [yy, k] of [[yR, 0.8], [yTope, 1]]) {
      for (let j = 0; j < us.length - 1; j++) {
        const [ax, az] = pt(us[j], o);
        const [bx, bz] = pt(us[j + 1], o);
        const [cx, cz] = pt(us[j], oR);
        const [dx, dz] = pt(us[j + 1], oR);
        cara([ax, yy, az], [bx, yy, bz], [cx, yy, cz], [dx, yy, dz], COLOR.hormigon, k);
      }
    }
    for (const u of [s.u0, s.u1]) {
      if (u <= 0 || u >= c.L0) continue;
      const [ax, az] = pt(u, o);
      const [bx, bz] = pt(u, oR);
      cara([ax, yR, az], [bx, yR, bz], [ax, yTope, az], [bx, yTope, bz], COLOR.hormigon, 0.92);
    }
    const yv = yR + FACHADA.fajas[0][0] + 0.25;
    const mRa = c.metros(s.u0, oR);
    const mRz = c.metros(s.u1, oR);
    for (let m = mRa + 1.2; m + 1.2 < mRz; m += 2.5) faja(U(m, oR), U(m + 1, oR), oR + 0.03, yv, yv + 0.6, COLOR.ventana);

    // las costillas, parejas a lo largo de la espalda, salvo donde hay una torre de luz
    const n = Math.max(1, Math.round((mZ - mA - 4) / FACHADA.cada));
    const paso = (mZ - mA - 4) / n;
    const r = Array.from({ length: n + 1 }, (_, i) => mA + 2 + i * paso);
    const M = new THREE.Matrix4();
    for (const m of r) {
      const q = c.at(U(m), o);
      if (tz.torres.some(([x, z]) => Math.hypot(x - q.x, z - q.z) < 3.5)) continue;
      M.makeBasis(new THREE.Vector3(q.nx, 0, q.nz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-q.nz, 0, q.nx));
      M.setPosition(q.x, 0, q.z);
      costillas.push(perfil(Math.round(yR * 10) / 10).clone().applyMatrix4(M));
    }

    // escaleras: una en cada mitad de la platea y dos en las demás, cada una con su descanso en el
    // medio de un hueco entre costillas
    const E = FACHADA.escalera;
    const oi = o + E.desde;
    const oe = oi + E.ancho;
    const escalones = Math.round(Math.min(7.2, yR * 0.4) / E.alza);
    const largo = escalones * E.pisada;
    const tomadas = [];
    const donde = s.id === 'norte' ? [0.5] : [0.3, 0.7];
    donde.forEach((f, i) => {
      const b = Math.min(n - 1, Math.max(0, Math.round(f * (n - 1))));
      const mc = (r[b] + r[b + 1]) / 2;
      let sen = i === 0 ? -1 : 1;
      const fuera = (sg) => mc + sg * (E.descanso / 2 + largo);
      if (fuera(sen) < mA + 1 || fuera(sen) > mZ - 1) sen = -sen;
      if (fuera(sen) < mA + 1 || fuera(sen) > mZ - 1) return;
      const mT = mc + (sen * E.descanso) / 2;
      const mB = mT + sen * largo;
      tomadas.push([Math.min(mB, mc - sen * E.descanso), Math.max(mB, mc - sen * E.descanso)]);
      for (let k = 0; k < escalones; k++) {
        const ma = mB - sen * k * E.pisada;
        const mb = ma - sen * E.pisada;
        const ya = k * E.alza;
        const yb = ya + E.alza;
        cara(P(ma, oi, yb), P(mb, oi, yb), P(ma, oe, yb), P(mb, oe, yb), COLOR.escalon);
        cara(P(ma, oi, ya), P(ma, oe, ya), P(ma, oi, yb), P(ma, oe, yb), COLOR.costilla, 0.9);
        // la losa de abajo, para que el tramo se vea macizo
        cara(P(ma, oi, Math.max(0, ya - 0.6)), P(mb, oi, Math.max(0, yb - 0.6)), P(ma, oe, Math.max(0, ya - 0.6)), P(mb, oe, Math.max(0, yb - 0.6)), COLOR.costilla, 0.7);
        for (const oo of [oi, oe]) {
          cara(P(ma, oo, Math.max(0, ya - 0.6)), P(mb, oo, Math.max(0, yb - 0.6)), P(ma, oo, ya + 0.6), P(mb, oo, yb + 0.6), COLOR.costilla, oo === oe ? 1 : 0.9);
        }
      }
      const yd = escalones * E.alza;
      const md = mT + sen * -E.descanso;
      cara(P(mT, o, yd), P(md, o, yd), P(mT, oe, yd), P(md, oe, yd), COLOR.escalon);
      cara(P(mT, oe, yd - 0.6), P(md, oe, yd - 0.6), P(mT, oe, yd + 0.6), P(md, oe, yd + 0.6), COLOR.costilla);
      cara(P(md, o, yd - 0.6), P(md, oe, yd - 0.6), P(md, o, yd + 0.6), P(md, oe, yd + 0.6), COLOR.costilla, 0.9);
    });

    // los locales de abajo: persiana y cartel, en los huecos que no tienen escalera
    for (let b = 0; b < n; b++) {
      const a = r[b] + FACHADA.ancho / 2 + 0.4;
      const z = r[b + 1] - FACHADA.ancho / 2 - 0.4;
      nLocal++;
      if (tomadas.some(([t0, t1]) => a < t1 && z > t0) || azar(nLocal, 1) > 0.7) continue;
      boca(U(a), U(z), o + 0.03, 0, 2.6);
      const q = c.at(U((a + z) / 2), o);
      entradas.push({ x: q.x, z: q.z, nx: q.nx, nz: q.nz, ancho: z - a });
      faja(U(a), U(z), o + 0.04, 2.6, 3.4, CARTELES[Math.floor(azar(nLocal, 2) * CARTELES.length)]);
    }
  }

  for (const s of tz.sectores) {
    const tiraDe = new Map(tz.tiras.filter((t) => t.s === s).map((t) => [t.e, t]));
    let yAntes = 0;
    for (const e of s.esc) {
      const t = tiraDe.get(e);
      const bordes = t ? t.huecos.flat().map((m) => c.uDeMetros(t.mA + m, t.o)) : [];
      const uMedio = (s.u0 + s.u1) / 2;
      if (s.id === 'sur' && e.nivel === 0) {
        for (let k = -40; k <= 40; k++) bordes.push(uMedio + (k + 0.5) * PANO);
      }
      const us = c.muestras(s.u0, s.u1, bordes);
      // en qué butaca de la tira cae u: los huecos no cuentan
      const enHueco = (m) => t.huecos.some(([a, b]) => m > a && m < b);
      const butaca = (u) => {
        const m = c.metros(u, t.o) - t.mA;
        let antes = m;
        for (const [a, b] of t.huecos) antes -= Math.max(0, Math.min(m, b) - a);
        return (antes / t.libre) * t.n;
      };
      for (let j = 0; j < us.length - 1; j++) {
        const u0 = us[j];
        const u1 = us[j + 1];
        const um = (u0 + u1) / 2;
        const [ax0, az0] = pt(u0, e.o0);
        const [ax1, az1] = pt(u0, e.o1);
        const [bx0, bz0] = pt(u1, e.o0);
        const [bx1, bz1] = pt(u1, e.o1);
        // el escalón donde va la gente
        quad(pos, [ax0, e.y, az0], [bx0, e.y, bz0], [ax1, e.y, az1], [bx1, e.y, bz1]);
        const vom = t && enHueco(c.metros(um, t.o) - t.mA);
        const hex = !t ? COLOR.pasillo : vom ? COLOR.vomitorio : pintar(s.id, e, c.at(um, t.o).x, um, uMedio);
        if (t && !vom) {
          const U0 = butaca(u0);
          const U1 = butaca(u1);
          uv.push(U0, 0, U1, 0, U0, 1, U1, 0, U1, 1, U0, 1);
        } else uv.push(...LISO);
        tinta(col, hex);
        // la contrahuella, mirando a la cancha
        quad(posM, [ax0, yAntes, az0], [bx0, yAntes, bz0], [ax0, e.y, az0], [bx0, e.y, bz0]);
        tinta(colM, yAntes === 0 ? COLOR.blanco : hex, yAntes === 0 ? 1 : 0.9);
      }
      yAntes = e.y;
    }

    // la espalda, que da a la calle, con baranda; en la platea sube hasta el alero
    const us = c.muestras(s.u0, s.u1);
    const yAlero = s.alto + 4.2;
    const yTope = s.trib.techo ? yAlero : s.alto + 1.1;
    fachada(s, yTope);

    // los costados, donde la tribuna termina o se junta con otra más baja
    for (const u of [s.u0, s.u1]) {
      if (u <= 0 || u >= c.L0) continue; // el medio de la platea no es un borde
      for (const e of s.esc) {
        const [x0, z0] = pt(u, e.o0);
        const [x1, z1] = pt(u, e.o1);
        quad(posM, [x0, 0, z0], [x1, 0, z1], [x0, e.y, z0], [x1, e.y, z1]);
        tinta(colM, COLOR.muro, 0.94);
      }
      const [x0, z0] = pt(u, s.fondo - 0.01);
      const [x1, z1] = pt(u, s.fondo + 0.01);
      quad(posM, [x0, s.alto, z0], [x1, s.alto, z1], [x0, yTope, z0], [x1, yTope, z1]);
      tinta(colM, COLOR.muro, 0.94);
    }

    // el alero de la platea: una losa angosta sobre las últimas filas, con su frente rojo
    if (s.trib.techo) {
      const oa = s.fondo - 3.4;
      const ob = s.fondo + 0.4;
      for (let j = 0; j < us.length - 1; j++) {
        const [ax0, az0] = pt(us[j], oa);
        const [ax1, az1] = pt(us[j], ob);
        const [bx0, bz0] = pt(us[j + 1], oa);
        const [bx1, bz1] = pt(us[j + 1], ob);
        quad(posM, [ax0, yAlero, az0], [bx0, yAlero, bz0], [ax1, yAlero, az1], [bx1, yAlero, bz1]);
        tinta(colM, COLOR.alero);
        pared(us[j], us[j + 1], oa, yAlero - 1.1, yAlero, COLOR.frente);
      }
      if (s.u0 === 0) {
        // el cartel, en la parte recta del frente
        const cartel = new THREE.Mesh(
          new THREE.PlaneGeometry(64, 1),
          new THREE.MeshLambertMaterial({ map: texturaCartel(aniso) }),
        );
        cartel.position.set(0, yAlero - 0.55, -(tz.b + oa) + 0.04);
        extras.push(cartel);
      }
    }

    // las cabinas de prensa, una caja oscura colgada de la baranda del sur
    if (s.trib.palco) {
      const lado = new THREE.MeshLambertMaterial({ color: '#5a5961' });
      const caja = new THREE.Mesh(new THREE.BoxGeometry(28, 4, 5), [
        lado,
        lado,
        new THREE.MeshLambertMaterial({ color: '#d8d5ce' }),
        lado,
        lado,
        new THREE.MeshLambertMaterial({ color: TINTA }),
      ]);
      caja.position.set(0, s.alto + 0.4, tz.b + s.fondo + 2.55);
      caja.castShadow = true;
      caja.receiveShadow = true;
      extras.push(caja);
    }
  }

  const gT = new THREE.BufferGeometry();
  gT.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  gT.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  gT.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  gT.computeVertexNormals();
  const gradas = new THREE.Mesh(
    gT,
    new THREE.MeshLambertMaterial({ map: texturaCelda(32, 64, aniso, '#ffffff', '#c9ced4', 2), vertexColors: true }),
  );
  gradas.receiveShadow = true; // no hace sombra: de noche la hace una copia, solo para las torres (ver buildStadium)

  const gM = new THREE.BufferGeometry();
  gM.setAttribute('position', new THREE.Float32BufferAttribute(posM, 3));
  gM.setAttribute('color', new THREE.Float32BufferAttribute(colM, 3));
  gM.computeVertexNormals();
  const muros = new THREE.Mesh(gM, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  muros.castShadow = true;
  muros.receiveShadow = true;

  const grupo = new THREE.Group();
  grupo.add(gradas, muros, ...extras);
  grupo.userData.gradas = gradas;
  const mallas = [gradas, muros];
  if (costillas.length) {
    const malla = new THREE.Mesh(mergeGeometries(costillas), new THREE.MeshLambertMaterial({ color: COLOR.costilla }));
    malla.castShadow = true;
    malla.receiveShadow = true;
    grupo.add(malla);
    mallas.push(malla);
    costillas.forEach((g) => g.dispose());
    perfiles.forEach((g) => g.dispose());
  }
  const gE = new THREE.BufferGeometry();
  gE.setAttribute('position', new THREE.Float32BufferAttribute(posE, 3));
  gE.setAttribute('uv', new THREE.Float32BufferAttribute(uvE, 2));
  gE.computeVertexNormals();
  const bocas = new THREE.Mesh(
    gE,
    new THREE.MeshLambertMaterial({
      color: COLOR.persiana,
      emissive: '#ffffff',
      emissiveMap: texturaBoca(),
      emissiveIntensity: 0,
      side: THREE.DoubleSide,
    }),
  );
  bocas.receiveShadow = true;
  grupo.add(bocas);
  mallas.push(bocas);
  grupo.userData.entradas = { material: bocas.material, lista: entradas, luz: { value: 0 } };
  grupo.userData.gajos = gajos(mallas, extras, GAJOS);
  return grupo;
}

/**
 * Para armar el estadio al cargar (ver armado.js): las tribunas partidas en `n` gajos, como porciones
 * de torta alrededor del medio de la cancha. Cada gajo es un grupo parado en el piso, en el medio de
 * lo suyo, con sus pedazos de gradas, paredes y costillas (y los carteles y cabinas que le tocan), con
 * los mismos materiales. No van a la escena: el armado los muestra mientras caen y después vuelve a
 * las mallas enteras, que se dibujan con menos llamadas.
 */
const GAJOS = 36;
function gajos(mallas, extras, n) {
  const cual = (x, z) => Math.min(n - 1, Math.floor((Math.atan2(z, x) / (2 * Math.PI) + 1) % 1 * n));
  const suma = Array.from({ length: n }, () => [0, 0, 0]);
  const partes = mallas.map((m) => {
    const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
    const pos = geo.getAttribute('position');
    const nombres = Object.keys(geo.attributes);
    const listas = Array.from({ length: n }, () => Object.fromEntries(nombres.map((k) => [k, []])));
    for (let v = 0; v < pos.count; v += 3) {
      const x = (pos.getX(v) + pos.getX(v + 1) + pos.getX(v + 2)) / 3;
      const z = (pos.getZ(v) + pos.getZ(v + 1) + pos.getZ(v + 2)) / 3;
      const i = cual(x, z);
      suma[i][0] += x;
      suma[i][1] += z;
      suma[i][2]++;
      for (const k of nombres) {
        const a = geo.getAttribute(k);
        const t = a.itemSize;
        for (let j = v * t; j < (v + 3) * t; j++) listas[i][k].push(a.array[j]);
      }
    }
    if (geo !== m.geometry) geo.dispose();
    return listas.map((l) => {
      if (!l.position.length) return null;
      const g = new THREE.BufferGeometry();
      for (const k of nombres) g.setAttribute(k, new THREE.Float32BufferAttribute(l[k], m.geometry.getAttribute(k).itemSize));
      return g;
    });
  });
  const lista = [];
  for (let i = 0; i < n; i++) {
    if (!suma[i][2]) continue;
    const p = new THREE.Group();
    p.position.set(suma[i][0] / suma[i][2], 0, suma[i][1] / suma[i][2]);
    mallas.forEach((m, j) => {
      const g = partes[j][i];
      if (!g) return;
      g.translate(-p.position.x, 0, -p.position.z);
      const pedazo = new THREE.Mesh(g, m.material);
      pedazo.castShadow = j > 0; // las gradas solo hacen sombra de noche, y mientras se arma no hay luces
      pedazo.receiveShadow = true;
      p.add(pedazo);
    });
    for (const e of extras) {
      if (cual(e.position.x, e.position.z) !== i) continue;
      const copia = new THREE.Mesh(e.geometry, e.material);
      copia.position.copy(e.position).sub(p.position);
      copia.quaternion.copy(e.quaternion);
      copia.castShadow = e.castShadow;
      copia.receiveShadow = e.receiveShadow;
      p.add(copia);
    }
    p.userData.angulo = Math.atan2(p.position.z, p.position.x);
    lista.push(p);
  }
  return lista;
}

/** La red: una grilla blanca sobre fondo transparente, de 20 cm. */
function texturaRed(aniso) {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 32, 3);
  g.fillRect(0, 0, 3, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}

/**
 * Los arcos, con las medidas de verdad: 7,32 × 2,44 m de boca, la red 0,9 m hacia atrás
 * arriba y 1,8 m abajo, colgada de un marco en el piso y de dos soportes que bajan desde el travesaño.
 */
function arcos(L, mat, aniso) {
  const g = new THREE.Group();
  const ALTO = 2.44;
  const R = ARCO.palo; // radio de palos y travesaño
  const Z = ARCO.boca / 2 + R; // el centro de cada palo: la boca mide 7,32 por dentro
  const ARRIBA = 0.9; // fondo de la red a la altura del travesaño
  const ABAJO = ARCO.fondo; // fondo de la red en el piso (ahí no se para nadie: ver layout.js)
  const CELDA = 0.2;
  const soporte = new THREE.MeshLambertMaterial({ color: '#c9ccd1' });
  const red = new THREE.MeshLambertMaterial({
    map: texturaRed(aniso),
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const arriba = new THREE.Vector3(0, 1, 0);
  const v = new THREE.Vector3();
  /** Un caño redondo de a a b. */
  const cano = (a, b, r, m) => {
    v.subVectors(b, a);
    const tubo = new THREE.Mesh(new THREE.CylinderGeometry(r, r, v.length(), 10), m);
    tubo.position.addVectors(a, b).multiplyScalar(0.5);
    tubo.quaternion.setFromUnitVectors(arriba, v.normalize());
    tubo.castShadow = true;
    arco.add(tubo);
  };

  let arco = g;
  for (const s of [-1, 1]) {
    arco = new THREE.Group(); // uno por lado, para que el armado los baje de a uno
    g.add(arco);
    // d: metros detrás de la línea de gol
    const P = (d, y, z) => new THREE.Vector3((s * L) / 2 + s * d, y, z);
    // palos y travesaño, blancos
    for (const z of [-Z, Z]) cano(P(0, 0, z), P(0, ALTO + R, z), R, mat);
    cano(P(0, ALTO, -Z - R), P(0, ALTO, Z + R), R, mat);
    // marco del piso y soportes, más finos
    for (const z of [-Z, Z]) {
      cano(P(0, 0.03, z), P(ABAJO, 0.03, z), 0.03, soporte);
      cano(P(0, ALTO, z), P(ARRIBA, ALTO, z), 0.03, soporte);
      cano(P(ARRIBA, ALTO, z), P(ABAJO, 0.03, z), 0.03, soporte);
    }
    cano(P(ABAJO, 0.03, -Z), P(ABAJO, 0.03, Z), 0.03, soporte);
    cano(P(ARRIBA, ALTO, -Z), P(ARRIBA, ALTO, Z), 0.025, soporte);

    // la red: techo, fondo inclinado y los dos costados
    const pos = [];
    const uv = [];
    const tri = (...pts) => {
      for (const [p, u, w] of pts) {
        pos.push(p.x, p.y, p.z);
        uv.push(u / CELDA, w / CELDA);
      }
    };
    const caida = Math.hypot(ABAJO - ARRIBA, ALTO);
    const techo = [P(0, ALTO, -Z), P(0, ALTO, Z), P(ARRIBA, ALTO, -Z), P(ARRIBA, ALTO, Z)];
    tri([techo[0], -Z, 0], [techo[1], Z, 0], [techo[2], -Z, ARRIBA]);
    tri([techo[1], Z, 0], [techo[3], Z, ARRIBA], [techo[2], -Z, ARRIBA]);
    const fondo = [P(ARRIBA, ALTO, -Z), P(ARRIBA, ALTO, Z), P(ABAJO, 0, -Z), P(ABAJO, 0, Z)];
    tri([fondo[0], -Z, 0], [fondo[1], Z, 0], [fondo[2], -Z, caida]);
    tri([fondo[1], Z, 0], [fondo[3], Z, caida], [fondo[2], -Z, caida]);
    for (const z of [-Z, Z]) {
      tri([P(0, 0, z), 0, 0], [P(0, ALTO, z), 0, ALTO], [P(ARRIBA, ALTO, z), ARRIBA, ALTO]);
      tri([P(0, 0, z), 0, 0], [P(ARRIBA, ALTO, z), ARRIBA, ALTO], [P(ABAJO, 0, z), ABAJO, 0]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    arco.add(new THREE.Mesh(geo, red));
  }
  return g;
}

/** Banderines en las cuatro esquinas: con la cancha tapada de gente, dicen dónde termina. */
function banderines(L, W, mat) {
  const g = new THREE.Group();
  const tela = new THREE.MeshLambertMaterial({ color: '#ff4f1f' });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      // algo más alto que el reglamentario (1,5 m) para que se vea entre la gente
      const palo = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.2, 0.1), mat);
      palo.position.set((sx * L) / 2, 1.1, (sz * W) / 2);
      palo.castShadow = true;
      const bandera = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.45, 0.04), tela);
      bandera.position.set((sx * L) / 2 + 0.35, 1.975, (sz * W) / 2);
      bandera.castShadow = true;
      const b = new THREE.Group();
      b.add(palo, bandera);
      g.add(b);
    }
  }
  return g;
}

/**
 * Las torres de luz, como en las fotos: un mástil de reticulado angosto y, arriba, una jaula de caños
 * con pisos escalonados, cada uno con su fila de reflectores sueltos inclinados hacia la cancha.
 */
const TORRE = { alto: 34, lado: 1.6, barra: 0.22, nivel: 3 };
const JAULA = { ancho: 4.4, fondo: 2.4, pisos: 6, entrePisos: 2.2, porPiso: 4, escalon: 0.5 };

/** Una barra de caño de `a` a `b` (puntos [x, y, z]), para mergeGeometries. */
function cano3(a, b, grosor) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const g = new THREE.BoxGeometry(grosor, d.length(), grosor);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
}

function torres(tz, mat) {
  const g = new THREE.Group();
  // uno por torre: de noche se prenden de a una (ver armado.js)
  const focos = tz.torres.map(() => new THREE.MeshLambertMaterial({ color: '#fffbe6', emissive: '#fff6cf', emissiveIntensity: 0.55 }));
  const carcasa = new THREE.MeshLambertMaterial({ color: '#8d9097' });

  // el reticulado: tres patas en triángulo y travesaños cada `nivel` metros
  const { alto: H, lado, barra, nivel } = TORRE;
  const r = lado / Math.sqrt(3);
  const patas = [0, 1, 2].map((k) => [r * Math.cos((k * 2 * Math.PI) / 3), r * Math.sin((k * 2 * Math.PI) / 3)]);
  const piezas = [];
  for (const [px, pz] of patas) piezas.push(cano3([px, 0, pz], [px, H, pz], barra));
  for (let y = nivel; y < H; y += nivel) {
    for (let k = 0; k < 3; k++) {
      const [ax, az] = patas[k];
      const [bx, bz] = patas[(k + 1) % 3];
      piezas.push(cano3([ax, y, az], [bx, y, bz], barra * 0.7));
      // y una diagonal por cara, como en el reticulado de verdad
      piezas.push(cano3([ax, y - nivel, az], [bx, y, bz], barra * 0.5));
    }
  }
  const reticulado = mergeGeometries(piezas);

  // la jaula, mirando hacia +z (la cancha): pisos escalonados hacia atrás a medida que suben
  const { ancho, fondo, pisos, entrePisos, porPiso, escalon } = JAULA;
  const caños = [];
  const cajas = [];
  const caras = [];
  const alto = (pisos - 1) * entrePisos;
  for (let p = 0; p < pisos; p++) {
    const y = p * entrePisos;
    const z0 = -escalon * (p % 2); // un piso adelante, el otro un poco atrás
    const z1 = z0 + fondo;
    const x0 = -ancho / 2;
    const x1 = ancho / 2;
    for (const [a, b] of [
      [[x0, y, z0], [x1, y, z0]],
      [[x0, y, z1], [x1, y, z1]],
      [[x0, y, z0], [x0, y, z1]],
      [[x1, y, z0], [x1, y, z1]],
      [[x0, y, z1], [x0, y + entrePisos, z1]], // la baranda de adelante
      [[x1, y, z1], [x1, y + entrePisos, z1]],
    ]) caños.push(cano3(a, b, 0.09));
    // los reflectores: cajitas inclinadas hacia abajo, con la cara que alumbra hacia la cancha
    for (let k = 0; k < porPiso; k++) {
      const x = x0 + ((k + 0.5) * ancho) / porPiso;
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(x, y + 0.5, z1 - 0.45),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0.7, 0, 0)), // bien inclinados: miran a la cancha
        new THREE.Vector3(1, 1, 1),
      );
      cajas.push(new THREE.BoxGeometry(0.75, 0.65, 0.35).applyMatrix4(m));
      caras.push(new THREE.PlaneGeometry(0.62, 0.52).translate(0, 0, 0.18).applyMatrix4(m));
    }
  }
  // los cuatro parantes de las esquinas, de abajo hasta arriba
  for (const x of [-ancho / 2, ancho / 2]) {
    for (const z of [-escalon, fondo]) caños.push(cano3([x, 0, z], [x, alto + 0.6, z], 0.14));
  }
  const jaula = mergeGeometries(caños);
  const reflectores = mergeGeometries(cajas);
  const luces = mergeGeometries(caras);

  // de noche (ver noche.js): desde dónde alumbra cada torre, el medio de su fila de reflectores
  const puntos = [];
  const lista = [];
  tz.torres.forEach(([x, z], i) => {
    // cada torre, un grupo parado en el pie del mástil
    const torre = new THREE.Group();
    torre.position.set(x, 0, z);
    const mastil = new THREE.Mesh(reticulado, mat);
    mastil.castShadow = true;
    const arriba = new THREE.Group();
    arriba.add(new THREE.Mesh(jaula, mat), new THREE.Mesh(reflectores, carcasa), new THREE.Mesh(luces, focos[i]));
    arriba.position.set(x, H - alto * 0.6, z);
    arriba.lookAt(0, arriba.position.y, 0);
    arriba.translateZ(-fondo / 2); // la jaula, abrazando la punta del mástil
    arriba.position.sub(torre.position);
    for (const o of arriba.children) o.castShadow = true;
    torre.add(mastil, arriba);
    g.add(torre);
    lista.push(torre);
    torre.updateMatrixWorld(true);
    // un poco adelante de las caras que alumbran, para que la luz no choque con la propia jaula
    puntos.push(arriba.localToWorld(new THREE.Vector3(0, alto / 2 + 0.5, fondo + 1.2)));
  });
  return { grupo: g, focos, puntos, torres: lista };
}

/**
 * La manzana del estadio: las cuatro calles que la rodean, como las cruza OpenStreetMap (© colaboradores
 * de OpenStreetMap, ODbL), en metros desde el medio de la cancha y girado como el dibujo: x hacia la
 * cabecera roja, z hacia preferencias. Son las esquinas de los ejes de las calles, en el sentido
 * contrario a las agujas del reloj: Juan Díaz de Solís (detrás de la platea), Orihuela (detrás de la
 * cabecera roja), Antonio Ruiz de Arellano (detrás de preferencias) y Mayor José de Jesús Martínez
 * (detrás de la cabecera azul).
 */
const MANZANA = [
  [-93.0, -103.7],
  [108.7, -99.2],
  [100.0, 102.3],
  [-101.2, 98.8],
];
const MEDIA_CALLE = 3.5; // del eje de la calle al cordón de la vereda
const PUNTA = 4; // radio de las esquinas de la manzana

/**
 * La resma es la manzana, hasta el cordón. Si el dibujo se sale por un lado, ese lado se corre lo justo
 * para taparlo y la resma sigue siendo un cuadrilátero.
 */
function manzana(huella) {
  const n = MANZANA.length;
  // cada lado como una recta: un punto y su normal hacia afuera, corrida hacia adentro hasta el cordón
  const lados = MANZANA.map((a, i) => {
    const b = MANZANA[(i + 1) % n];
    const largo = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = (b[1] - a[1]) / largo;
    const nz = -(b[0] - a[0]) / largo;
    let d = -(MEDIA_CALLE + PUNTA);
    for (const [x, z] of huella) d = Math.max(d, (x - a[0]) * nx + (z - a[1]) * nz - PUNTA);
    return { x: a[0] + nx * d, z: a[1] + nz * d, nx, nz };
  });
  // las esquinas: donde se cruzan dos lados seguidos
  return lados.map((l, i) => {
    const m = lados[(i + n - 1) % n];
    const tx = -m.nz;
    const tz = m.nx;
    const t = ((l.x - m.x) * l.nx + (l.z - m.z) * l.nz) / (tx * l.nx + tz * l.nz);
    return [m.x + tx * t, m.z + tz * t];
  });
}

/**
 * Un contorno cerrado (puntos [x, y]) estirado `fondo` metros hacia +z: las dos tapas (grupo 0 de
 * materiales) y las paredes (grupo 1), con la textura según x e y en las tapas y a lo largo de cada
 * lado en las paredes. Da lo mismo, vértice por vértice, que ExtrudeGeometry de three.js sin
 * bisel, pero sin traer al sitio las clases de curvas y formas que ExtrudeGeometry necesita.
 */
function extruir(contorno, fondo) {
  const q = [];
  for (const [x, y] of contorno) if (!q.length || x !== q.at(-1).x || y !== q.at(-1).y) q.push(new THREE.Vector2(x, y));
  if (q.length > 1 && q.at(-1).equals(q[0])) q.pop();
  if (!THREE.ShapeUtils.isClockWise(q)) q.reverse();
  const pos = [];
  const uv = [];
  const caras = THREE.ShapeUtils.triangulateShape(q, []);
  // la tapa de z = 0 mira hacia -z y la de z = fondo hacia +z
  for (const [z, orden] of [[0, [2, 1, 0]], [fondo, [0, 1, 2]]]) {
    for (const cara of caras) {
      for (const o of orden) {
        const v = q[cara[o]];
        pos.push(v.x, v.y, z);
        uv.push(v.x, v.y);
      }
    }
  }
  const tapas = pos.length / 3;
  for (let j = q.length - 1; j >= 0; j--) {
    const A = q[j];
    const B = q[(j || q.length) - 1];
    const eje = Math.abs(A.y - B.y) < Math.abs(A.x - B.x) ? 'x' : 'y';
    for (const [v, z] of [[A, 0], [B, 0], [A, fondo], [B, 0], [B, fondo], [A, fondo]]) {
      pos.push(v.x, v.y, z);
      uv.push(v[eje], 1 - z);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.addGroup(0, tapas, 0);
  g.addGroup(tapas, pos.length / 3 - tapas, 1);
  g.computeVertexNormals();
  return g;
}

function mesa(tz, aniso) {
  const P = manzana(tz.huella);
  const r = PUNTA;
  const contorno = [];
  let semiX = 0;
  let semiZ = 0;
  P.forEach((v, i) => {
    const a = P[(i + P.length - 1) % P.length];
    const b = P[(i + 1) % P.length];
    // las normales de afuera de los dos lados que llegan a este punto, y un arco entre ellas
    const t0 = Math.atan2(-(v[0] - a[0]), v[1] - a[1]);
    let t1 = Math.atan2(-(b[0] - v[0]), b[1] - v[1]);
    while (t1 < t0) t1 += 2 * Math.PI;
    for (let k = 0; k <= 20; k++) {
      const t = t0 + (k / 20) * (t1 - t0);
      contorno.push([v[0] + r * Math.cos(t), v[1] + r * Math.sin(t)]);
    }
    semiX = Math.max(semiX, Math.abs(v[0]) + r);
    semiZ = Math.max(semiZ, Math.abs(v[1]) + r);
  });
  const grosor = 3; // una resma finita: que se lea como base, no como pedestal
  const geo = extruir(contorno, grosor);
  geo.rotateX(Math.PI / 2); // la cara de adelante queda mirando para arriba, en y = 0
  const hoja = texturaCelda(96, 32, aniso, PAPEL, '#e2e4e6', 1);
  hoja.repeat.set(1 / 6, 1 / 2); // celdas de 6 × 2 m
  const canto = texturaResma();
  canto.repeat.set(1 / 40, 1 / 3);
  const m = new THREE.Mesh(geo, [
    new THREE.MeshLambertMaterial({ map: hoja }),
    new THREE.MeshLambertMaterial({ map: canto }),
  ]);
  m.position.y = -0.06;
  m.receiveShadow = true;
  return { malla: m, semiX, semiZ };
}

/**
 * Para la noche (ver noche.js): un telón alrededor de todo el estadio, por fuera de las tribunas, las
 * cabinas y las torres, de la altura de la tribuna más alta. No se dibuja: solo hace sombra, y solo
 * para las luces de las torres (está en la capa SOLO_TORRES). Así su luz no sale a la calle por los
 * huecos entre las tribunas, y el sol no le hace sombra a algo que no se ve.
 */
export const SOLO_TORRES = 1;
function telon(tz) {
  const o = Math.max(...tz.sectores.map((s) => s.fondo)) + FACHADA.escalera.desde + FACHADA.escalera.ancho + 2.5;
  const pts = tz.c.muestras(0, tz.c.L0).map((u) => {
    const q = tz.c.at(u, o);
    return [q.x, q.z];
  });
  const y0 = -0.5;
  const y1 = tz.alto;
  const pos = [];
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    pos.push(ax, y0, az, bx, y0, bz, ax, y1, az, bx, y0, bz, bx, y1, bz, ax, y1, az);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }));
  m.castShadow = true;
  m.layers.set(SOLO_TORRES);
  return m;
}

export function buildStadium(scene, datos, { aniso = 4 } = {}) {
  const L = datos.cancha.largo;
  const W = datos.cancha.ancho;
  const m = FORMA.borde;
  const blanco = new THREE.MeshLambertMaterial({ color: '#ffffff' });

  const cancha = new THREE.Mesh(
    new THREE.PlaneGeometry(L + 2 * m, W + 2 * m),
    new THREE.MeshLambertMaterial({ map: texturaCancha(L, W, aniso) }),
  );
  cancha.rotation.x = -Math.PI / 2;
  cancha.position.y = 0.02;
  cancha.receiveShadow = true;

  const tazon = trazarTazon(L, W, datos.cupos);
  const base = mesa(tazon, aniso);
  const luz = torres(tazon, blanco);
  const cierre = telon(tazon);
  const tribunas = mallaTazon(tazon, aniso);
  // las gradas son una superficie sin espesor y las torres la ven desde arriba: si no hacen sombra de
  // las dos caras, la luz pasa por debajo de las tribunas y sale al pie de las paredes. De día, con el
  // sol, no tienen que hacer sombra: esta copia, que no se dibuja, la hace solo para las torres
  const sombraGradas = new THREE.Mesh(tribunas.userData.gradas.geometry, cierre.material);
  sombraGradas.castShadow = true;
  sombraGradas.layers.set(SOLO_TORRES);
  const goles = arcos(L, blanco, aniso);
  const esquinas = banderines(L, W, blanco);
  scene.add(base.malla, cancha, tribunas, goles, esquinas, luz.grupo, cierre, sombraGradas);

  return {
    tazon,
    mesa: base,
    /** Por dónde entra y sale la gente: los dos túneles, en el medio de cada lateral. */
    tuneles: [
      [0, -(W / 2 + FORMA.margenZ - 1)],
      [0, W / 2 + FORMA.margenZ - 1],
    ],
    tinta: TINTA,
    /** Los reflectores de las torres: su material y desde dónde alumbra cada torre (para la noche). */
    focos: { materiales: luz.focos, puntos: luz.puntos, entradas: tribunas.userData.entradas },
    /** Las entradas de abajo de la fachada: dónde están, y cuánta luz sale de cada una (0 a 1). */
    entradas: tribunas.userData.entradas,
    /** Las piezas que se caen al cargar (ver armado.js). */
    piezas: {
      base: base.malla,
      cancha,
      tribunas,
      gajos: tribunas.userData.gajos,
      arcos: goles.children,
      banderines: esquinas.children,
      torres: luz.torres,
    },
  };
}
