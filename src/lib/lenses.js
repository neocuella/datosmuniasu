// Las "hojas" del sitio: cada una reparte a las personas en grupos y les pinta la camiseta.
// Todo sale de los datos de la foto elegida; acá solo están los cortes y los colores.

import { esta } from './data.js';
import { fmtInt, frase, gs, pct, periodoLargo } from './format.js';

function mediana(v) {
  const a = Float64Array.from(v).sort();
  const n = a.length;
  if (!n) return 0;
  return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
}

const GRIS = '#a9adb3';
const BLANCO = '#ffffff';
// Colores de camiseta. Sin verdes: la cancha ya es verde.
const CATEG = ['#2f6fd6', '#f28c28', '#d6336c', '#7a4fd1', '#e3b505', '#12a3a8', '#8c5a3c', '#e2574c', '#5466c9', '#c06fd6'];
const CALIDO = ['#ffe08a', '#ffc24a', '#ff9a3c', '#f0603a', '#c2337a', '#6a2c91'];
const FRIO = ['#bfe3f2', '#8ccbe8', '#56a9d9', '#2f7fc4', '#2a56a3', '#27306f'];

const VINCULO_INFO = [
  { label: 'Nombrados', color: '#2f6fd6', nota: 'Funcionarios permanentes.' },
  { label: 'Jornaleros', color: '#f28c28', nota: 'Cobran por jornal.' },
  { label: 'Contratados', color: '#d6336c', nota: 'Con contrato por tiempo determinado.' },
  { label: 'Comisionados', color: '#7a4fd1', nota: 'Vienen prestados de otra institución.' },
  { label: 'Honorarios', color: '#e3b505', nota: 'Profesionales que cobran honorarios.' },
  { label: 'Sin dato', color: GRIS, nota: 'La planilla no dice el vínculo.' },
];

const TRAMOS = [
  { hasta: 0, label: 'Sin pago ese mes', color: GRIS },
  { hasta: 3e6, label: 'Hasta 3 millones', color: CALIDO[0] },
  { hasta: 4e6, label: '3 a 4 millones', color: CALIDO[1] },
  { hasta: 6e6, label: '4 a 6 millones', color: CALIDO[2] },
  { hasta: 9e6, label: '6 a 9 millones', color: CALIDO[3] },
  { hasta: 15e6, label: '9 a 15 millones', color: CALIDO[4] },
  { hasta: Infinity, label: 'Más de 15 millones', color: CALIDO[5] },
];

const ANTIG = [
  { hasta: 1, label: 'Hasta 1 año', color: FRIO[0] },
  { hasta: 5, label: '2 a 5 años', color: FRIO[1] },
  { hasta: 10, label: '6 a 10 años', color: FRIO[2] },
  { hasta: 20, label: '11 a 20 años', color: FRIO[3] },
  { hasta: 30, label: '21 a 30 años', color: FRIO[4] },
  { hasta: Infinity, label: 'Más de 30 años', color: FRIO[5] },
];

const CAMBIO = [
  { label: 'No estaba', color: BLANCO, borde: true },
  { label: 'Cobra menos', color: '#3d6fd1' },
  { label: 'Cobra casi igual', color: '#c9cdd3' },
  { label: 'Hasta 15% más', color: '#ffc24a' },
  { label: '15% a 40% más', color: '#f5813a' },
  { label: 'Más de 40% más', color: '#c8323c' },
];

// La planilla no trae el sexo: sale del nombre de pila (scripts/build_dataset.py). Es una estimación.
const SEXO = [
  { label: 'Mujeres', color: '#7a4fd1' },
  { label: 'Hombres', color: '#e3b505' },
  { label: 'Sin determinar', color: GRIS },
];

/** Los k valores más repetidos de arr entre las personas presentes. */
function top(s, arr, N, k) {
  const c = new Map();
  for (let i = 0; i < N; i++) {
    if (!esta(s, i) || arr[i] < 0) continue;
    c.set(arr[i], (c.get(arr[i]) || 0) + 1);
  }
  return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map((e) => e[0]);
}

