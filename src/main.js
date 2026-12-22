// ¿Cuántos pio son? — la planilla de la Municipalidad de Asunción parada en la cancha del Defensores.
// Ningún número del sitio está escrito a mano: todo sale de public/data/muni.json.

import * as THREE from 'three';
import { loadData, cargarInicio, esta, cargarMes } from './lib/data.js';
import { LENSES, applyLens } from './lib/lenses.js';
import { ordenar, enCancha, enGraderia, centros, azar, CAMPOS } from './lib/layout.js';
import { fmtInt, fmtDec, gs, millones, pct, periodoLargo, frase, anioDe, MESES, nombrePropio } from './lib/format.js';
import { createStage } from './scene/stage.js';
import { buildStadium, FORMA, ANCHO_BUTACA } from './scene/stadium.js';
import { createPeople } from './scene/people.js';
import { crearBarrio } from './scene/barrio.js';
import { crearArmado } from './scene/armado.js';
import { crearNoche } from './scene/noche.js';
import { crearRetrato, RETRATO } from './scene/retrato.js';
import { cargarDesglose, filasDe } from './lib/desglose.js';
import pkg from '../package.json';

const $ = (id) => document.getElementById(id);
const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
const liviano = matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency || 8) <= 4;
const chico = () => window.innerWidth < 900;
/** Píxeles por metro (lo más cerca que puede estar alguien) desde los que la gente va con todas sus cajas: de ida y de vuelta, para que no titile en el límite. */
const DETALLE = { lejos: 20, cerca: 26 };
const REMERA =
  '<svg class="remera" viewBox="0 0 24 22" aria-hidden="true"><path d="M8 1 1 5l2.5 5L6 8.8V21h12V8.8l2.5 1.2L23 5l-7-4c-1 2.4-7 2.4-8 0Z"/></svg>';

