// Dónde se para cada persona. Dos maneras de contar la misma planilla:
//   · en la cancha: una persona por metro cuadrado, columna por columna, de arco a arco (adentro
//     de los arcos y a un metro alrededor no se para nadie);
//   · en la gradería: una persona por butaca, girando como las agujas del reloj.
// En las dos los grupos quedan juntos, así el tamaño de cada mancha de color se puede comparar.

import { esta } from './data.js';

export const CAMPOS = 5; // x, y, z, giro, escala
const ESCALA_BUTACA = 1; // de tamaño real: 0,52 m de hombros en una butaca de 0,54 m (ANCHO_BUTACA)

/** El arco, con las medidas del reglamento: la boca por dentro, la red en el piso detrás de la línea y el palo. */
export const ARCO = { boca: 7.32, fondo: 1.8, palo: 0.06 };

/** Lo que se deja libre alrededor de cada arco, en metros: una fila de gente, para que el arco se vea. */
const AIRE_ARCO = 1;

/**
 * ¿La celda de 1 m con esquina en (x0, z0) pisa uno de los dos arcos, o el metro libre que lo rodea?
 * Ese metro también va por delante de la línea de gol, adentro de la cancha.
 */
function pisaArco(x0, z0, L) {
  const media = ARCO.boca / 2 + 2 * ARCO.palo + AIRE_ARCO;
  if (z0 + 1 <= -media || z0 >= media) return false;
  const hondo = ARCO.fondo + ARCO.palo + AIRE_ARCO;
  return (
    (x0 < L / 2 + hondo && x0 + 1 > L / 2 - AIRE_ARCO) || (x0 < -L / 2 + AIRE_ARCO && x0 + 1 > -L / 2 - hondo)
  );
}

/** Presentes en la foto, ordenados por grupo. Dentro del grupo, siempre en el mismo orden. */
export function ordenar(d, s, g) {
  const idx = [];
  for (let i = 0; i < d.N; i++) if (esta(s, i)) idx.push(i);
  idx.sort((p, q) => g[p] - g[q] || p - q);
  return Int32Array.from(idx);
}

/** Número entre 0 y 1 que depende solo de i: el mismo desorden en cada visita. */
export function azar(i, sal = 0) {
  let h = (i + 1) * 374761393 + sal * 668265263;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Columna por columna desde un arco. Si son más que los metros de la cancha, siguen de largo
 * detrás del otro arco, alrededor de la red: la mancha de gente queda más grande que la cancha, y listo.
 * `frente`: hacia dónde miran (el ángulo de la cámara), para que se les vea la camiseta.
 */
export function enCancha(d, orden, frente = 0) {
  const { largo: L, ancho: W } = d.cancha;
  const cols = Math.floor(L);
  const filas = Math.floor(W);
  // los lugares de la cancha, sin los que quedan libres delante de cada arco
  let celdas = 0;
  for (let c = 0; c < cols; c++) for (let f = 0; f < filas; f++) if (!pisaArco(-L / 2 + c, -W / 2 + f, L)) celdas++;
  const T = new Float32Array(d.N * CAMPOS);
  let k = 0; // la próxima celda, contando también las que caen en un arco
  orden.forEach((i) => {
    let x0;
    let z0;
    do {
      const col = Math.floor(k / filas);
      let f = k % filas;
      if (col % 2) f = filas - 1 - f; // ida y vuelta, para que el grupo no se corte
      x0 = -L / 2 + col;
      z0 = -W / 2 + f;
      k++;
    } while (pisaArco(x0, z0, L));
    const x = x0 + 0.5 + (azar(i, 1) - 0.5) * 0.1;
    const z = z0 + 0.5 + (azar(i, 2) - 0.5) * 0.1;
    T.set([x, 0.02, z, frente + (azar(i, 3) - 0.5) * 0.5, 1], i * CAMPOS);
  });
  const n = orden.length;
  return { T, celdas, sobran: Math.max(0, n - celdas), libres: Math.max(0, celdas - n) };
}

export function enGraderia(d, orden, tazon) {
  const b = tazon.butacas;
  const T = new Float32Array(d.N * CAMPOS);
  orden.forEach((i, k) => {
    const j = b.orden[k % b.n];
    T.set([b.x[j], b.y[j], b.z[j], b.rot[j], ESCALA_BUTACA], i * CAMPOS);
  });
  return { T, butacas: b.n };
}

/** Centro de cada grupo, para colgarle el cartel. */
export function centros(T, g, nGrupos) {
  const c = Array.from({ length: nGrupos }, () => ({ x: 0, y: 0, z: 0, n: 0 }));
  for (let i = 0; i < g.length; i++) {
    const k = g[i];
    if (k < 0) continue;
    const o = i * CAMPOS;
    c[k].x += T[o];
    c[k].y += T[o + 1];
    c[k].z += T[o + 2];
    c[k].n++;
  }
  for (const p of c) {
    if (!p.n) continue;
    p.x /= p.n;
    p.y /= p.n;
    p.z /= p.n;
  }
  return c;
}