export const LENSES = [
  {
    id: 'vinculo',
    tab: 'Vínculo',
    pregunta: '¿Qué tipo de vínculo tienen?',
    build(d, s) {
      const groups = VINCULO_INFO.map((g) => ({ ...g }));
      const of = (i) => s.vinculo[i];
      return { groups, of };
    },
  },
  {
    id: 'sueldo',
    tab: 'Sueldo',
    pregunta: '¿Cuánto cobraron ese mes?',
    nota: 'Suma de todo lo que figura a nombre de la persona en el mes: sueldo, bonificaciones y extras. Son montos brutos.',
    build(d, s) {
      const groups = TRAMOS.map((g) => ({ ...g }));
      const of = (i) => {
        const p = s.pago[i];
        if (p <= 0) return 0;
        for (let k = 1; k < TRAMOS.length; k++) if (p <= TRAMOS[k].hasta) return k;
        return TRAMOS.length - 1;
      };
      return { groups, of };
    },
    dato({ d, s }) {
      const v = [];
      for (let i = 0; i < d.N; i++) if (s.pago[i] > 0) v.push(s.pago[i]);
      // el promedio ya está en la tarjeta de arriba a la izquierda
      return `La mitad cobró <b>${gs(mediana(v))}</b> o menos.`;
    },
  },
  {
    id: 'antiguedad',
    tab: 'Antigüedad',
    pregunta: '¿Hace cuánto están en la Muni?',
    nota: 'Según el "año de ingreso" que publica la planilla.',
    build(d, s) {
      const groups = [...ANTIG.map((g) => ({ ...g })), { label: 'Sin año de ingreso', color: GRIS }];
      const of = (i) => {
        const y = d.ingreso[i];
        if (!y) return ANTIG.length;
        const a = Math.max(0, s.anio - y);
        for (let k = 0; k < ANTIG.length; k++) if (a <= ANTIG[k].hasta) return k;
        return ANTIG.length - 1;
      };
      return { groups, of };
    },
    dato({ d, s }) {
      const v = [];
      for (let i = 0; i < d.N; i++) if (esta(s, i) && d.ingreso[i]) v.push(Math.max(0, s.anio - d.ingreso[i]));
      const m = Math.round(mediana(v));
      return `La mitad entró hace <b>${m} ${m === 1 ? 'año' : 'años'}</b> o menos.`;
    },
  },
  {
    id: 'cargo',
    tab: 'Cargo',
    pregunta: '¿Qué cargo figura en la planilla?',
    nota: 'Camiseta blanca: la planilla publicada no dice qué cargo tiene. No significa que no trabaje: es un dato que falta.',
    build(d, s) {
      const tops = top(s, s.cargo, d.N, 8);
      const pos = new Map(tops.map((c, k) => [c, k]));
      const groups = tops.map((c, k) => ({ label: frase(d.cargos[c]), color: CATEG[k] }));
      groups.push({ label: 'Otros cargos', color: '#8f8a80' });
      groups.push({ label: 'Sin cargo en la planilla', color: BLANCO, borde: true, nota: 'La planilla publicada no dice qué cargo tiene. No significa que no trabaje: es un dato que falta.' });
      const of = (i) => (s.cargo[i] < 0 ? tops.length + 1 : pos.has(s.cargo[i]) ? pos.get(s.cargo[i]) : tops.length);
      return { groups, of };
    },
    // cuántos no tienen cargo ya lo dice la última fila de la tabla: acá solo la advertencia
    dato({ groups, n }) {
      const sin = groups[groups.length - 1];
      if (sin.n / n <= 0.3) return '';
      return `Ojo: ese año la planilla se publicó con la columna de cargo casi vacía. Falta en <b>${pct(sin.n / n, 0)}</b> de las personas.`;
    },
  },
  {
    id: 'dependencia',
    tab: 'Dependencia',
    pregunta: '¿En qué dependencia están?',
    nota: 'Los nombres son los de la planilla; algunos cambiaron con los años.',
    build(d, s) {
      const tops = top(s, s.dep, d.N, 9);
      const pos = new Map(tops.map((c, k) => [c, k]));
      const groups = tops.map((c, k) => ({ label: d.dependencias[c], color: CATEG[k] }));
      const otras = new Set();
      for (let i = 0; i < d.N; i++) if (esta(s, i) && !pos.has(s.dep[i])) otras.add(s.dep[i]);
      groups.push({ label: `Otras ${fmtInt(otras.size)} dependencias`, color: '#8f8a80' });
      const of = (i) => (pos.has(s.dep[i]) ? pos.get(s.dep[i]) : tops.length);
      return { groups, of };
    },
  },
  {
    id: 'sexo',
    tab: 'Mujeres y hombres',
    pregunta: '¿Cuántas mujeres y cuántos hombres? (estimado)',
    sinCruce: true, // acá las columnas M y H no agregan nada
    nota: 'Es una estimación: la planilla no dice el sexo de nadie, se deduce del nombre de pila. Puede fallar con una persona; sirve para mirar el conjunto.',
    build(d) {
      const groups = SEXO.map((g) => ({ ...g }));
      const of = (i) => (d.sexo[i] < 0 ? 2 : d.sexo[i]);
      return { groups, of };
    },
    // la tabla ya dice cuántas son ahora: acá va con qué comparar, el mismo mes del primer año que
    // lo tiene (main.js lo baja si hace falta y lo pasa como `primera`)
    usaPrimera: true,
    dato({ d, primera: s0 }) {
      if (!s0) return '';
      let m0 = 0;
      let h0 = 0;
      for (let i = 0; i < d.N; i++) {
        if (!esta(s0, i)) continue;
        if (d.sexo[i] === 0) m0++;
        else if (d.sexo[i] === 1) h0++;
      }
      return `En ${periodoLargo(s0.periodo)} las mujeres eran el <b>${pct(m0 / s0.n, 0)}</b> y los hombres, el <b>${pct(h0 / s0.n, 0)}</b>.`;
    },
  },
  {
    id: 'cambio',
    tab: 'Antes y ahora',
    pregunta: '¿Cobran más que antes?',
    nota: 'Compara lo que cobró cada persona en los dos meses. Son guaraníes de cada año, sin descontar la inflación.',
    necesitaBase: true,
    build(d, s, base) {
      // "No estaba", sin el mes: ya lo dice el "Comparar con" de arriba
      const groups = CAMBIO.map((g) => ({ ...g }));
      const of = (i) => {
        if (!base || !esta(base, i) || base.pago[i] <= 0) return 0;
        const r = s.pago[i] / base.pago[i] - 1;
        if (r < -0.02) return 1;
        if (r <= 0.02) return 2;
        if (r <= 0.15) return 3;
        if (r <= 0.4) return 4;
        return 5;
      };
      return { groups, of };
    },
    dato({ d, s, base, n }) {
      if (!base) return '';
      const v = [];
      for (let i = 0; i < d.N; i++) if (esta(s, i) && esta(base, i) && base.pago[i] > 0) v.push(s.pago[i] / base.pago[i]);
      const m = mediana(v) - 1;
      const cola = m > 0.005 ? `cobra al menos <b>${pct(m, 0)}</b> más` : 'cobra lo mismo o menos';
      return `<b>${fmtInt(v.length)}</b> de las ${fmtInt(n)} personas ya cobraban en ${periodoLargo(base.periodo)}. La mitad de ellas ${cola}.`;
    },
  },
];

/** Reparte a los presentes en los grupos de la hoja y saca cuántos son y cuánto cobran. */
export function applyLens(lens, d, s, base) {
  const { groups, of } = lens.build(d, s, base);
  const g = new Int16Array(d.N).fill(-1);
  for (const x of groups) {
    x.n = 0;
    x.total = 0;
    x.muj = 0; // cuántas serían mujeres y cuántos hombres, por el nombre: para cruzar con cualquier hoja
    x.hom = 0;
  }
  for (let i = 0; i < d.N; i++) {
    if (!esta(s, i)) continue;
    const k = of(i);
    g[i] = k;
    groups[k].n++;
    groups[k].total += s.pago[i];
    if (d.sexo[i] === 0) groups[k].muj++;
    else if (d.sexo[i] === 1) groups[k].hom++;
  }
  return { groups, g };
}
