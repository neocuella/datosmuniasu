// El desglose de lo que cobró cada persona, concepto por concepto (sueldo, bonificaciones, horas
// extra…). Viene en un archivo por planilla mensual (public/data/desglose/AAAA-MM.json, lo arma
// scripts/build_dataset.py) y se baja recién cuando hace falta: al abrir la primera ficha de ese mes.

import { acentuar, frase } from './format.js';

const pedidos = new Map(); // periodo -> promesa
const listos = new Map(); // periodo -> datos ya leídos

// los textos van a parar a la ficha como HTML: nada de < ni & sin escapar
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** "BONIF.Y GRATIF. POR GESTION PRESUPUESTARIA" → "Bonif. y gratif. por gestión presupuestaria" */
const etiqueta = (s) => esc(acentuar(frase(s.replace(/([.,])(?=[^\s\d])/g, '$1 ').replace(/\s+/g, ' ').trim())));

export function cargarDesglose(periodo) {
  if (!pedidos.has(periodo)) {
    const p = fetch(`./data/desglose/${periodo}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`No se pudo leer el desglose de ${periodo} (${r.status})`);
        return r.json();
      })
      .then((raw) => {
        const datos = {
          conceptos: raw.conceptos.map(etiqueta),
          basicos: new Set(raw.basicos),
          dependencias: raw.dependencias.map((x) => esc(acentuar(x))),
          // "" es un sueldo sin cargo, de alguien que en otra fila sí tiene
          cargos: (raw.cargos || []).map((x) => (x ? esc(acentuar(frase(x))).toLowerCase() : 'sin cargo en la planilla')),
          p: raw.p,
        };
        listos.set(periodo, datos);
        return datos;
      })
      .catch((e) => {
        pedidos.delete(periodo); // que se pueda volver a intentar
        throw e;
      });
    pedidos.set(periodo, p);
  }
  return pedidos.get(periodo);
}

/**
 * Las filas de una persona en esa planilla, de mayor a menor, o null si el archivo todavía no llegó.
 * Cada fila: { concepto, monto, basico, vinculo (índice en d.vinculos, o -1 si es el de la ficha),
 * dependencia y cargo (el nombre, o '' si es el de la ficha) }.
 */
export function filasDe(periodo, i) {
  const x = listos.get(periodo);
  if (!x) return null;
  return (x.p[i] || []).map(([c, monto, v = -1, dep = -1, car = -1]) => ({
    concepto: x.conceptos[c],
    monto,
    basico: x.basicos.has(c),
    vinculo: v,
    dependencia: dep >= 0 ? x.dependencias[dep] : '',
    cargo: car >= 0 ? x.cargos[car] : '',
  }));
}
