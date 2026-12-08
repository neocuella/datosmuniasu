// Carga public/data/muni.json (lo arma scripts/build_dataset.py) y lo deja cómodo de consultar.
// Cada persona es un índice de 0 a N-1, el mismo en todas las fotos. Trae el nombre que publica
// la planilla; la cédula no viaja al sitio. El último mes viene adentro; cada uno de los otros
// meses está en public/data/meses/AAAA-MM.json y se baja recién al usarlo (cargarMes).

import { acentuar, anioDe, frase, nombrePropio } from './format.js';

/** Las medidas del estadio que salen de las referencias: la cancha y las butacas de cada tribuna. */
function medidas(referencias) {
  const ref = (id) => referencias[id]?.valor;
  return {
    cancha: { largo: ref('cancha_largo'), ancho: ref('cancha_ancho') },
    // butacas de cada tribuna, por el id de su sector en el dibujo. El dibujo está girado: la platea,
    // que en el estadio está al este, va arriba (norte); preferencias, abajo (sur); la gradería norte
    // del estadio es la cabecera azul (oeste) y la sur, la roja (este). El VIP no se dibuja.
    // `capacidad` es el total del estadio, con el VIP.
    cupos: {
      norte: ref('defensores_plateas'),
      este: ref('defensores_graderia_sur'),
      sur: ref('defensores_preferencias'),
      oeste: ref('defensores_graderia_norte'),
    },
    capacidad: ref('defensores_capacidad'),
  };
}

/**
 * Lo que hace falta antes que la planilla (public/data/inicio.json, unos 2 KB): las medidas del
 * estadio, para dibujarlo mientras baja muni.json, y cuántos bytes pesa muni.json, para la barra.
 */
export async function cargarInicio() {
  const res = await fetch('./data/inicio.json');
  if (!res.ok) throw new Error(`No se pudo leer data/inicio.json (${res.status})`);
  const raw = await res.json();
  return { ...medidas(raw.referencias), bytes: raw.bytes_muni };
}

/** Baja muni.json. `alAvanzar(bytes)` se llama a medida que llega (sin comprimir, como en inicio.json). */
export async function loadData(alAvanzar) {
  const res = await fetch('./data/muni.json');
  if (!res.ok) throw new Error(`No se pudo leer data/muni.json (${res.status})`);
  let raw;
  if (alAvanzar && res.body) {
    const lector = res.body.getReader();
    const trozos = [];
    let n = 0;
    for (;;) {
      const { done, value } = await lector.read();
      if (done) break;
      trozos.push(value);
      n += value.length;
      alAvanzar(n);
    }
    const todo = new Uint8Array(n);
    let o = 0;
    for (const t of trozos) {
      todo.set(t, o);
      o += t.length;
    }
    raw = JSON.parse(new TextDecoder().decode(todo));
  } else {
    raw = await res.json();
  }
  const N = raw.meta.personas;
  const fotos = raw.meta.fotos;
  const snap = {};
  for (const [f, s] of Object.entries(raw.snap)) {
    snap[f] = {
      periodo: f,
      anio: anioDe(f),
      n: s.n,
      total: s.total,
      pago: Float64Array.from(s.pago),
      vinculo: Int8Array.from(s.vinculo),
      dep: Int16Array.from(s.dep),
      cargo: Int16Array.from(s.cargo),
    };
  }
  return {
    N,
    fotos,
    ultimo: raw.meta.ultimo,
    snap,
    vinculos: raw.vinculos,
    dependencias: raw.dependencias.map(acentuar),
    cargos: raw.cargos.map((c) => acentuar(frase(c))),
    nombres: raw.nombres.map(nombrePropio),
    sexo: Int8Array.from(raw.sexo), // estimado por el nombre de pila: 0 mujer, 1 hombre, -1 sin determinar
    ingreso: Int16Array.from(raw.ingreso),
    meses: raw.meta.meses, // todos los meses con planilla mensual (los que se pueden ver en la cancha)
    visto: Int16Array.from(raw.visto), // en qué mes de "meses" figura cada persona por última vez
    serie: raw.serie,
    anual: raw.anual,
    referencias: raw.referencias,
    ...medidas(raw.referencias),
    meta: raw.meta,
  };
}

/** ¿Está la persona i en la foto? */
export const esta = (s, i) => s.pago[i] >= 0;

const pedidos = new Map();
/**
 * Deja en d.snap la foto de un mes (el último ya viene en muni.json). La primera vez la baja
 * de public/data/meses/AAAA-MM.json; después es inmediata. Devuelve la foto.
 */
export function cargarMes(d, periodo) {
  if (d.snap[periodo]) return Promise.resolve(d.snap[periodo]);
  if (!pedidos.has(periodo)) {
    const p = fetch(`./data/meses/${periodo}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`No se pudo leer la planilla de ${periodo} (${r.status})`);
        return r.json();
      })
      .then((raw) => {
        const pago = new Float64Array(d.N).fill(-1);
        const vinculo = new Int8Array(d.N).fill(-1);
        const dep = new Int16Array(d.N).fill(-1);
        const cargo = new Int16Array(d.N).fill(-1);
        // los índices vienen como saltos desde el anterior
        let i = 0;
        raw.di.forEach((salto, k) => {
          i += salto;
          pago[i] = raw.pago[k];
          vinculo[i] = raw.vinculo[k];
          dep[i] = raw.dep[k];
          cargo[i] = raw.cargo[k];
        });
        const s = { periodo, anio: anioDe(periodo), n: raw.n, total: raw.total, pago, vinculo, dep, cargo };
        d.snap[periodo] = s;
        return s;
      })
      .catch((e) => {
        pedidos.delete(periodo); // que se pueda volver a intentar
        throw e;
      });
    pedidos.set(periodo, p);
  }
  return pedidos.get(periodo);
}