async function main() {
  const canvas = $('scene');
  const stage = createStage(canvas, { liviano, quieto });
  // La planilla (muni.json) se pide lo primero: el botón de la portada se va llenando con lo que
  // llegó y, mientras tanto, el estadio ya se dibuja con sus medidas (inicio.json, pedido desde el HTML).
  const boton = $('entrar');
  let bytes = 0;
  let llegaron = 0;
  const avance = () => {
    if (!boton.disabled) return;
    const p = bytes ? Math.min(1, llegaron / bytes) : 0;
    boton.classList.toggle('con-avance', bytes > 0);
    boton.style.setProperty('--avance', p.toFixed(3));
    boton.textContent = p < 1 ? `Cargando la planilla… ${Math.floor(p * 100)}%` : 'Armando la cancha…';
  };
  const planilla = loadData((n) => {
    llegaron = n;
    avance();
  });
  const fallo = (e) => {
    console.error(e);
    boton.classList.remove('con-avance');
    boton.textContent = 'No se pudo cargar la planilla';
  };
  let inicio;
  try {
    inicio = await cargarInicio();
  } catch (e) {
    planilla.catch(() => {});
    return fallo(e);
  }
  bytes = inicio.bytes;
  avance();
  const est = buildStadium(stage.scene, inicio, { aniso: stage.aniso });
  const noche = crearNoche(stage, est.focos, { liviano, quieto });
  // la maqueta se arma pieza por pieza, pero recién cuando llegó todo (la planilla, el barrio) y los
  // shaders están compilados: si no, la animación arranca y se traba a la mitad
  const armado = crearArmado(stage, est, noche, { quieto, esperar: true, pausado: import.meta.env.DEV && location.search.includes('armado=pausa') });
  if (import.meta.env.DEV) window.__armado = armado;
  // el barrio llega en paralelo: si falla, el estadio se arma igual
  const barrio = crearBarrio(stage, { base: est.mesa, entradas: est.entradas })
    .then((b) => {
      noche.barrio(b);
      armado.barrio(b);
    })
    .catch((e) => console.warn('sin barrio', e));
  // la portada: de noche, con las torres prendidas, girando sola mientras llega la planilla
  const portada = () => stage.encuadre({ w: 2 * est.mesa.semiX, d: 2 * est.mesa.semiZ, h: 30, elev: 30, az: -0.55, centro: [0, 6, 0], aire: 0.92 });
  hora(true, { ya: true });
  stage.margenes({ izq: 0, der: 0, arriba: document.querySelector('.intro-cabeza').getBoundingClientRect().bottom, abajo: 0 });
  stage.empezar();
  stage.poner(portada());
  stage.sombras(true);
  stage.girarSolo(true);
  let d;
  try {
    d = await planilla;
  } catch (e) {
    return fallo(e);
  }
  const gente = createPeople(stage.scene, d.N, {
    tuneles: est.tuneles,
    sombras: !liviano,
    sombraAparte: stage.renderer.shadowMap.type !== THREE.VSMShadowMap,
    quieto,
    personas: { sexo: d.sexo, ingreso: d.ingreso },
  });
  stage.alTick((t) => gente.tick(t));
  // de lejos, la gente con menos cajas: se mide con lo más cerca de la cámara que puede haber alguien
  // (la caja del estadio), así los de adelante nunca se ven simplificados
  const zonaGente = new THREE.Box3(new THREE.Vector3(-est.mesa.semiX, 0, -est.mesa.semiZ), new THREE.Vector3(est.mesa.semiX, 30, est.mesa.semiZ));
  const masCerca = new THREE.Vector3();
  let detalle = true;
  stage.alTick(() => {
    const cam = stage.camera.position;
    const px = stage.pxPorMetro(Math.max(1, zonaGente.clampPoint(cam, masCerca).distanceTo(cam)));
    const quiere = px > (detalle ? DETALLE.lejos : DETALLE.cerca);
    if (quiere !== detalle) {
      detalle = quiere;
      gente.detalle(quiere);
      stage.pedir();
    }
    return false;
  });
  // con la calidad mínima, la gente no hace sombra (ver stage.js)
  stage.calidad.alCambiar((n) => n >= 3 && gente.sombras(false));
  await barrio;
  try {
    await stage.precompilar();
  } catch (e) {
    console.warn('no se pudo compilar antes', e);
  }
  armado.arrancar();

  const { largo: L, ancho: W } = d.cancha;
  const tz = est.tazon;
  const E = { foto: d.ultimo, lente: LENSES[0].id, vista: 'cancha', baseAnio: anioDe(d.fotos[0]), fijo: -1, sobre: -1, adentro: false };
  let actual = null;

  // en un teléfono parado la cancha se mira desde atrás de un arco: así entra más grande
  const parado = () => chico() && window.innerHeight > window.innerWidth * 1.15;
  const giro = () => (parado() ? -Math.PI / 2 : 0);
  const VISTAS = {
    portada,
    cancha: () => stage.encuadre({ w: L + 2 * FORMA.margenX + 4, d: W + 18, h: 4, elev: 40, az: giro(), centro: [2, 0, 1] }),
    // la gente se sienta en la bandeja alta de preferencias, la tribuna del sur, y se la mira desde la cancha: son de
    // papel y de costado no se ven. La tribuna es larga y baja, así que se encuadran solo las butacas
    // ocupadas (la cámara ya deja afuera lo que tapa la tarjeta).
    graderia: () => {
      const b = tz.butacas;
      const n = Math.min(b.n, actual ? actual.orden.length : d.N);
      let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let k = 0; k < n; k++) {
        const j = b.orden[k];
        x0 = Math.min(x0, b.x[j]);
        x1 = Math.max(x1, b.x[j]);
        z0 = Math.min(z0, b.z[j]);
        z1 = Math.max(z1, b.z[j]);
      }
      const p = parado();
      return stage.encuadre({
        w: x1 - x0 + 4,
        d: z1 - z0 + 4,
        h: tz.pref.alto,
        elev: p ? 50 : 48,
        az: Math.PI,
        aire: p ? 1.22 : 1.08,
        centro: [(x0 + x1) / 2, tz.pref.alto / 2, (z0 + z1) / 2],
      });
    },
  };

  // ---------- cuánto tapan los paneles ----------
  function margenes() {
    if (!E.adentro) {
      // el título va arriba, a todo lo ancho: el estadio se encuadra en lo que queda debajo
      const c = document.querySelector('.intro-cabeza').getBoundingClientRect();
      stage.margenes({ izq: 0, der: 0, arriba: c.bottom, abajo: 0 });
      return;
    }
    const dock = $('dock').getBoundingClientRect();
    const abajo = window.innerHeight - dock.top;
    document.documentElement.style.setProperty('--dock-h', `${abajo}px`);
    if (chico()) {
      // la tarjeta va arriba, a todo lo ancho; abajo, los controles
      stage.margenes({ izq: 0, der: 0, arriba: $('panel').getBoundingClientRect().bottom, abajo });
    } else {
      // la tarjeta va a la izquierda y termina arriba de los controles, que van abajo al centro
      stage.margenes({ izq: $('panel').getBoundingClientRect().right, der: 0, arriba: 0, abajo });
    }
  }

  // ---------- con qué compara "antes y ahora" ----------
  // Con el mismo mes de un año anterior (el que se elige en la leyenda). El último mes ya está; los
  // otros se bajan antes de pintar, y si alguno no llegó a tiempo, se pinta de nuevo al llegar.
  const conPlanilla = new Set(d.meses);
  /** Los meses con los que se puede comparar `s`: el mismo mes de cada año anterior que tenga planilla. */
  const basesDe = (s) => d.meses.filter((p) => p < s.periodo && p.slice(5) === s.periodo.slice(5));
  /** El mes contra el que se compara `s`: el del año elegido o, si ese año no se puede, el más viejo. */
  function periodoBase(s) {
    const xs = basesDe(s);
    return xs.find((p) => anioDe(p) === E.baseAnio) || xs[0] || null;
  }
  const necesitaBase = () => LENSES.find((l) => l.id === E.lente).necesitaBase;
  /** Adónde se va al pasar al año `anio`: al mismo mes que se está mirando o, si ese año no tiene su
   * planilla, al mes con planilla más cercano de ese año (el anterior, si hay dos igual de cerca). */
  function mesDelAnio(anio, mes = Number(E.foto.slice(5))) {
    let mejor = null;
    for (const p of d.meses) {
      if (anioDe(p) !== anio) continue;
      const lejos = Math.abs(Number(p.slice(5)) - mes);
      if (!mejor || lejos < mejor.lejos) mejor = { p, lejos };
    }
    return mejor && mejor.p;
  }
  /** Baja el mes de comparación de la foto `f` si la hoja lo necesita y todavía no está. */
  function conBase(f) {
    const per = necesitaBase() && d.snap[f] ? periodoBase(d.snap[f]) : null;
    return per ? cargarMes(d, per) : Promise.resolve();
  }
  let bajandoBase = null;

  // ---------- repartir y pintar ----------
  function pintar({ ola = false, ya = false } = {}) {
    const s = d.snap[E.foto];
    const lens = LENSES.find((l) => l.id === E.lente);
    let base = null;
    if (lens.necesitaBase) {
      const per = periodoBase(s);
      if (per) {
        E.baseAnio = anioDe(per);
        base = d.snap[per] || null;
        if (!base && bajandoBase !== per) {
          // no llegó a bajarse antes (p. ej. al buscar a alguien en otro mes): se pinta al llegar
          bajandoBase = per;
          cargarMes(d, per).then(
            () => {
              if (bajandoBase === per && necesitaBase() && periodoBase(d.snap[E.foto]) === per) pintar({ ya: true });
              bajandoBase = null;
            },
            () => {
              bajandoBase = null;
              $('vivo').textContent = `No se pudo bajar la planilla de ${periodoLargo(per)}.`;
            },
          );
        }
      }
    }
    const { groups, g } = applyLens(lens, d, s, base);
    const orden = ordenar(d, s, g);
    const lay = E.vista === 'cancha' ? enCancha(d, orden, giro()) : enGraderia(d, orden, tz);
    const col = new Float32Array(d.N * 3);
    const pal = groups.map((x) => new THREE.Color(x.color));
    for (const i of orden) pal[g[i]].toArray(col, i * 3);
    let espera = null;
    if (ola) {
      // entran de a poco, llenando la cancha de un arco al otro
      espera = new Float32Array(d.N);
      orden.forEach((i, k) => {
        espera[i] = (k / orden.length) * 2.6 + azar(i, 31) * 0.35;
      });
    }
    gente.irA(lay.T, col, g, { modo: E.vista, ola: espera, ya });
    const sigue = fijada && esta(s, elegido) ? elegido : -1;
    actual = { s, lens, base, groups, g, lay, orden };
    E.fijo = -1;
    E.sobre = -1;
    gente.resaltar(-1);
    const vuelta = dorso; // si estaba mirando el dorso, sigue en el dorso con el año nuevo
    ocultarNota();
    if (sigue >= 0) {
      fijar(sigue);
      dorso = vuelta;
      orientar();
    }
    dibujarHud(ola);
    dibujarLeyenda();
    dibujarAnios();
    dibujarMesesFila();
    dibujarHojas();
    dibujarPins();
    margenes();
    stage.pedir();
    $('vivo').textContent = `${fmtInt(s.n)} personas en ${periodoLargo(s.periodo)}. ${lens.pregunta}`;
  }

  // ---------- resumen ----------
  let numero = 0;
  let cuenta = 0;
  function contar(hasta, ms) {
    cancelAnimationFrame(cuenta);
    const desde = numero;
    const t0 = performance.now();
    const paso = (ahora) => {
      const t = ms ? Math.min(1, (ahora - t0) / ms) : 1;
      numero = Math.round(desde + (hasta - desde) * (1 - Math.pow(1 - t, 2)));
      $('hud-num').textContent = fmtInt(numero);
      if (t < 1) cuenta = requestAnimationFrame(paso);
    };
    paso(t0);
  }

  function dibujarHud(lento) {
    const { s } = actual;
    contar(s.n, quieto ? 0 : lento ? 3100 : 700);
    $('hud-sub').textContent = `${s.n === 1 ? 'persona' : 'personas'} en ${periodoLargo(s.periodo)}`;
    // cada dato en su celda: la cifra arriba y, debajo, qué es
    const [cifra, unidad] = millones(s.total).split(' ');
    $('hud-plata').innerHTML = `<b>Gs. ${cifra}</b><small>${unidad} en total</small>`;
    $('hud-prom').innerHTML = `<b>${gs(s.total / s.n)}</b><small>promedio por persona</small>`;
    dibujarMov(s);
    if ($('sobre').open) dibujarAhora();
  }

  // Quién entró y quién salió: contra el mismo mes del año anterior, como en todo el sitio (octubre
  // contra octubre, marzo contra marzo). Si ese mes no tiene planilla, contra el mismo mes del año
  // más cercano que la tenga. En "antes y ahora", contra el mes que se eligió para comparar, así el
  // resumen y la cancha cuentan lo mismo. El último mes ya está; los otros se bajan al hacer falta.
  function dibujarMov(s) {
    const mov = $('hud-mov');
    // sin la comparación, una sola celda a todo lo ancho con el aviso
    const aviso = (txt) => {
      mov.innerHTML = `<span class="dato ancho">${txt}</span>`;
    };
    const per = actual.lens.necesitaBase ? periodoBase(s) : basesDe(s).at(-1);
    if (!per) {
      aviso(`Es la planilla de ${MESES[Number(s.periodo.slice(5)) - 1]} más vieja de la serie.`);
      return;
    }
    const p = d.snap[per];
    if (!p) {
      aviso(`Comparando con ${periodoLargo(per)}…`);
      cargarMes(d, per).then(
        () => {
          if (actual.s === s) dibujarMov(s); // si mientras tanto se eligió otro mes, ya no
        },
        () => {
          if (actual.s === s) aviso(`No se pudo bajar la planilla de ${periodoLargo(per)} para comparar.`);
        },
      );
      return;
    }
    let entran = 0;
    let salen = 0;
    for (let i = 0; i < d.N; i++) {
      if (esta(s, i) && !esta(p, i)) entran++;
      else if (!esta(s, i) && esta(p, i)) salen++;
    }
    // dos celdas; el cartelito dice con todas las letras qué se cuenta
    // ("entraron desde" y, abajo, el mes con el año: así la celda puede ser angosta)
    const mes = `${MESES[Number(per.slice(5)) - 1].slice(0, 3)}. ${per.slice(0, 4)}`;
    const celda = (cls, cifra, que, tip) =>
      `<span class="dato" tabindex="0" data-tip="${tip}" aria-label="${cifra} ${que} desde ${mes}. ${tip}"><b class="${cls}">${cifra}</b><small>${que} desde<br>${mes}</small></span>`;
    mov.innerHTML =
      celda('mas', `+${fmtInt(entran)}`, 'entraron', `Cobraron en ${periodoLargo(s.periodo)} y no en ${periodoLargo(per)}.`) +
      celda('menos', `−${fmtInt(salen)}`, 'salieron', `Cobraron en ${periodoLargo(per)} y no en ${periodoLargo(s.periodo)}.`);
  }

  // ---------- cuánta gente entra en lo que se está mirando: va en "Sobre los datos" ----------
  function dibujarAhora() {
    const { s, lay } = actual;
    const marco = 'fill="none" stroke="var(--ink-2)" stroke-width="1.5"';
    let dibujo;
    let lineas;
    if (E.vista === 'cancha') {
      const ancho = 34;
      const lleno = Math.min(1, s.n / lay.celdas) * ancho;
      const extra = lay.sobran ? Math.max(3, (lay.sobran / lay.celdas) * ancho) : 0;
      dibujo = `<rect x="1.5" y="3.5" width="${ancho}" height="21" rx="2" fill="#aadcb0"/><rect x="1.5" y="3.5" width="${lleno}" height="21" rx="2" fill="#8f949c"/>${
        extra ? `<rect x="${1.5 + ancho}" y="3.5" width="${extra}" height="21" fill="var(--accent)"/>` : ''
      }<rect x="1.5" y="3.5" width="${ancho}" height="21" rx="2" ${marco}/><path d="M18.5 3.5v21" stroke="#fff"/>`;
      lineas = [`<b>${fmtInt(lay.celdas)}</b> lugares en la cancha, a 1 persona por m².`];
      if (lay.sobran) lineas.push(`En ${periodoLargo(s.periodo)} son ${fmtInt(s.n)}: <b>${fmtInt(lay.sobran)}</b> quedan fuera de las líneas, detrás de un arco.`);
      else if (lay.libres) lineas.push(`En ${periodoLargo(s.periodo)} son ${fmtInt(s.n)}: quedan <b>${fmtInt(lay.libres)}</b> lugares libres.`);
      else lineas.push(`En ${periodoLargo(s.periodo)} entran justo.`);
    } else {
      const p = s.n / lay.butacas;
      dibujo = `<rect x="1.5" y="8.5" width="45" height="11" rx="2" fill="#fff"/><rect x="1.5" y="8.5" width="${45 * p}" height="11" rx="2" fill="#8f949c"/><rect x="1.5" y="8.5" width="45" height="11" rx="2" ${marco}/>`;
      const donde = s.n <= tz.pref.n ? 'caben en la bandeja alta de preferencias' : 'llenan la bandeja alta de preferencias y siguen abajo';
      lineas = [`<b>${fmtInt(lay.butacas)}</b> butacas en el estadio, a 1 persona por butaca.`, `En ${periodoLargo(s.periodo)} ocupan el <b>${pct(p)}</b>: ${donde}.`];
    }
    $('ahora').innerHTML = `<svg class="ahora-i" viewBox="0 0 48 28" aria-hidden="true">${dibujo}</svg><p>${lineas.join(' ')}</p>`;
  }

  // ---------- leyenda ----------
  function dibujarLeyenda() {
    const { lens, groups, s, base, g } = actual;
    ocultarTip(); // el renglón que lo mostraba se va a rehacer
    $('ley-titulo').textContent = lens.pregunta;
    const lb = $('ley-base');
    const antes = basesDe(s);
    lb.hidden = !lens.necesitaBase || !antes.length;
    cerrarLista(false);
    if (!lb.hidden) {
      const elegido = periodoBase(s);
      $('base').innerHTML = `<span>${periodoLargo(elegido)}</span><svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" /></svg>`;
      $('base-lista').innerHTML = antes
        .map((p) => `<li role="option" id="base-${anioDe(p)}" data-anio="${anioDe(p)}" aria-selected="${p === elegido}">${periodoLargo(p)}</li>`)
        .join('');
    }
    // la barra mide lo mismo que la columna %: qué parte de toda la planilla es el grupo. Cuántos son
    // lo dicen el cartel del grupo en la cancha y el cartelito del renglón (en el renglón, solo para el
    // lector de pantalla)
    const cruce = !lens.sinCruce; // dos columnas más: qué parte de cada grupo serían mujeres (M) y hombres (H)
    $('ley-tabla').classList.toggle('cruce', cruce);
    // el nombre del grupo va en hasta dos renglones: si no entra, se corta y el cartelito lo muestra entero.
    // "de", "del" e "y" no quedan colgando al final del renglón: pasan abajo con la palabra que sigue
    const pegar = (t) => t.replace(/ (de|del|y) /g, ' $1\u00a0');
    const filas = groups
      .map((x, k) =>
        x.n
          ? `<button type="button" class="fila${x.borde ? ' blanca' : ''}" data-k="${k}" aria-pressed="false" style="--c:${x.color}" data-cuantos="${fmtInt(x.n)} ${x.n === 1 ? 'persona' : 'personas'}"${x.nota ? ` data-nota="${x.nota}"` : ''}>${REMERA}<span class="nom">${pegar(x.label)}</span><span class="visually-hidden">, ${fmtInt(x.n)} personas,</span><span class="num pc">${pct(x.n / s.n, 0)}</span><span class="num pr">${fmtDec(x.total / x.n / 1e6, 1)}</span>${cruce ? `<span class="num mu">${pct(x.muj / x.n, 0)}</span><span class="num mu">${pct(x.hom / x.n, 0)}</span>` : ''}<i class="barra" style="--w:${(x.n / s.n).toFixed(4)}"></i></button>`
          : '',
      )
      .join('');
    // las cabeceras cortas se explican con un cartelito al pasar el mouse (o con el teclado)
    const cab = (txt, tip) => `<span class="num" tabindex="0" data-tip="${tip}" aria-label="${txt}: ${tip}">${txt}</span>`;
    // la primera columna lleva el nombre de la hoja; si la hoja tiene una aclaración, va en su cartelito
    const grupo = lens.nota
      ? `<span class="cab-grupo" tabindex="0" data-tip="${lens.nota}" aria-label="${lens.tab}: ${lens.nota}">${lens.tab}</span>`
      : `<span class="cab-grupo">${lens.tab}</span>`;
    $('ley-tabla').innerHTML =
      `<div class="fila fila-cab">${grupo}${cab('%', 'Qué parte de toda la planilla es el grupo')}${cab('Prom.', 'Lo que cobró en promedio cada persona del grupo ese mes, en millones de guaraníes')}${
        cruce
          ? cab('M', 'Qué parte del grupo serían mujeres, a juzgar por el nombre de pila. Es una estimación') +
            cab('H', 'Qué parte del grupo serían hombres, a juzgar por el nombre de pila. Es una estimación')
          : ''
      }</div>` + filas;
    // el mismo mes en el primer año que lo tiene, para las hojas que comparan con el comienzo
    const per0 = basesDe(s)[0];
    const primera = per0 ? d.snap[per0] || null : null;
    if (lens.usaPrimera && per0 && !primera) {
      cargarMes(d, per0).then(
        () => {
          if (actual.s === s && actual.lens === lens) dibujarLeyenda();
        },
        () => {},
      );
    }
    let dato = lens.dato ? lens.dato({ d, s, base, groups, g, n: s.n, primera }) : '';
    if (lens.necesitaBase && !base) {
      const per = periodoBase(s);
      dato = per ? `Cargando la planilla de ${periodoLargo(per)}…` : `Elegí un año posterior a ${s.anio} para comparar.`;
    }
    $('ley-dato').innerHTML = dato;
    $('ley-dato').hidden = !dato;
  }

  function resaltar() {
    const k = E.sobre >= 0 ? E.sobre : E.fijo;
    if (E.fijo >= 0 && elegido >= 0 && actual.g[elegido] !== E.fijo) ocultarNota();
    gente.resaltar(k);
    for (const b of $('ley-tabla').querySelectorAll('button.fila')) b.setAttribute('aria-pressed', String(Number(b.dataset.k) === E.fijo));
    for (const p of pins) p.el.classList.toggle('apagado', k >= 0 && p.k !== k);
    stage.pedir();
  }
  $('ley-tabla').addEventListener('click', (e) => {
    const b = e.target.closest('button.fila');
    if (!b) return;
    const k = Number(b.dataset.k);
    E.fijo = E.fijo === k ? -1 : k;
    resaltar();
  });
  $('ley-tabla').addEventListener('pointerover', (e) => {
    const b = e.target.closest('button.fila');
    if (!b || e.pointerType === 'touch') return;
    E.sobre = Number(b.dataset.k);
    resaltar();
  });
  $('ley-tabla').addEventListener('pointerleave', () => {
    if (E.sobre < 0) return;
    E.sobre = -1;
    resaltar();
  });
  $('ley').addEventListener('scroll', () => ocultarTip(), { passive: true });

  // ---------- cartelitos ----------
  // Uno solo, que se mueve: explica las cabeceras cortas de la tabla y la (i) de cada hoja, y de cada
  // grupo dice cuántos son (en la cancha, los grupos chicos a veces no tienen lugar para su cartel),
  // con el nombre entero si no entra en el renglón y la aclaración si tiene, como los vínculos. Va
  // fuera de la tarjeta, así el scroll de la tabla no lo corta.
  const tip = $('tip');
  let tipDe = null;
  const conTip = (el) => el?.closest?.('[data-tip]:not([data-tip=""]), #ley-tabla button.fila');
  function mostrarTip(el) {
    let titulo = '';
    let texto = el.dataset.tip || '';
    if (el.matches('button.fila')) {
      const nom = el.querySelector('.nom');
      const cortado = nom.scrollHeight > nom.clientHeight + 1 || nom.scrollWidth > nom.clientWidth + 1;
      titulo = cortado ? `${nom.textContent}: ${el.dataset.cuantos}` : el.dataset.cuantos;
      texto = el.dataset.nota || '';
    }
    if (!titulo && !texto) return ocultarTip();
    tipDe = el;
    tip.replaceChildren();
    if (titulo) tip.append(Object.assign(document.createElement('b'), { textContent: titulo }));
    if (texto) tip.append(Object.assign(document.createElement('span'), { textContent: texto }));
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    let x;
    let y;
    if (el.matches('button.fila') && !chico()) {
      // al costado de la tarjeta, a la altura del renglón
      x = $('panel').getBoundingClientRect().right + 10;
      y = r.top + r.height / 2 - h / 2;
      tip.dataset.lado = 'costado';
    } else if (el.closest('.dock')) {
      // los controles están contra el borde de abajo: el cartel va arriba
      x = r.left + r.width / 2 - w / 2;
      y = r.top - h - 8;
      tip.dataset.lado = 'arriba';
    } else if (el.closest('.nav')) {
      // las herramientas están contra el borde derecho: el cartel va a su izquierda
      x = r.left - w - 10;
      y = r.top + r.height / 2 - h / 2;
      tip.dataset.lado = 'izquierda';
    } else {
      x = r.left + r.width / 2 - w / 2;
      y = r.bottom + 8;
      tip.dataset.lado = 'abajo';
    }
    x = Math.max(8, Math.min(window.innerWidth - w - 8, x));
    y = Math.max(8, Math.min(window.innerHeight - h - 8, y));
    tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
  function ocultarTip() {
    tipDe = null;
    tip.hidden = true;
  }
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const el = conTip(e.target);
    if (el === tipDe) return;
    if (el) mostrarTip(el);
    else if (tipDe) ocultarTip();
  });
  // con el teclado, al llegar a la cabecera o al renglón
  document.addEventListener('focusin', (e) => {
    const el = conTip(e.target);
    if (el && el.matches(':focus-visible')) mostrarTip(el);
  });
  document.addEventListener('focusout', (e) => {
    if (tipDe && tipDe === conTip(e.target)) ocultarTip();
  });
  // con el dedo no hay "encima": las cabeceras de la tabla y los datos del resumen muestran su
  // cartelito al tocarlos, hasta el próximo toque
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    const el = e.target.closest?.('.fila-cab [data-tip], .hud-mov [data-tip]');
    if (el && el !== tipDe) mostrarTip(el);
    else if (tipDe) ocultarTip();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && tipDe) ocultarTip();
  });

  // ---------- con qué mes se compara: una lista propia, con el estilo de la tarjeta ----------
  // (la del sistema no se puede pintar). Se abre debajo del botón, por encima de todo, y se maneja
  // también con el teclado: flechas, Inicio, Fin, Enter y Escape.
  let activa = -1;
  const opciones = () => [...$('base-lista').children];
  function marcar(k) {
    const xs = opciones();
    activa = Math.max(0, Math.min(xs.length - 1, k));
    xs.forEach((o, j) => o.classList.toggle('activa', j === activa));
    $('base-lista').setAttribute('aria-activedescendant', xs[activa]?.id || '');
    xs[activa]?.scrollIntoView({ block: 'nearest' });
  }
  function abrirLista() {
    const lista = $('base-lista');
    const r = $('base').getBoundingClientRect();
    // como la lista del buscador: hasta el borde de abajo, sin meterse debajo de los controles
    const dk = $('dock').getBoundingClientRect();
    const piso = dk.left < r.right + 200 && dk.right > r.left ? Math.min(window.innerHeight, dk.top) : window.innerHeight;
    lista.style.left = `${r.left}px`;
    lista.style.top = `${r.bottom - 2}px`; // el marco de la lista se apoya en el del botón
    lista.style.minWidth = `${r.width}px`;
    lista.style.maxHeight = `${Math.max(120, piso - r.bottom - 12)}px`;
    lista.hidden = false;
    $('base').setAttribute('aria-expanded', 'true');
    marcar(opciones().findIndex((o) => o.getAttribute('aria-selected') === 'true'));
    lista.focus();
  }
  function cerrarLista(volver) {
    const lista = $('base-lista');
    if (lista.hidden) return;
    lista.hidden = true;
    $('base').setAttribute('aria-expanded', 'false');
    if (volver) $('base').focus();
  }
  function elegirBase(anio) {
    cerrarLista(true);
    if (anio === E.baseAnio) return;
    E.baseAnio = anio;
    const f = E.foto;
    conBase(f).finally(() => {
      if (E.foto === f) pintar();
    });
  }
  $('base').addEventListener('click', () => ($('base-lista').hidden ? abrirLista() : cerrarLista(true)));
  $('base').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    abrirLista();
  });
  $('base-lista').addEventListener('click', (e) => {
    const o = e.target.closest('[role="option"]');
    if (o) elegirBase(Number(o.dataset.anio));
  });
  $('base-lista').addEventListener('pointermove', (e) => {
    const o = e.target.closest('[role="option"]');
    if (o) marcar(opciones().indexOf(o));
  });
  $('base-lista').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') marcar(activa + 1);
    else if (e.key === 'ArrowUp') marcar(activa - 1);
    else if (e.key === 'Home') marcar(0);
    else if (e.key === 'End') marcar(opciones().length - 1);
    else if (e.key === 'Enter' || e.key === ' ') elegirBase(Number(opciones()[activa].dataset.anio));
    else if (e.key === 'Escape') cerrarLista(true);
    else if (e.key === 'Tab') return cerrarLista(false);
    else return;
    e.preventDefault();
  });
  // se cierra al tocar o enfocar cualquier otra cosa, y si la tarjeta se corre o cambia la ventana
  $('base-lista').addEventListener('focusout', (e) => {
    if (e.relatedTarget !== $('base')) cerrarLista(false);
  });
  $('ley').addEventListener('scroll', () => cerrarLista(false));
  window.addEventListener('resize', () => cerrarLista(false));

  // ---------- años y hojas ----------
  // Cada año lleva al mes que se está mirando. Si ese año no tiene la planilla de ese mes, lleva al
  // más cercano, con el mes escrito al lado. Cuánta gente cobró ya lo dice la tarjeta: acá va solo
  // en el cartel del mouse.
  function dibujarAnios() {
    const base = actual.base ? actual.base.anio : -1;
    const mes = Number(E.foto.slice(5));
    $('anios').innerHTML = d.fotos
      .map((f) => {
        const anio = anioDe(f);
        const p = mesDelAnio(anio, mes);
        const n = (serieDe.get(p) || d.snap[p]).n;
        const m = Number(p.slice(5));
        const otro = m !== mes ? `<small>${MESES[m - 1].slice(0, 3)}</small>` : '';
        const cls = `${anio === base ? ' base' : ''}${pidiendo && pidiendo !== E.foto && anioDe(pidiendo) === anio ? ' cargando' : ''}`;
        const title = `${fmtInt(n)} personas en ${periodoLargo(p)}${anio === base ? ' (se compara con este año)' : ''}`;
        return `<button type="button" class="anio${cls}" role="radio" aria-checked="${anio === anioDe(E.foto)}" data-p="${p}" title="${title}">${anio}${otro}</button>`;
      })
      .join('');
    // si los años no entran, que se vea el elegido
    const fila = $('anios');
    const b = fila.querySelector('[aria-checked="true"]');
    if (b && fila.scrollWidth > fila.clientWidth) fila.scrollLeft = b.offsetLeft - (fila.clientWidth - b.offsetWidth) / 2;
  }
  function elegirFoto(f) {
    if (f === E.foto) return;
    E.foto = f;
    pintar();
  }

  // ---------- meses: debajo de los años, siempre a la vista ----------
  // Cada mes trae su propia planilla: se baja la primera vez que se lo usa (el último ya está).
  const serieDe = new Map(d.serie.map((x) => [x.p, x]));
  let pidiendo = null; // el mes que se está bajando
  function dibujarMesesFila() {
    const a = anioDe(E.foto);
    let h = '';
    for (let m = 0; m < 12; m++) {
      const p = `${a}-${String(m + 1).padStart(2, '0')}`;
      const x = serieDe.get(p);
      const hay = conPlanilla.has(p);
      const cuando = `${MESES[m]} de ${a}`;
      const title = hay
        ? `${fmtInt(x.n)} personas en ${cuando}`
        : x
          ? `${frase(cuando)}: solo hay totales, del resumen anual, sin el detalle de cada persona`
          : `${frase(cuando)}: todavía no está publicado`;
      h += `<button type="button" class="mf${p === pidiendo ? ' cargando' : ''}" role="radio" aria-checked="${p === E.foto}" data-p="${p}" title="${title}"${hay ? '' : ' disabled'}>${MESES[m].slice(0, 3)}</button>`;
    }
    const fila = $('meses-fila');
    fila.innerHTML = h;
    // en el teléfono la fila se corre: que se vea el mes elegido
    const b = fila.querySelector('[aria-checked="true"]');
    if (b && fila.scrollWidth > fila.clientWidth) fila.scrollLeft = b.offsetLeft - (fila.clientWidth - b.offsetWidth) / 2;
  }
  function elegirMes(p) {
    if (p === E.foto || !conPlanilla.has(p)) return;
    pidiendo = p;
    dibujarMesesFila();
    dibujarAnios();
    // el mes y, en "antes y ahora", el mismo mes del año con que se compara
    cargarMes(d, p).then(() => conBase(p)).then(
      () => {
        if (pidiendo !== p) return; // ya se eligió otro
        pidiendo = null;
        elegirFoto(p);
      },
      () => {
        if (pidiendo === p) pidiendo = null;
        dibujarMesesFila();
        dibujarAnios();
        $('vivo').textContent = `No se pudo bajar la planilla de ${periodoLargo(p)}.`;
      },
    );
  }
  $('meses-fila').addEventListener('click', (e) => {
    const b = e.target.closest('.mf');
    if (b && !b.disabled) elegirMes(b.dataset.p);
  });
  $('anios').addEventListener('click', (e) => {
    const b = e.target.closest('.anio');
    if (b) elegirMes(b.dataset.p);
  });

  function dibujarHojas() {
    $('hojas').innerHTML = LENSES.map(
      (l) => `<button type="button" class="hoja" role="tab" aria-selected="${l.id === E.lente}" data-l="${l.id}">${l.tab}</button>`,
    ).join('');
    // con los controles achicados queda esto: la hoja y el mes que se están mirando
    $('dock-resumen').innerHTML = `<b>${LENSES.find((l) => l.id === E.lente).tab}</b><span><span class="visually-hidden">, </span>${periodoLargo(E.foto)}</span>`;
  }
  $('hojas').addEventListener('click', (e) => {
    const b = e.target.closest('.hoja');
    if (!b || b.dataset.l === E.lente) return;
    E.lente = b.dataset.l;
    const l = E.lente;
    // "antes y ahora" necesita un antes: en el primer año no hay con qué comparar, así que se pasa
    // al mismo mes del último año
    const desde = E.foto;
    let f = desde;
    if (necesitaBase() && !basesDe(d.snap[f]).length) f = mesDelAnio(anioDe(d.ultimo));
    cargarMes(d, f)
      .then(() => conBase(f))
      .catch(() => {})
      .finally(() => {
        if (E.lente !== l || E.foto !== desde) return; // mientras tanto se eligió otra cosa
        if (d.snap[f]) E.foto = f;
        pintar();
      });
  });

  for (const b of $('vista').querySelectorAll('button')) {
    b.addEventListener('click', () => {
      // la que ya está elegida vuelve a la vista completa: en el teléfono no está el botón de
      // "vista completa", y después de pellizcar o correr la maqueta hace falta una forma de volver
      if (E.vista === b.dataset.v) {
        ocultarNota();
        stage.volar(VISTAS[E.vista](), 900);
        return;
      }
      E.vista = b.dataset.v;
      for (const o of $('vista').querySelectorAll('button')) o.setAttribute('aria-pressed', String(o === b));
      pintar();
      stage.volar(VISTAS[E.vista](), 1600);
    });
  }

  // ---------- carteles ----------
  // Cada cartel apunta a alguien de su grupo: al del medio si se ve, y si no (porque queda detrás de
  // una tarjeta, fuera de la pantalla o debajo de otro cartel) a otro del grupo, el más cercano al
  // medio que sí se vea. Así un grupo que cae debajo de la leyenda no se queda sin cartel.
  // El punto de color del cartel es la chinche: va clavado en la cabeza de esa persona, y el nombre
  // sigue a la derecha.
  const PUNTAS = 32; // cuántas personas de cada grupo se prueban como punta del cartel
  let pins = [];
  function dibujarPins() {
    const { groups, g, lay, s } = actual;
    const T = lay.T;
    const cs = centros(T, g, groups.length);
    const alto = E.vista === 'cancha' ? 1.6 : 1.2; // la cabeza: de pie en la cancha, sentados en la gradería
    const miembros = groups.map(() => []);
    for (let i = 0; i < g.length; i++) if (g[i] >= 0) miembros[g[i]].push(i);
    const lista = [];
    groups.forEach((x, k) => {
      if (!x.n) return; // todos los grupos con gente, también los chicos: los grandes eligen lugar primero
      // personas repartidas por todo el grupo, de la más cercana al medio a la más lejana
      const m = miembros[k];
      const paso = Math.max(1, Math.floor(m.length / PUNTAS));
      const puntas = [];
      for (let j = Math.floor(paso / 2); j < m.length; j += paso) {
        const o = m[j] * CAMPOS;
        const v = new THREE.Vector3(T[o], T[o + 1] + alto, T[o + 2]);
        v.d = (v.x - cs[k].x) ** 2 + (v.z - cs[k].z) ** 2;
        puntas.push(v);
      }
      puntas.sort((a, b) => a.d - b.d);
      lista.push({ k, peso: x.n, cls: '', puntas, html: `<i style="--c:${x.color}"></i>${x.label} <span>${fmtInt(x.n)}</span>` });
    });
    lista.sort((p, q) => q.peso - p.peso);
    const caja = $('pins');
    caja.innerHTML = lista.map((p) => `<div class="pin${p.cls}">${p.html}</div>`).join('');
    pins = lista.map((p, i) => {
      const el = caja.children[i];
      const punto = el.querySelector('i'); // dónde cae el centro del punto, dentro del cartel
      const dx = punto.offsetLeft + punto.offsetWidth / 2;
      const dy = punto.offsetTop + punto.offsetHeight / 2;
      return { ...p, el, w: el.offsetWidth, h: el.offsetHeight, dx, dy };
    });
  }
  const pp = { x: 0, y: 0 };
  const tarjetas = [$('panel'), $('dock'), $('dock-plegar'), $('nav')];
  stage.alRender((camara, ancho, alto) => {
    const puestos = [];
    const tapas = pins.length ? tarjetas.map((el) => el.getBoundingClientRect()).filter((c) => c.width) : [];
    const pisa = (r, c, aire) => r.x0 < c.x1 + aire && r.x1 > c.x0 - aire && r.y0 < c.y1 + aire && r.y1 > c.y0 - aire;
    for (const p of pins) {
      let r = null;
      for (const v of p.puntas) {
        if (!stage.aPantalla(v, pp)) continue;
        // el punto, justo sobre la persona; el cartel, entero dentro de la pantalla
        const x0 = pp.x - p.dx;
        const y0 = pp.y - p.dy;
        const q = { x0, y0, x1: x0 + p.w, y1: y0 + p.h };
        if (q.x0 < 4 || q.x1 > ancho - 4 || q.y0 < 4 || q.y1 > alto - 4) continue;
        if (tapas.some((c) => pisa(q, { x0: c.left, y0: c.top, x1: c.right, y1: c.bottom }, 6))) continue;
        if (puestos.some((c) => pisa(q, c, 3))) continue;
        r = q;
        break;
      }
      p.el.style.visibility = r ? 'visible' : 'hidden';
      if (!r) continue;
      p.el.style.transform = `translate(${Math.round(r.x0)}px, ${Math.round(r.y0)}px)`;
      puestos.push(r);
    }
  });

  // ---------- la figurita de una persona ----------
  // Hay dos maneras de verla: pasajera, al pasar el mouse (va pegada al puntero, y es solo el
  // frente), o fijada, con un clic o desde el buscador (va pegada a la persona y la sigue aunque se
  // mueva la cámara). La fijada se da vuelta: adelante quién es, atrás la ficha técnica.
  const nota = $('nota');
  const marca = $('marca');
  const cabeza = new THREE.Vector3();
  let elegido = -1;
  let fijada = false;
  let notaW = 0;
  let notaH = 0;
  let dorso = false;
  const retrato = crearRetrato();
  // En el teléfono la figurita fijada va grande y en el medio de la pantalla, aunque tape a la
  // persona y parte del panel de arriba y de los controles de abajo: ahí importa más poder leerla.
  // Tan ancha como entre (hasta 360px) y que no pase del alto de la pantalla; arriba queda lugar
  // para la cruz, que asoma por la esquina.
  const zona = { arriba: 8, abajo: 0 };
  function medirFicha() {
    if (!chico() || !fijada) {
      nota.style.removeProperty('--fig-w');
      nota.style.removeProperty('--fig-h');
      nota.style.removeProperty('--fig-zoom');
      return;
    }
    zona.arriba = 24;
    zona.abajo = window.innerHeight - 12;
    const alto = zona.abajo - zona.arriba;
    const w = Math.max(204, Math.floor(Math.min(360, window.innerWidth - 40, alto / 1.42)));
    // es la figurita de la compu (244px de ancho) agrandada entera, letra incluida
    const k = w / 244;
    nota.style.setProperty('--fig-w', '244px');
    nota.style.setProperty('--fig-zoom', k.toFixed(4));
    // y más alta que de costumbre si hay lugar: lo que sobra va al dibujo
    nota.style.setProperty('--fig-h', `${Math.floor(Math.min(alto, w * 1.62) / k)}px`);
  }
  /** Arma la figurita de `i` (con dorso si está fijada) y la mide. */
  function llenar(i) {
    medirFicha();
    nota.innerHTML = figurita(i, fijada);
    nota.classList.toggle('fija', fijada);
    nota.hidden = false;
    retrato.pintar(nota.querySelector('.fig-foto'), gente.retrato(i));
    ajustarNombre();
    orientar();
    doblarEsquinas();
    notaW = nota.offsetWidth;
    notaH = nota.offsetHeight;
  }
  /**
   * La esquina que se despega es un pedazo de la figurita misma: cada cara lleva, en su esquina, una
   * copia de sí misma recortada a ese triángulo, que es lo que gira sobre el doblez. Del otro lado
   * de la solapa, el revés del papel.
   */
  function doblarEsquinas() {
    if (!fijada) return;
    for (const cara of nota.querySelectorAll('.fig-in > .fig-cara')) {
      const lugar = cara.querySelector(':scope > .fig-esq > .esq-cara');
      if (!lugar) continue;
      const copia = cara.cloneNode(true);
      copia.querySelector(':scope > .fig-esq')?.remove();
      copia.classList.add('fig-copia');
      copia.inert = true;
      copia.style.width = `${cara.offsetWidth}px`;
      copia.style.height = `${cara.offsetHeight}px`;
      lugar.replaceChildren(copia);
    }
  }
  // si cambia el tamaño de la ventana, la figurita también (y la copia de su esquina la sigue)
  addEventListener('resize', () => {
    if (nota.hidden || !fijada) return;
    medirFicha();
    ajustarNombre();
    doblarEsquinas();
    notaW = nota.offsetWidth;
    notaH = nota.offsetHeight;
    stage.pedir();
  });
  /**
   * Los apellidos van lo más grandes que entren: se achican hasta que ninguna palabra se salga del
   * ancho y ocupen a lo sumo dos renglones.
   */
  function ajustarNombre() {
    const ap = nota.querySelector('.fig-nom .ap');
    if (!ap) return;
    ap.style.fontSize = '';
    let t = parseFloat(getComputedStyle(ap).fontSize);
    const cabe = () => ap.scrollWidth <= ap.clientWidth + 1 && ap.offsetHeight <= t * 0.95 * 2 + 2;
    while (!cabe() && t > 12) {
      t -= 1;
      ap.style.fontSize = `${t}px`;
    }
  }
  /** Muestra el lado que toca; el otro queda fuera del teclado y del lector de pantalla. */
  // Cada vuelta gira media vuelta más, siempre para el mismo lado: el borde derecho viene hacia
  // adelante y cruza a la izquierda, como la esquina que se despega. (Ir y volver por el mismo
  // camino haría que la vuelta de regreso girara al revés.)
  let giros = 0;
  function orientar() {
    const atras = fijada && dorso;
    if (atras !== (giros % 2 === 1)) giros++;
    nota.style.setProperty('--giros', giros);
    nota.classList.toggle('vuelta', atras);
    const frente = nota.querySelector('.fig-frente');
    const reves = nota.querySelector('.fig-dorso');
    if (frente) frente.inert = atras;
    if (reves) reves.inert = !atras;
    const b = nota.querySelector('.fig-btn');
    if (b) {
      b.setAttribute('aria-pressed', String(atras));
      b.lastElementChild.textContent = atras ? 'Ver el frente' : 'Dar vuelta';
    }
  }
  // fijada, un clic en cualquier parte de la figurita (o en su botón) la da vuelta
  nota.addEventListener('click', (e) => {
    if (!fijada || e.target.closest('a')) return;
    if (e.target.closest('.fig-cerrar')) {
      ocultarNota();
      stage.pedir();
      return;
    }
    dorso = !dorso;
    orientar();
  });
  // Fijada y con el mouse encima, la figurita se inclina hacia el puntero y la luz la recorre: el
  // holograma cambia de color y el brillo sigue al puntero. Con el dedo no: no hay "encima".
  const TILT = 9; // grados, en la esquina
  nota.addEventListener('pointermove', (e) => {
    if (!fijada || quieto || e.pointerType === 'touch') return;
    const r = nota.getBoundingClientRect();
    const mx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
    const my = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
    const k = Math.hypot(mx, my);
    const st = nota.style;
    // un solo giro alrededor del eje (−my, mx): el lado del puntero se hunde
    st.setProperty('--ax', k > 0.01 ? (-my).toFixed(3) : '0');
    st.setProperty('--ay', k > 0.01 ? mx.toFixed(3) : '1');
    st.setProperty('--ang', `${(Math.min(1, k / Math.SQRT2) * TILT).toFixed(2)}deg`);
    st.setProperty('--mx', mx.toFixed(3));
    st.setProperty('--gx', `${((mx + 1) * 50).toFixed(1)}%`);
    st.setProperty('--gy', `${((my + 1) * 50).toFixed(1)}%`);
    nota.classList.add('tilt');
  });
  const enderezar = () => {
    nota.classList.remove('tilt');
    nota.style.setProperty('--ang', '0deg');
  };
  nota.addEventListener('pointerleave', enderezar);
  function ocultarNota() {
    enderezar();
    nota.hidden = true;
    nota.setAttribute('aria-hidden', 'true');
    nota.classList.remove('fija', 'vuelta', 'entra');
    giros = 0;
    nota.style.removeProperty('--giros');
    nota.style.removeProperty('--fig-w');
    nota.style.removeProperty('--fig-h');
    nota.style.removeProperty('--fig-zoom');
    marca.hidden = true;
    marca.classList.remove('fija');
    elegido = -1;
    fijada = false;
  }
  nota.addEventListener('animationend', (e) => {
    if (e.animationName === 'entrar') nota.classList.remove('entra');
  });
  const soltarPasajera = () => {
    ocultarNombre();
    if (!fijada) ocultarNota();
  };
  function fijar(i) {
    // una figurita nueva entra con una animación (no cuando se rehace la misma, p. ej. al llegar el desglose)
    if (i !== elegido || !fijada) {
      dorso = false;
      giros = 0;
      nota.classList.add('entra');
    }
    elegido = i;
    fijada = true;
    marca.classList.add('fija');
    llenar(i);
    nota.removeAttribute('aria-hidden');
    nota.setAttribute('aria-label', `Figurita de ${nombrePropio(d.nombres[i])}`);
    stage.pedir();
  }
  // El desglose de cada año llega aparte (se baja la primera vez que hace falta). Cuando llega, si
  // la ficha de esa persona sigue abierta, se rehace con el desglose adentro.
  const esperando = new Set();
  const sinDesglose = new Set();
  function pedirDesglose(periodo) {
    if (esperando.has(periodo) || sinDesglose.has(periodo)) return;
    esperando.add(periodo);
    cargarDesglose(periodo)
      .then(() => {
        if (elegido < 0 || nota.hidden || !fijada || actual.s.periodo !== periodo) return;
        llenar(elegido);
        stage.pedir();
      })
      .catch(() => {
        sinDesglose.add(periodo);
        if (elegido >= 0 && !nota.hidden && fijada) llenar(elegido);
      })
      .finally(() => esperando.delete(periodo));
  }
  /** De qué se compone lo que cobró: cada concepto de la planilla, de mayor a menor. */
  function desglose(i, s) {
    if (!(s.pago[i] > 0) || sinDesglose.has(s.periodo)) return '';
    const filas = filasDe(s.periodo, i);
    if (!filas) {
      pedirDesglose(s.periodo);
      return '<div class="nota-des"><p class="des-t">De qué se compone</p><p class="des-n">Cargando…</p></div>';
    }
    // si sobra una sola fila se muestra entera; si sobran más, se juntan en "N conceptos más"
    const tope = chico() ? 4 : 6;
    const vistas = filas.length > tope + 1 ? filas.slice(0, tope) : filas;
    const resto = filas.slice(vistas.length);
    const como = (v) => (d.vinculos[v] === 'SIN DATO' ? 'sin vínculo en la planilla' : `como ${d.vinculos[v].toLowerCase()}`);
    // si los sueldos son de cargos distintos, cada sueldo dice el suyo (no solo el que no es el de la ficha)
    const cargoFicha = s.cargo[i] >= 0 ? frase(d.cargos[s.cargo[i]]).toLowerCase() : '';
    const variosCargos = filas.some((f) => f.cargo);
    const li = vistas.map((f) => {
      // alguien con dos puestos: la fila que es de otro vínculo, cargo o dependencia lo dice
      const cargo = f.cargo || (variosCargos && f.basico ? cargoFicha : '');
      const otro = [f.vinculo >= 0 ? como(f.vinculo) : '', cargo, f.dependencia].filter(Boolean).join(' · ');
      return `<li${f.basico ? ' class="base"' : ''}><span>${f.concepto}${otro ? `<small>${otro}</small>` : ''}</span><b>${fmtInt(f.monto)}</b></li>`;
    });
    if (resto.length) li.push(`<li class="resto"><span>${resto.length} conceptos más</span><b>${fmtInt(resto.reduce((a, f) => a + f.monto, 0))}</b></li>`);
    const sueldos = filas.filter((f) => f.basico).length;
    let aviso = '';
    if (sueldos > 1) aviso = `Cobra ${sueldos} sueldos en esta planilla.`;
    else if (!sueldos) {
      aviso = 'En esta planilla no figura un sueldo, solo pagos extra.';
      if (d.vinculos[s.vinculo[i]] === 'COMISIONADO') aviso += ' Los comisionados vienen de otra institución, que en general les sigue pagando el sueldo.';
    }
    return `<div class="nota-des"><p class="des-t">De qué se compone</p><ul>${li.join('')}</ul>${aviso ? `<p class="des-n">${aviso}</p>` : ''}</div>`;
  }
  stage.alRender((camara, ancho, alto) => {
    if (elegido < 0) return;
    const hay = stage.aPantalla(gente.lugar(elegido, cabeza), pp);
    marca.hidden = !hay;
    marca.style.transform = `translate(${Math.round(pp.x)}px, ${Math.round(pp.y)}px)`;
    if (!fijada) return;
    if (chico()) {
      // en el teléfono, en el medio de la pantalla (ver medirFicha)
      nota.hidden = false;
      const x = (ancho - notaW) / 2;
      const y = Math.max(8, zona.arriba + (zona.abajo - zona.arriba - notaH) / 2);
      nota.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      return;
    }
    // en la compu, siempre en el mismo lugar: a la derecha, a media altura, al lado de los botones del
    // mapa y arriba de los controles de abajo (aunque tape a la persona, si está ahí)
    nota.hidden = false;
    const nav = $('nav');
    const dock = $('dock');
    const panel = $('panel');
    const der = nav.hidden ? ancho - 16 : nav.getBoundingClientRect().left - 16;
    const x = Math.max(panel.hidden ? 16 : panel.getBoundingClientRect().right + 16, der - notaW);
    const abajo = dock.hidden ? alto - 16 : dock.getBoundingClientRect().top - 16;
    const y = Math.max(16, 16 + (abajo - 16 - notaH) / 2);
    nota.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  });
  /** "SANCHEZ CARBALLO, CESAR RICARDO" → ["SANCHEZ CARBALLO", "Cesar Ricardo"] */
  function partirNombre(n) {
    const k = n.indexOf(',');
    if (k < 0) return [n, ''];
    return [n.slice(0, k).trim(), nombrePropio(n.slice(k + 1).trim())];
  }
  /** La figurita: el frente siempre; el dorso, solo si está fijada (ahí se puede dar vuelta). */
  function figurita(i, conDorso) {
    const { s } = actual;
    const vinc = frase(d.vinculos[s.vinculo[i]] || 'Sin dato');
    const cargo = s.cargo[i] >= 0 ? frase(d.cargos[s.cargo[i]]).toLowerCase() : 'sin cargo en la planilla';
    const dep = s.dep[i] >= 0 ? d.dependencias[s.dep[i]] : 'Sin dependencia en la planilla';
    const [apellidos, nombres] = partirNombre(d.nombres[i]);
    const mes = MESES[Number(s.periodo.slice(5)) - 1];
    // la fila de datos chicos, abajo del año: cuándo entró y cuántos años lleva (según la planilla)
    const ing = d.ingreso[i];
    // dos de los colores del holograma
    const tira = (c, nombre, valor = '') => `<span class="tira" style="--c:${c}"><span>${nombre}</span>${valor ? `<b>${valor}</b>` : ''}</span>`;
    const datos = ing
      ? tira('#9fdcff', 'Ingresó', ing) + (s.anio > ing ? tira('#ffa8d8', 'Antigüedad', `${s.anio - ing} ${s.anio - ing === 1 ? 'año' : 'años'}`) : '')
      : tira('#9fdcff', 'Sin año de ingreso');
    const frente = `<div class="fig-cara fig-frente"><span class="fig-esq" aria-hidden="true"><span class="esq-cara"></span><span class="esq-reves"></span></span>
<div class="fig-foto-w">
<canvas class="fig-foto" width="${RETRATO.w}" height="${RETRATO.h}" aria-hidden="true"></canvas>
<p class="fig-nom">${nombres ? `<span>${nombres}</span>` : ''}<b class="ap">${apellidos}</b></p>
<div class="fig-cab">
<p class="fig-anio"><small>${mes}</small><b>${s.anio}</b></p>
<p class="fig-datos">${datos}</p>
</div>
</div>
<div class="fig-pie">
<p class="fig-t">${vinc} · ${cargo}</p>
<p class="fig-d">${dep}</p>
</div>
<div class="fig-plata">
<p class="fig-gs"><b><small>Gs.</small> ${fmtInt(s.pago[i])}</b></p>
</div>
</div>`;
    if (!conDorso) return `<div class="fig-in">${frente}</div>`;
    return `<div class="fig-in">${frente}${dorsoDe(i)}</div>
<button type="button" class="fig-btn" aria-pressed="false"><span>Dar vuelta</span></button>
<button type="button" class="fig-cerrar" aria-label="Cerrar la figurita"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2 2 12"/></svg></button>`;
  }
  // ---------- con qué se compara en el dorso ----------
  // Con el mismo mes de un año anterior: el primero en que la persona figura. El último mes ya
  // está; los otros se bajan al abrir la figurita, de a uno y desde el más viejo, hasta
  // encontrarla (y quedan para las figuritas que siguen).
  const refs = new Map(); // "i|periodo" -> la foto con la que se compara, null (nunca antes) o 'error'
  const buscando = new Set();
  const mismoMesAntes = (s) => d.meses.filter((p) => p < s.periodo && p.slice(5) === s.periodo.slice(5));
  function refDe(i, s) {
    const k = `${i}|${s.periodo}`;
    if (refs.has(k)) return refs.get(k);
    for (const p of mismoMesAntes(s)) {
      const o = d.snap[p];
      if (!o) {
        // falta bajar algún mes: se busca aparte y, cuando está, se rehace la figurita
        if (!buscando.has(k)) {
          buscando.add(k);
          buscarRef(i, s)
            .then((r) => refs.set(k, r))
            .catch(() => refs.set(k, 'error'))
            .finally(() => {
              buscando.delete(k);
              if (fijada && elegido === i && actual.s === s) {
                llenar(i);
                stage.pedir();
              }
            });
        }
        return undefined;
      }
      if (o.pago[i] > 0) {
        refs.set(k, o);
        return o;
      }
    }
    refs.set(k, null);
    return null;
  }
  async function buscarRef(i, s) {
    for (const p of mismoMesAntes(s)) {
      const o = d.snap[p] || (await cargarMes(d, p));
      if (o.pago[i] > 0) return o;
    }
    return null;
  }
  /** El dorso: de qué se compone lo que cobró y cuánto cobraba antes. */
  /** El dorso: de qué se compone lo que cobró y cuánto cobraba antes. */
  function dorsoDe(i) {
    const { s, lens, base } = actual;
    // contra qué comparar: el mismo mes del año elegido en "antes y ahora" (como la cancha), o el
    // mismo mes del primer año en que figura
    const ref = lens.necesitaBase ? base : refDe(i, s);
    // cuánto cambió: las dos planillas una abajo de la otra, y la diferencia aparte
    let comp = '';
    if (ref === undefined) {
      comp = '<p class="des-n">Cargando…</p>';
    } else if (ref && ref !== 'error' && ref.pago[i] > 0) {
      const r = s.pago[i] / ref.pago[i] - 1;
      const sube = r >= 0;
      comp = `<ul>
<li><span>${frase(periodoLargo(ref.periodo))}</span><b>${fmtInt(ref.pago[i])}</b></li>
<li class="base"><span>${frase(periodoLargo(s.periodo))}</span><b>${fmtInt(s.pago[i])}</b></li>
</ul>
<p class="fig-var"><b class="${sube ? 'sube' : 'baja'}"><span aria-hidden="true">${sube ? '▲' : '▼'}</span> ${sube ? '+' : '−'}${pct(Math.abs(r), 0)}</b>sin descontar inflación</p>`;
    } else if (lens.necesitaBase) {
      if (base) comp = `<p class="des-n">No estaba en la planilla de ${periodoLargo(base.periodo)}.</p>`;
    } else if (ref === null && mismoMesAntes(s).length) {
      comp = `<p class="des-n">Es el primer ${MESES[Number(s.periodo.slice(5)) - 1]} en que figura en la planilla.</p>`;
    }
    return `<div class="fig-cara fig-dorso"><span class="fig-esq" aria-hidden="true"><span class="esq-cara"></span><span class="esq-reves"></span></span>
<p class="fig-dt"><span>Ficha técnica</span><span>${periodoLargo(s.periodo)}</span></p>
<p class="fig-dn">${nombrePropio(d.nombres[i])}</p>
${desglose(i, s)}
${comp ? `<div class="nota-des"><p class="des-t">Cuánto cambió</p>${comp}</div>` : ''}
</div>`;
  }
  function tocarEn(e) {
    const r = canvas.getBoundingClientRect();
    const rayo = stage.rayo(e.clientX - r.left, e.clientY - r.top);
    return gente.tocar(rayo.origin, rayo.direction);
  }
  // Con el mouse encima de alguien, un cartelito con su nombre al lado del puntero (y el aro, si no
  // hay una figurita abierta); con un clic se abre su figurita. Es el mismo cartelito de la tabla.
  let nombreDe = -1;
  function ocultarNombre() {
    if (nombreDe < 0) return;
    nombreDe = -1;
    if (!tipDe) tip.hidden = true;
    canvas.style.cursor = '';
  }
  function asomar(e) {
    if (!E.adentro || !actual) return;
    const i = tocarEn(e);
    if (i < 0) {
      ocultarNombre();
      if (!fijada) ocultarNota();
      return;
    }
    if (!fijada && i !== elegido) {
      // solo el aro, sin la figurita
      elegido = i;
      stage.pedir();
    }
    if (i !== nombreDe) {
      const [apellidos, nombres] = partirNombre(d.nombres[i]);
      tipDe = null;
      tip.replaceChildren(Object.assign(document.createElement('b'), { textContent: nombrePropio(`${nombres} ${apellidos}`.trim()) }));
      tip.hidden = false;
      tip.dataset.lado = 'puntero';
      nombreDe = i;
      canvas.style.cursor = 'pointer';
    }
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    let x = e.clientX + 14;
    let y = e.clientY + 18;
    if (x + w > window.innerWidth - 8) x = e.clientX - w - 14;
    if (y + h > window.innerHeight - 8) y = e.clientY - h - 12;
    tip.style.transform = `translate(${Math.round(Math.max(8, x))}px, ${Math.round(Math.max(8, y))}px)`;
  }
  let enCola = null;
  let apoyo = null;
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' || e.buttons) return;
    if (!enCola) {
      requestAnimationFrame(() => {
        const ev = enCola;
        enCola = null;
        if (!gente.andando) asomar(ev);
      });
    }
    enCola = e;
  });
  canvas.addEventListener('pointerdown', (e) => {
    apoyo = { x: e.clientX, y: e.clientY };
    soltarPasajera();
  });
  canvas.addEventListener('pointerup', (e) => {
    // un clic sin arrastrar: fija la ficha de esa persona, o la suelta si no tocó a nadie
    if (apoyo && E.adentro && actual && Math.hypot(e.clientX - apoyo.x, e.clientY - apoyo.y) < 6) {
      const i = tocarEn(e);
      ocultarNombre();
      if (i >= 0) fijar(i);
      else ocultarNota();
    }
    apoyo = null;
  });
  canvas.addEventListener('pointerleave', soltarPasajera);
  canvas.addEventListener('wheel', soltarPasajera, { passive: true });
  stage.controls.addEventListener('start', soltarPasajera);

  // ---------- buscar a una persona por nombre ----------
  const q = $('q');
  const res = $('res');
  const sinTildes = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const palabras = (t) => sinTildes(t).split(/[^a-z]+/).filter(Boolean);
  const claves = d.nombres.map(palabras);
  let hallados = [];
  let activo = -1;

  /** Todas las palabras escritas tienen que ser el comienzo de algún nombre o apellido. */
  function buscarNombre(texto) {
    const toks = palabras(texto);
    if (toks.join('').length < 2) return null;
    const s = d.snap[E.foto];
    const out = [];
    for (let i = 0; i < d.N; i++) {
      const k = claves[i];
      let justas = 0;
      const todas = toks.every((t) => {
        if (k.includes(t)) return ++justas;
        return k.some((w) => w.startsWith(t));
      });
      if (todas) out.push({ i, aqui: esta(s, i) ? 1 : 0, justas });
    }
    out.sort((a, b) => b.aqui - a.aqui || b.justas - a.justas || d.nombres[a.i].localeCompare(d.nombres[b.i], 'es'));
    return out;
  }
  function cerrarRes() {
    res.hidden = true;
    q.setAttribute('aria-expanded', 'false');
    q.removeAttribute('aria-activedescendant');
  }
  function marcarActivo() {
    [...res.children].forEach((li, k) => li.setAttribute('aria-selected', String(k === activo)));
    if (activo >= 0) {
      q.setAttribute('aria-activedescendant', `res-${activo}`);
      res.children[activo].scrollIntoView({ block: 'nearest' });
    }
  }
  function dibujarRes() {
    const todos = buscarNombre(q.value);
    if (!todos) return cerrarRes();
    const s = d.snap[E.foto];
    // tantos renglones como entren entre la tarjeta y el borde de abajo (o el teclado del teléfono),
    // sin meterse debajo de los controles de abajo si quedan debajo de la tarjeta
    const alto = window.visualViewport?.height ?? window.innerHeight;
    const w = res.parentElement.getBoundingClientRect();
    const dk = $('dock').getBoundingClientRect();
    const piso = dk.left < w.right && dk.right > w.left ? Math.min(alto, dk.top) : alto;
    const sitio = piso - w.bottom - 14;
    res.style.maxHeight = `${Math.max(150, sitio)}px`;
    hallados = todos.slice(0, Math.max(3, Math.min(8, Math.floor((sitio - 34) / 50))));
    activo = hallados.length ? 0 : -1;
    const filas = hallados.map(({ i, aqui }, k) => {
      let detalle;
      if (aqui) {
        detalle = `${frase(d.vinculos[s.vinculo[i]] || 'Sin dato')} · ${s.dep[i] >= 0 ? d.dependencias[s.dep[i]] : 'sin dependencia'}`;
      } else {
        detalle = `No está en ${periodoLargo(s.periodo)}; sí en ${periodoLargo(destino(i))}`;
      }
      return `<li role="option" id="res-${k}" data-k="${k}" aria-selected="false"><b>${d.nombres[i]}</b><span>${detalle}</span></li>`;
    });
    if (!todos.length) filas.push('<li class="res-mas">Nadie con ese nombre en las planillas.</li>');
    else if (todos.length > hallados.length) filas.push(`<li class="res-mas">y ${fmtInt(todos.length - hallados.length)} más: agregá otro nombre o apellido.</li>`);
    res.innerHTML = filas.join('');
    res.hidden = false;
    q.setAttribute('aria-expanded', 'true');
    marcarActivo();
  }
  /** Adónde ir a buscar a alguien que no está en la planilla que se ve: el último mes en que aparece. */
  const destino = (i) => d.meses[d.visto[i]];
  /** Lleva la cámara hasta la persona y le deja la ficha fijada. Si no está en esa planilla, cambia. */
  async function irAPersona(i) {
    if (!esta(d.snap[E.foto], i)) {
      const f = destino(i);
      try {
        await cargarMes(d, f);
      } catch {
        $('vivo').textContent = `No se pudo bajar la planilla de ${periodoLargo(f)}.`;
        return;
      }
      E.foto = f;
      pintar();
    }
    fijar(i);
    const o = i * 5;
    const T = actual.lay.T;
    let dist = E.vista === 'cancha' ? 55 : 80;
    if (chico()) {
      // en el teléfono la figurita va grande en el medio y tapa a la persona: se la mira de un
      // poco más lejos, así al cerrarla se ve dónde está
      dist = E.vista === 'cancha' ? 75 : 95;
    }
    stage.acercarA([T[o], T[o + 1] + 1, T[o + 2]], dist, 1300);
    cerrarRes();
    q.blur();
  }
  q.addEventListener('input', dibujarRes);
  q.addEventListener('focus', dibujarRes);
  q.addEventListener('blur', cerrarRes);
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (res.hidden) q.blur();
      else cerrarRes();
    } else if (e.key === 'Enter') {
      if (!res.hidden && activo >= 0) irAPersona(hallados[activo].i);
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !res.hidden && hallados.length) {
      e.preventDefault();
      activo = (activo + (e.key === 'ArrowDown' ? 1 : hallados.length - 1)) % hallados.length;
      marcarActivo();
    }
  });
  // pointerdown y no click: así el campo no pierde el foco (y cierra la lista) antes de elegir
  res.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const li = e.target.closest('li[data-k]');
    if (li) irAPersona(hallados[Number(li.dataset.k)].i);
  });


  // Safari en iPhone y iPad no hace caso a `touch-action` para pellizcar sobre todo: los gestos
  // propios de Safari (gesturestart/gesturechange) agrandarían la página entera
  for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });

  // ---------- zoom, teclado, tamaño ----------
  $('nav-in').addEventListener('click', () => stage.acercar(0.75));
  $('nav-out').addEventListener('click', () => stage.acercar(1 / 0.75));
  $('nav-all').addEventListener('click', () => {
    ocultarNota();
    stage.volar(VISTAS[E.vista](), 900);
  });
  // el botón y la página siguen a la hora de la maqueta (la portada usa `data-hora` para sus colores)
  function hora(deNoche, opciones) {
    noche.poner(deNoche, opciones);
    document.documentElement.dataset.hora = deNoche ? 'noche' : 'dia';
    botonHora(deNoche);
  }
  /** `espera`: ya se apretó, pero la maqueta cambia cuando llegue la gente. */
  function botonHora(deNoche, espera = false) {
    const b = $('nav-luz');
    b.setAttribute('aria-pressed', String(deNoche));
    b.setAttribute('aria-label', deNoche ? 'De día' : 'De noche, con las luces de las torres');
    b.dataset.tip = espera
      ? `Se hace de ${deNoche ? 'noche' : 'día'} cuando termine de moverse la gente`
      : deNoche
        ? 'De día'
        : 'De noche';
    b.classList.toggle('espera', espera);
  }
  // Mientras la gente camina (entrando a la cancha, yendo a la gradería) la hora no cambia: el pasaje
  // y la caminata juntos traban la maqueta. El botón cambia ya, late mientras espera y no se puede
  // volver a apretar hasta que la maqueta termina de cambiar.
  const luzBtn = $('nav-luz');
  let horaQueda = null; // la hora que se pidió y todavía no se puso
  const tipAlDia = () => {
    if (tipDe === luzBtn && !tip.hidden) mostrarTip(luzBtn);
  };
  luzBtn.addEventListener('click', () => {
    if (luzBtn.getAttribute('aria-disabled') === 'true') return;
    const quiere = !noche.es;
    luzBtn.setAttribute('aria-disabled', 'true');
    if (gente.andando) {
      horaQueda = quiere;
      botonHora(quiere, true);
    } else hora(quiere);
    tipAlDia();
  });
  stage.alTick(() => {
    if (horaQueda !== null && !gente.andando) {
      const h = horaQueda;
      horaQueda = null;
      hora(h);
      tipAlDia();
    } else if (horaQueda === null && !noche.cambiando && luzBtn.getAttribute('aria-disabled') === 'true') {
      luzBtn.removeAttribute('aria-disabled');
    }
    return false;
  });
  window.addEventListener('keydown', (e) => {
    if (!E.adentro || e.target.closest?.('select, dialog, input')) return;
    if (e.key === 'Escape') return ocultarNota();
    // de año en año, en el mismo mes
    const k = d.fotos.findIndex((f) => anioDe(f) === anioDe(E.foto));
    if (e.key === 'ArrowRight' && k < d.fotos.length - 1) elegirMes(mesDelAnio(anioDe(d.fotos[k + 1])));
    else if (e.key === 'ArrowLeft' && k > 0) elegirMes(mesDelAnio(anioDe(d.fotos[k - 1])));
  });
  let reacomodo = 0;
  window.addEventListener('resize', () => {
    clearTimeout(reacomodo);
    reacomodo = setTimeout(() => {
      margenes();
      stage.volar(VISTAS[E.adentro ? E.vista : 'portada'](), 0);
      if (!E.adentro) stage.girarSolo(true);
    }, 120);
  });

  // ---------- sobre los datos ----------
  const sobre = $('sobre');
  $('about-open').addEventListener('click', () => {
    dibujarAhora();
    sobre.showModal();
  });
  $('about-close').addEventListener('click', () => sobre.close());

  // ---------- achicar la tarjeta ----------
  // Queda el número y la frase; las celdas, el buscador y la tabla se esconden, así la cancha se ve
  // casi entera (para sacar una foto). Lo elegido sigue elegido, y los carteles de la cancha ocupan
  // el lugar que se libera.
  $('plegar').addEventListener('click', () => {
    const plegada = $('panel').classList.toggle('plegada');
    $('plegar').setAttribute('aria-expanded', String(!plegada));
    $('plegar').dataset.tip = plegada ? 'Agrandar la tarjeta' : 'Achicar la tarjeta';
    cerrarLista(false);
    cerrarRes();
    ocultarTip();
    margenes(); // en el teléfono la tarjeta va arriba: la cancha sube al lugar libre
    stage.pedir();
  });
  // los controles de abajo, igual: achicados queda un renglón con la hoja y el mes, y la cancha
  // baja al lugar que se libera
  $('dock-plegar').addEventListener('click', () => {
    const plegado = $('dock').classList.toggle('plegada');
    const que = plegado ? 'Agrandar los controles' : 'Achicar los controles';
    $('dock-plegar').setAttribute('aria-expanded', String(!plegado));
    $('dock-plegar').dataset.tip = que;
    $('dock-plegar-txt').textContent = plegado ? `${que}: ` : que; // y sigue lo que quedó a la vista
    ocultarTip();
    margenes();
    stage.pedir();
  });
  sobre.addEventListener('click', (e) => {
    if (e.target === sobre) sobre.close();
  });
  const ref = d.referencias;
  const sinSexo = d.sexo.reduce((a, x) => a + (x < 0 ? 1 : 0), 0);
  // meses de los años que se pueden elegir que solo están en el resumen anual
  const sinPlanilla = d.serie.filter((x) => x.f === 'resumen' && d.fotos.some((f) => anioDe(f) === anioDe(x.p))).map((x) => periodoLargo(x.p));
  // el repositorio sale de "repository" en package.json y los comentarios van a sus formularios
  // (.github/ISSUE_TEMPLATE/), con la dirección de "bugs"; lo que no esté, no se muestra
  const repo = String(pkg.repository?.url ?? pkg.repository ?? '').replace(/^git\+/, '').replace(/\.git$/, '').replace(/\/+$/, '');
  const issues = pkg.bugs?.url?.replace(/\/+$/, '');
  // GitHub y X, como íconos (los mismos de la portada), pegados a la palabra de antes
  const ICONO_GITHUB = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" /></svg>';
  const ICONO_X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.65l-5.22-6.82-5.97 6.82H1.68l7.73-8.84L1.25 2.25h6.83l4.71 6.23Zm-1.16 17.52h1.83L7.08 4.13H5.12Z" /></svg>';
  const enRepo = /^https?:\/\//.test(repo)
    ? `: el código y los datos ya armados están <span class="junto">en <a class="ico" href="${repo}" target="_blank" rel="noopener" aria-label="GitHub: ${repo.replace(/^https?:\/\/(www\.)?(github\.com\/)?/, '')}" title="GitHub">${ICONO_GITHUB}</a>.</span>`
    : '';
  const enIssues = issues
    ? ` Si encontrás un error o tenés una idea, <a href="${issues}/new/choose" target="_blank" rel="noopener">contalo en GitHub</a>: hay un formulario para comentarios y otro para errores en los datos.`
    : '';
  const comentar = enRepo || enIssues ? `<p>Es un proyecto educativo y de código abierto${enRepo || '.'}${enIssues}</p>` : '';
  // quién lo hizo: "author" en package.json, como { name, url } o como texto ("Nombre (url)"); si la
  // dirección es un perfil de X, va solo el usuario de X, con el ícono, en lugar del nombre
  const autor =
    typeof pkg.author === 'string'
      ? { name: pkg.author.replace(/\s*[<(].*$/, ''), url: pkg.author.match(/\(([^)]+)\)/)?.[1] }
      : pkg.author || {};
  const enX = autor.url?.match(/^https?:\/\/(?:www\.)?(?:x|twitter)\.com\/(\w+)/)?.[1];
  const deAutor = enX
    ? `<a class="con-ico" href="${autor.url}" target="_blank" rel="noopener" aria-label="@${enX} en X">${ICONO_X}@${enX}</a>`
    : autor.url
      ? `<a href="${autor.url}" target="_blank" rel="noopener">${autor.name}</a>`
      : `<b>${autor.name}</b>`;
  const credito = enX || autor.name ? `<p>Hecho por ${deAutor}</p>` : '';
  $('about-lede').innerHTML = `<p>Este sitio muestra, persona por persona, la planilla de salarios que la Municipalidad de Asunción publica en su portal de datos abiertos <a href="${d.meta.url}" target="_blank" rel="noopener">HESAKA</a>. Cada muñequito es una persona de la planilla, con el nombre tal como lo publica la Municipalidad; las cédulas no se muestran. El color de la piel y del pelo es al azar y no significa nada.</p>${comentar}${credito}`;
  $('about-body').innerHTML = `
<h3>Qué publica HESAKA</h3>
<table>
<tr><th>Planilla mensual</th><td>Un PDF por mes. Una fila por cada concepto pagado a cada persona (sueldo, bonificaciones, extras), con el monto, la cédula, el nombre, el vínculo, la dependencia, el cargo y el año de ingreso.</td></tr>
<tr><th>Archivo</th><td>No es otro dato: es la misma planilla mensual de los años más viejos, guardada en otra página del portal.</td></tr>
<tr><th>Resumen de salarios anual</th><td>Un PDF por año. Una fila por cédula y concepto con lo cobrado en cada uno de los doce meses. No trae nombre, dependencia, cargo ni vínculo. De los años anteriores a las planillas mensuales es lo único que hay.</td></tr>
<tr><th>Visor</th><td>La planilla del último mes publicado, con los mismos datos que la mensual, para buscar y bajar en CSV. De ahí sale la de ${periodoLargo(d.meses.at(-1))}, la más nueva que se ve acá.</td></tr>
</table>
<p>La planilla mensual y el resumen anual cuentan la misma plata de dos maneras. La mensual dice quién es cada persona y dónde trabaja; el resumen deja ver el año entero de un vistazo. Los totales de cada mes coinciden entre las dos fuentes, salvo diferencias chicas en dos meses de los más viejos.</p>
<h3>Cómo se cuenta acá</h3>
<ul>
<li>Hay planillas mensuales de ${periodoLargo(d.meses[0])} a ${periodoLargo(d.meses.at(-1))}. Al entrar se ve la última; al cambiar de año, se queda en el mismo mes. Si ese año no tiene la planilla de ese mes, pasa al mes más cercano y lo anota al lado del año.</li>
<li>Las comparaciones son siempre contra el mismo mes de otro año, para no mezclar meses distintos: quién entró y quién salió (contra el año anterior, o contra el año elegido cuando se mira “Antes y ahora”), los colores de “Antes y ahora” (contra ese año elegido) y cuántas mujeres y cuántos hombres había al principio de la serie. Si un año no tiene la planilla de ese mes, se usa el año más cercano que la tenga.</li>
<li>Debajo de los años están los doce meses del año elegido: al elegir uno, la cancha pasa a mostrar la planilla de ese mes, persona por persona.${sinPlanilla.length ? ` ${frase(sinPlanilla.join(', '))} no ${sinPlanilla.length > 1 ? 'tienen' : 'tiene'} planilla mensual publicada: sus totales salen del resumen anual y no se ${sinPlanilla.length > 1 ? 'pueden' : 'puede'} ver en la cancha.` : ''}</li>
<li>Una persona es una cédula que figura en la planilla de ese mes. Lo que “cobró” es la suma de todas sus filas del mes, en bruto: el sueldo más cada bonificación, subsidio u hora extra. La ficha de cada persona muestra de qué se compone, concepto por concepto.</li>
<li>Vínculo, dependencia y cargo son los de las filas que suman más plata para esa persona. Unas pocas personas cobran más de un sueldo a la vez, a veces con otro vínculo o en otra dependencia: cuentan una sola vez, en el grupo de lo que más plata suma, y su ficha muestra cada fila.</li>
<li>Los aumentos están en guaraníes de cada año, sin descontar la inflación.</li>
<li>En las ${fmtInt(d.meses.length)} planillas mensuales aparecen ${fmtInt(d.N)} personas distintas.</li>
</ul>
<h3>Para tener en cuenta</h3>
<ul>
<li>“Sin cargo en la planilla” quiere decir que el dato no está publicado, no que la persona no tenga funciones. Hay años en que la planilla salió con esa columna casi vacía.</li>
<li>Los PDF del portal no dejan copiar el texto: hubo que reconocer cada letra por su dibujo. Por eso se verificó el resultado contra los totales del resumen anual.</li>
<li>Los nombres de las dependencias son los de la planilla y cambiaron con los años.</li>
<li>Los comisionados vienen de otra institución, que en general les sigue pagando el sueldo: acá figura solo lo que les paga la Municipalidad, y muchos no tienen sueldo en esta planilla.</li>
<li>La planilla no dice si cada persona es mujer u hombre. La hoja “Mujeres y hombres” y las columnas M (mujeres) y H (hombres) de las otras hojas lo <b>estiman por el nombre de pila</b>: manda el primer nombre (los que terminan en -a, mujer; en -o, hombre) y una lista armada a mano para este sitio resuelve el resto (Carmen, Liz, Juan, Derlis…). Si no alcanza, ayudan el segundo nombre, cómo se reparten los demás que se llaman igual en la planilla y, al final, un “vda.” o un “de” en el apellido (Gómez de Benítez). Los nombres raros, los que en la planilla llevan mujeres y hombres (Asunción) y las pocas personas sin nombre de pila se decidieron a mano, una por una.${sinSexo ? ` ${sinSexo === 1 ? 'Queda' : 'Quedan'} “sin determinar” ${fmtInt(sinSexo)} de las ${fmtInt(d.N)} personas.` : ''} Puede fallar con una persona; sirve para mirar el conjunto.</li>
</ul>
<h3>La cancha</h3>
<p>El campo de juego del Defensores del Chaco mide ${fmtInt(ref.cancha_largo.valor)} × ${fmtInt(ref.cancha_ancho.valor)} metros (<a href="${ref.cancha_largo.url}" target="_blank" rel="noopener">${ref.cancha_largo.fuente}</a>). Las butacas de cada tribuna salen de una infografía de prensa: ${fmtInt(ref.defensores_plateas.valor)} en plateas, ${fmtInt(ref.defensores_preferencias.valor)} en preferencias, ${fmtInt(ref.defensores_graderia_norte.valor)} en la gradería norte y ${fmtInt(ref.defensores_graderia_sur.valor)} en la sur. Con los ${fmtInt(ref.defensores_vip.valor)} del VIP, que está entre la cancha y la platea y acá no se dibuja, son ${fmtInt(ref.defensores_capacidad.valor)}. Otras fuentes dan más, hasta 42.354. En la cancha va una persona por metro cuadrado, columna por columna desde un arco; si son más que los metros de la cancha, siguen de largo detrás del otro arco, alrededor de la red (adentro del arco y a un metro alrededor no se para nadie). En la gradería va una por butaca, en la bandeja alta de preferencias, la tribuna de dos bandejas frente a la platea (tiene ${fmtInt(tz.pref.n)} butacas); si no entran, siguen por la bandeja baja y después por la tribuna de al lado. El estadio es un dibujo: cada butaca mide ${fmtDec(ANCHO_BUTACA, 2)} m de ancho y cada tribuna tiene las filas que hacen falta para sus butacas. Dónde empieza cada tribuna y cuánto mide de fondo sale de la imagen satelital y del contorno del estadio en <a href="https://www.openstreetmap.org/way/259350389" target="_blank" rel="noopener">OpenStreetMap</a>, y de ahí también la manzana y el barrio de alrededor, con sus calles, casas y árboles (© colaboradores de OpenStreetMap, ODbL); los detalles son un dibujo, la cantidad de butacas no.</p>
<h3>Lo que pagó la Muni cada año</h3>
<table>
<tr><th>Año</th><th>Personas que cobraron</th><th>Total del año</th></tr>
${d.anual.map((a) => `<tr><td>${a.anio}</td><td>${fmtInt(a.n)}</td><td>Gs. ${millones(a.t)}</td></tr>`).join('')}
</table>
<p>Fuente: resumen de salarios anual.</p>`;

  // ---------- portada ----------
  // ya gira de noche desde que llegaron las medidas del estadio (al principio de main); adentro, el
  // botón de la luna/sol la cambia
  margenes();

  const entrar = $('entrar');
  entrar.classList.remove('con-avance');
  entrar.style.removeProperty('--avance');
  entrar.innerHTML = 'Entrar a la cancha <span aria-hidden="true">→</span>';
  // en el HTML va un texto que no envejece; acá, de qué mes a qué mes hay planillas
  $('intro-meses').textContent = `Planillas de ${periodoLargo(d.meses[0])} a ${periodoLargo(d.meses.at(-1))}.`;
  entrar.disabled = false;
  // el mismo mes del año anterior (quién entró y quién salió) y del primer año ("Antes y ahora"):
  // se bajan ya, mientras se mira la portada
  const antes = basesDe(d.snap[E.foto]);
  for (const p of new Set([antes.at(-1), antes[0]])) if (p) cargarMes(d, p).catch(() => {});
  entrar.addEventListener('click', () => {
    if (E.adentro) return;
    E.adentro = true;
    armado.apurar();
    $('intro').classList.add('fuera');
    setTimeout(() => {
      $('intro').hidden = true;
    }, 480);
    for (const id of ['panel', 'dock', 'nav']) $(id).hidden = false;
    stage.girarSolo(false);
    pintar({ ola: true });
    stage.volar(VISTAS.cancha(), 2400);
    // el desglose del año que se ve, para que la primera ficha ya lo traiga
    setTimeout(() => pedirDesglose(E.foto), 1500);
  });

  if (import.meta.env.DEV) window.__muni = { d, E, stage, gente, est, pintar, VISTAS, noche, armado };
}

main();
