// La gente: un solo InstancedMesh de muñequitos de cajas. La camiseta es el color de la instancia
// (lo que cuenta el dato); la piel es al azar. El peinado sigue al sexo estimado por el nombre, y
// las canas y la pelada, a los años desde el ingreso: son pistas, no datos (ver peinar()).
// Cada persona guarda de dónde viene y adónde va, y los movimientos se calculan acá, en la CPU,
// solo mientras dura el viaje.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { azar } from '../lib/layout.js';

const PIEL = ['#f3cba8', '#e8b88f', '#d9a074', '#c58a5c', '#a9714a', '#8b5837'];
const PELO = ['#1b1818', '#241c18', '#34251b', '#4f3623', '#6d4a2e'];
const CANAS = ['#8d8881', '#b3aea6', '#d8d4cc'];

// peinados: el número que lee el shader
const CORTO = 0;
const RAPADO = 1;
const PELADO = 2;
const LARGO = 3;
const MELENA = 4;
const COLA = 5;
const RODETE = 6;
const CAMPOS = 5;
const CALVO = 25; // años desde el ingreso: antes de eso, nadie pelado

function caja(w, h, d, x, y, z, pintura) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  g.setAttribute('aPaint', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(pintura), 1));
  return g;
}

/**
 * Parado en y = 0, mirando a +z. Pintura: 0 camiseta, 1 piel, 2 pantalón, 3 pelo de arriba,
 * y las piezas que solo usan algunos peinados: 4 los costados, 5 la espalda, 6 la cola, 7 el rodete,
 * 8 el flequillo, 9 los mechones que caen sobre el pecho (sin ellos, de frente el pelo largo
 * queda escondido detrás de los hombros) y 10 el escalón de arriba de la coronilla.
 */
export function figura() {
  return mergeGeometries([
    // de juguete (cabeza grande, piernas cortas) pero con el ancho de una persona: 0,52 m de
    // hombro a hombro, brazos pegados al cuerpo. Así entra en una butaca y en su metro cuadrado.
    caja(0.17, 0.66, 0.22, -0.095, 0.33, 0, 2),
    caja(0.17, 0.66, 0.22, 0.095, 0.33, 0, 2),
    caja(0.38, 0.6, 0.28, 0, 0.96, 0, 0),
    caja(0.07, 0.22, 0.22, -0.225, 1.15, 0, 0),
    caja(0.07, 0.22, 0.22, 0.225, 1.15, 0, 0),
    caja(0.06, 0.34, 0.16, -0.22, 0.87, 0, 1),
    caja(0.06, 0.34, 0.16, 0.22, 0.87, 0, 1),
    caja(0.14, 0.12, 0.14, 0, 1.31, 0, 1), // cuello: sin él, el pelo que pasa del mentón choca con los hombros
    caja(0.32, 0.3, 0.3, 0, 1.51, 0, 1),
    caja(0.36, 0.13, 0.34, 0, 1.7, -0.01, 3),
    // pelo de mujer: un bloque que envuelve la cabeza, con la cara metida adentro
    caja(0.06, 0.5, 0.38, -0.19, 1.51, -0.01, 4),
    caja(0.06, 0.5, 0.38, 0.19, 1.51, -0.01, 4),
    caja(0.42, 0.71, 0.05, 0, 1.405, -0.185, 5),
    caja(0.1, 0.26, 0.08, 0, 1.53, -0.26, 6),
    caja(0.15, 0.14, 0.12, 0, 1.73, -0.25, 7),
    // flequillo con raya al costado: dos mechones de distinto largo
    caja(0.14, 0.09, 0.03, -0.085, 1.615, 0.165, 8),
    caja(0.12, 0.07, 0.03, 0.08, 1.625, 0.165, 8),
    caja(0.08, 0.26, 0.05, -0.14, 1.17, 0.155, 9),
    caja(0.08, 0.26, 0.05, 0.14, 1.17, 0.155, 9),
    caja(0.3, 0.04, 0.26, 0, 1.81, -0.02, 10),
  ]);
}

/**
 * El muñeco de lejos, cuando cada uno ocupa pocos píxeles: siete cajas en vez de veinte (piernas,
 * torso con los brazos, cabeza con el cuello, el pelo de arriba y, para el pelo largo, los costados y
 * la espalda), con las mismas pinturas, así el shader lo peina y lo pinta igual. Ver detalle().
 */
export function figuraLejos() {
  return mergeGeometries([
    caja(0.36, 0.66, 0.22, 0, 0.33, 0, 2),
    caja(0.52, 0.6, 0.28, 0, 0.96, 0, 0),
    caja(0.32, 0.42, 0.3, 0, 1.45, 0, 1),
    caja(0.36, 0.13, 0.34, 0, 1.7, -0.01, 3),
    caja(0.06, 0.5, 0.38, -0.19, 1.51, -0.01, 4),
    caja(0.06, 0.5, 0.38, 0.19, 1.51, -0.01, 4),
    caja(0.42, 0.71, 0.05, 0, 1.405, -0.185, 5),
  ]);
}

/**
 * Lo que cada peinado hace con las piezas de pelo, dentro del vertex shader: las que no usa se
 * achican hasta un punto adentro de la cabeza, y el pelo de arriba se afina (rapado) o baja a
 * una corona alrededor de la nuca (pelado). Lo usan el material y el de las sombras.
 */
const PEINAR = /* glsl */ `
{
  float st = aStyle;
  bool oculta = false;
  if (aPaint > 3.5) {
    bool largo = abs(st - 3.0) < 0.5;
    bool melena = abs(st - 4.0) < 0.5;
    if (aPaint < 5.5 || aPaint > 9.5) oculta = !(largo || melena);
    else if (aPaint < 6.5) oculta = abs(st - 5.0) > 0.5;
    else if (aPaint < 7.5) oculta = abs(st - 6.0) > 0.5;
    else if (aPaint < 8.5) oculta = st < 2.5;
    else oculta = !largo;
    if (melena && transformed.y < 1.3) transformed.y = 1.36; // melena: hasta el mentón, con el cuello a la vista
  } else if (aPaint > 2.5) {
    bool arriba = transformed.y > 1.7;
    bool frente = transformed.z > 0.0;
    if (st > 2.5) {
      // mujeres: más volumen arriba
      transformed.x *= 1.22;
      transformed.y = arriba ? 1.79 : 1.635;
      transformed.z = frente ? 0.18 : -0.21;
    } else if (abs(st - 1.0) < 0.5) {
      transformed.y = arriba ? 1.69 : 1.64;
      transformed.x *= 0.93;
      transformed.z = frente ? 0.155 : -0.165;
    } else if (abs(st - 2.0) < 0.5) {
      transformed.y = arriba ? 1.6 : 1.5;
      transformed.x *= 0.95;
      transformed.z = frente ? 0.05 : -0.175;
    }
  }
  if (oculta) transformed = vec3(0.0, 1.55, 0.0);
}`;

/**
 * Peinado y color de pelo de cada persona. Las mujeres (según el nombre) van con pelo largo,
 * melena, cola o rodete; los hombres, corto o rapado. Con los años desde el ingreso crecen las
 * chances de canas (para todos) y, desde los CALVO años, de pelada (para los hombres, siempre con
 * canas): la planilla no trae la edad, y la antigüedad es lo más parecido que hay.
 */
function peinar(N, { sexo, ingreso }) {
  const estilo = new Float32Array(N);
  const pelo = new Float32Array(N * 3);
  const c = new THREE.Color();
  let hoy = 0;
  for (let i = 0; i < N; i++) hoy = Math.max(hoy, ingreso?.[i] || 0);
  for (let i = 0; i < N; i++) {
    const anios = ingreso?.[i] ? hoy - ingreso[i] : -1;
    const sx = sexo ? sexo[i] : -1;
    const canas = anios < 0 ? 0.06 : Math.min(0.8, Math.max(0, (anios - 12) / 24));
    // pelados, solo los de más antigüedad (25 años o más): si no, un pelado recién entrado confunde
    const pelada = anios < CALVO ? 0 : Math.min(0.5, 0.15 + (anios - CALVO) / 40);
    const r = azar(i, 17);
    if (sx === 0) estilo[i] = r < 0.4 ? LARGO : r < 0.65 ? MELENA : r < 0.85 ? COLA : RODETE;
    else if (sx === 1 && azar(i, 16) < pelada) estilo[i] = PELADO;
    else estilo[i] = r < 0.25 ? RAPADO : CORTO;
    // el camino es pelo de cualquier color, después canas y recién después pelado: todo pelado tiene canas
    if (estilo[i] === PELADO || azar(i, 14) < canas) {
      // más años, canas más claras
      const k = Math.min(CANAS.length - 1, Math.floor(azar(i, 15) * 1.5 + Math.max(0, anios - 20) / 10));
      c.set(CANAS[k]);
    } else c.set(PELO[Math.floor(azar(i, 12) * PELO.length)]);
    c.toArray(pelo, i * 3);
  }
  return { estilo, pelo };
}

/**
 * La cara: dos puntos por ojos y una boca recta, pintados en el frente de la cabeza (sin piezas de
 * más). De lejos se borra: una cabeza de pocos pixeles con puntos adentro solo parpadea.
 */
const CARA_VERT = /* glsl */ `
// el frente de la cabeza: la única cara de piel que mira hacia adelante tan afuera (el cuello y
// los brazos quedan más atrás); los cuatro vértices tienen que dar lo mismo
vCaraEs = aPaint > 0.5 && aPaint < 1.5 && normal.z > 0.5 && position.z > 0.12 ? 1.0 : 0.0;
vCara = vec2(position.x, position.y - 1.51); // desde el medio de la cabeza`;
const CARA_FRAG = /* glsl */ `
if (vCaraEs > 0.5) {
  vec2 p = vCara;
  float px = max(fwidth(p.x), fwidth(p.y)); // metros por pixel
  float ver = 1.0 - smoothstep(0.012, 0.03, px);
  vec3 c = diffuseColor.rgb;
  float grueso = max(0.004, 0.6 * px); // que no quede más fina que un pixel
  float boca = (1.0 - smoothstep(grueso - px, grueso + px, abs(p.y + 0.078))) * (1.0 - smoothstep(0.03 - px, 0.03 + px, abs(p.x)));
  c = mix(c, vec3(0.16, 0.035, 0.03), boca);
  float ojo = 1.0 - smoothstep(-px, px, length(vec2(abs(p.x) - 0.064, p.y - 0.012) * vec2(1.0, 0.8)) - 0.016);
  c = mix(c, vec3(0.02, 0.015, 0.013), ojo);
  diffuseColor.rgb = mix(diffuseColor.rgb, c, ver);
}`;

/**
 * El material de los muñequitos: camiseta del color de la instancia, piel y pelo de cada persona,
 * y el gris para los que no son del grupo resaltado (uHi). Lo usan la cancha y el retrato.
 */
export function materialFigura(uHi = { value: -1 }, uDim = { value: new THREE.Color('#b4b8bf') }) {
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uHi = uHi;
    sh.uniforms.uDim = uDim;
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float aPaint;
attribute vec3 aSkin;
attribute vec3 aHair;
attribute float aGroup;
attribute float aStyle;
uniform float uHi;
uniform vec3 uDim;
varying vec2 vCara;
varying float vCaraEs;`,
      )
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${PEINAR}`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>\n${CARA_VERT}`)
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
{
  vec3 c = vColor.rgb;
  if (aPaint > 2.5) c = aHair;
  else if (aPaint > 1.5) c = vec3(0.045, 0.05, 0.075);
  else if (aPaint > 0.5) c = aSkin;
  if (uHi > -0.5 && abs(aGroup - uHi) > 0.5) c = mix(c, uDim, 0.9);
  vColor.rgb = c;
}`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCara;\nvarying float vCaraEs;')
      .replace('#include <color_fragment>', `#include <color_fragment>\n${CARA_FRAG}`);
  };
  return mat;
}

/**
 * La capa del muñeco de las sombras: la ven solo las cámaras de las sombras (el sol y las luces de
 * las torres), no la de la maqueta.
 */
export const SOMBRA_GENTE = 2;

/**
 * El muñeco con el que la gente hace sombra: tres cajas (piernas, torso con los brazos, cabeza con
 * el pelo) en vez de veinte. En el mapa de sombras un punto mide unos 10 cm, así que el detalle no
 * se nota, y de noche cada muñequito se dibuja una vez por cada luz que hace sombra.
 */
function figuraSombra() {
  return mergeGeometries([
    new THREE.BoxGeometry(0.36, 0.66, 0.22).translate(0, 0.33, 0),
    new THREE.BoxGeometry(0.52, 0.6, 0.28).translate(0, 0.96, 0),
    new THREE.BoxGeometry(0.36, 0.56, 0.34).translate(0, 1.56, -0.01),
  ]);
}

const suave = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/**
 * `sombraAparte`: las sombras salen de figuraSombra(). Con VSM (Safari) no sirve: ahí three.js
 * dibuja en el mapa de sombras también lo que solo las recibe, o sea el muñeco entero igual.
 */
export function createPeople(scene, N, { tuneles, sombras = true, sombraAparte = true, quieto = false, personas = {} }) {
  const geo = figura();
  const piel = new Float32Array(N * 3);
  const { estilo, pelo } = peinar(N, personas);
  const grupo = new Float32Array(N).fill(-1);
  const talla = new Float32Array(N);
  const c = new THREE.Color();
  for (let i = 0; i < N; i++) {
    c.set(PIEL[Math.floor(azar(i, 11) * PIEL.length)]).toArray(piel, i * 3);
    talla[i] = 0.93 + azar(i, 13) * 0.14;
  }
  // Se dibujan solo los que están en la maqueta (o llegando, o yéndose), juntos al principio del
  // InstancedMesh: la planilla de un mes trae unos 7.500 de los casi 11.000 que pasaron por todas,
  // y en la portada no hay nadie. Así que lo que lee el shader va por lugar, no por persona:
  // `ranura[i]` es el lugar de la persona i, o -1 si no se dibuja (ver acomodar()).
  const gPiel = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
  const gPelo = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
  const gEstilo = new THREE.InstancedBufferAttribute(new Float32Array(N), 1);
  const gGrupo = new THREE.InstancedBufferAttribute(new Float32Array(N), 1);
  geo.setAttribute('aSkin', gPiel);
  geo.setAttribute('aHair', gPelo);
  geo.setAttribute('aStyle', gEstilo);
  geo.setAttribute('aGroup', gGrupo);
  // de lejos, el mismo muñequito con menos cajas, con los mismos datos de cada uno
  const geoLejos = figuraLejos();
  for (const [k, a] of [['aSkin', gPiel], ['aHair', gPelo], ['aStyle', gEstilo], ['aGroup', gGrupo]]) geoLejos.setAttribute(k, a);

  const uHi = { value: -1 };
  const uDim = { value: new THREE.Color('#b4b8bf') }; // gris medio: sobre él resaltan tanto el blanco como los colores
  const mat = materialFigura(uHi, uDim);

  // las sombras también tienen que saber qué piezas de pelo no van
  const sombra = new THREE.MeshDepthMaterial();
  sombra.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPaint;\nattribute float aStyle;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${PEINAR}`);
  };

  const mesh = new THREE.InstancedMesh(geo, mat, N);
  mesh.customDepthMaterial = sombra;
  mesh.frustumCulled = false;
  mesh.castShadow = sombras && !sombraAparte;
  mesh.receiveShadow = sombras;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3).fill(1), 3);
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  scene.add(mesh);

  // el muñeco de las sombras: en el mismo lugar que cada muñequito (comparten las matrices)
  let sombraDe = null;
  if (sombras && sombraAparte) {
    sombraDe = new THREE.InstancedMesh(figuraSombra(), new THREE.MeshBasicMaterial(), N);
    sombraDe.instanceMatrix = mesh.instanceMatrix;
    sombraDe.layers.set(SOMBRA_GENTE);
    sombraDe.castShadow = true;
    sombraDe.frustumCulled = false;
    scene.add(sombraDe);
  }

  // estado, por persona: actual, de dónde y adónde (x, y, z, giro, escala) + color
  const cur = new Float32Array(N * CAMPOS);
  const de = new Float32Array(N * CAMPOS);
  const a = new Float32Array(N * CAMPOS);
  const col = new Float32Array(N * 3).fill(1);
  const colDe = new Float32Array(N * 3).fill(1);
  const colA = new Float32Array(N * 3).fill(1);
  const espera = new Float32Array(N);
  const dura = new Float32Array(N);
  const salto = new Float32Array(N);
  // y por lugar en el InstancedMesh
  const ranura = new Int32Array(N).fill(-1);
  let enUso = 0;
  const M = mesh.instanceMatrix.array;
  const C = mesh.instanceColor.array;
  M.fill(0);
  let t0 = 0;
  let fin = 0;
  let andando = false;
  let pendiente = false;
  acomodar(() => false); // al principio no hay nadie

  /** Que la placa de video reciba lo que hay en los lugares en uso (lo de después no se dibuja). */
  function subir(attr, ancho) {
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, Math.max(1, enUso) * ancho);
    attr.needsUpdate = true;
  }

  /**
   * Junta al principio, en el orden de la planilla, a los que `usa(i)` dice que se ven, y copia lo
   * de cada uno a su lugar. Se llama al mandar a todos a otro lado y cuando terminan de llegar.
   */
  function acomodar(usa) {
    enUso = 0;
    for (let i = 0; i < N; i++) {
      if (!usa(i)) {
        ranura[i] = -1;
        continue;
      }
      const k = enUso++;
      ranura[i] = k;
      gPiel.array.set(piel.subarray(i * 3, i * 3 + 3), k * 3);
      gPelo.array.set(pelo.subarray(i * 3, i * 3 + 3), k * 3);
      gEstilo.array[k] = estilo[i];
      gGrupo.array[k] = grupo[i];
      C.set(col.subarray(i * 3, i * 3 + 3), k * 3);
      const o = i * CAMPOS;
      escribir(i, cur[o], cur[o + 1], cur[o + 2], cur[o + 3], cur[o + 4]);
    }
    for (const m of [mesh, sombraDe]) {
      if (!m) continue;
      m.count = enUso;
      m.visible = enUso > 0;
    }
    subir(gPiel, 3);
    subir(gPelo, 3);
    subir(gEstilo, 1);
    subir(gGrupo, 1);
    subir(mesh.instanceMatrix, 16);
    subir(mesh.instanceColor, 3);
  }

  function escribir(i, x, y, z, giro, esc) {
    if (ranura[i] < 0) return;
    const o = ranura[i] * 16;
    const e = esc * talla[i];
    const cs = Math.cos(giro) * e;
    const sn = Math.sin(giro) * e;
    M[o] = cs;
    M[o + 2] = -sn;
    M[o + 5] = e;
    M[o + 8] = sn;
    M[o + 10] = cs;
    M[o + 12] = x;
    M[o + 13] = y;
    M[o + 14] = z;
    M[o + 15] = 1;
  }

  /**
   * Manda a todos a su nuevo lugar. T trae 5 números por persona; escala 0 = no está.
   * `ola`: segundos de espera por persona (si no, un desorden corto). `modo` dice cómo entran
   * y salen los que cambian: por el túnel ('cancha') o apareciendo en su butaca ('graderia').
   */
  function irA(T, colores, grupos, { modo = 'cancha', ola = null, ya = false } = {}) {
    for (let i = 0; i < N; i++) {
      const o = i * CAMPOS;
      const estaba = cur[o + 4] > 0.01;
      const estara = T[o + 4] > 0.01;
      grupo[i] = grupos[i];
      colDe[i * 3] = col[i * 3];
      colDe[i * 3 + 1] = col[i * 3 + 1];
      colDe[i * 3 + 2] = col[i * 3 + 2];
      colA.set(estara ? colores.subarray(i * 3, i * 3 + 3) : colDe.subarray(i * 3, i * 3 + 3), i * 3);
      for (let k = 0; k < CAMPOS; k++) {
        de[o + k] = cur[o + k];
        a[o + k] = T[o + k];
      }
      if (!estaba && !estara) {
        dura[i] = 0;
        continue;
      }
      if (!estaba) {
        // entra
        colDe.set(colA.subarray(i * 3, i * 3 + 3), i * 3);
        if (modo === 'cancha') {
          const t = tuneles[T[o + 2] < 0 ? 0 : 1];
          de[o] = t[0] + (azar(i, 21) - 0.5) * 30;
          de[o + 1] = 0.02;
          de[o + 2] = t[1];
        } else {
          de[o] = T[o];
          de[o + 1] = T[o + 1];
          de[o + 2] = T[o + 2];
        }
        de[o + 3] = T[o + 3];
        de[o + 4] = 0;
      } else if (!estara) {
        // sale
        if (modo === 'cancha' && cur[o + 1] < 0.5) {
          const t = tuneles[cur[o + 2] < 0 ? 0 : 1];
          a[o] = t[0] + (azar(i, 22) - 0.5) * 30;
          a[o + 1] = 0.02;
          a[o + 2] = t[1];
        } else {
          a[o] = cur[o];
          a[o + 1] = cur[o + 1];
          a[o + 2] = cur[o + 2];
        }
        a[o + 3] = cur[o + 3];
        a[o + 4] = 0;
      }
      const dist = Math.hypot(a[o] - de[o], a[o + 2] - de[o + 2], a[o + 1] - de[o + 1]);
      espera[i] = ola ? ola[i] : azar(i, 23) * 0.5;
      dura[i] = Math.min(1.7, 0.7 + dist * 0.009) * (0.85 + azar(i, 24) * 0.3);
      salto[i] = dist < 0.3 ? 0 : Math.min(2.2, 0.35 + dist * 0.03);
    }
    // se dibujan los que están o van a estar: los que se van, hasta que terminen de irse
    acomodar((i) => cur[i * CAMPOS + 4] > 0.01 || a[i * CAMPOS + 4] > 0.01);
    pendiente = true;
    if (ya || quieto) {
      for (let i = 0; i < N; i++) {
        espera[i] = 0;
        dura[i] = dura[i] ? 1e-4 : 0;
      }
    }
  }

  /** Avanza el movimiento. Devuelve true mientras alguien se mueva. */
  function tick(ahora) {
    if (pendiente) {
      pendiente = false;
      andando = true;
      t0 = ahora;
      fin = 0;
      for (let i = 0; i < N; i++) if (dura[i]) fin = Math.max(fin, espera[i] + dura[i]);
    }
    if (!andando) return false;
    const seg = (ahora - t0) / 1000;
    const ultimo = seg >= fin;
    for (let i = 0; i < N; i++) {
      if (!dura[i]) continue;
      const o = i * CAMPOS;
      let t = (seg - espera[i]) / dura[i];
      t = t < 0 ? 0 : t > 1 || ultimo ? 1 : t;
      const e = suave(t);
      const x = de[o] + (a[o] - de[o]) * e;
      const z = de[o + 2] + (a[o + 2] - de[o + 2]) * e;
      const pasos = Math.max(1, Math.round(dura[i] * 2.2));
      const y = de[o + 1] + (a[o + 1] - de[o + 1]) * e + Math.abs(Math.sin(Math.PI * t * pasos)) * salto[i] * (1 - t * 0.5);
      let dg = a[o + 3] - de[o + 3];
      dg = Math.atan2(Math.sin(dg), Math.cos(dg));
      const giro = de[o + 3] + dg * e;
      // crecer al entrar y achicarse al salir, rápido, en una punta del viaje
      let esc;
      if (de[o + 4] < 0.01) esc = a[o + 4] * Math.min(1, t * 5);
      else if (a[o + 4] < 0.01) esc = de[o + 4] * Math.min(1, (1 - t) * 5);
      else esc = de[o + 4] + (a[o + 4] - de[o + 4]) * e;
      cur[o] = x;
      cur[o + 1] = t === 1 ? a[o + 1] : y;
      cur[o + 2] = z;
      cur[o + 3] = giro;
      cur[o + 4] = esc;
      escribir(i, x, cur[o + 1], z, giro, esc);
      const k = Math.min(1, t * 2.5);
      for (let j = i * 3; j < i * 3 + 3; j++) col[j] = colDe[j] + (colA[j] - colDe[j]) * k;
      if (ranura[i] >= 0) C.set(col.subarray(i * 3, i * 3 + 3), ranura[i] * 3);
      if (t === 1) dura[i] = 0;
    }
    if (ultimo) {
      andando = false;
      acomodar((i) => cur[i * CAMPOS + 4] > 0.01); // los que se fueron dejan de dibujarse
    } else {
      subir(mesh.instanceMatrix, 16);
      subir(mesh.instanceColor, 3);
    }
    return true;
  }

  /** La persona que toca el rayo (la más cercana a la cámara), o -1. */
  function tocar(origen, dir) {
    let mejor = -1;
    let mejorT = Infinity;
    for (let i = 0; i < N; i++) {
      const o = i * CAMPOS;
      const e = cur[o + 4];
      if (e < 0.5) continue;
      if (uHi.value > -0.5 && grupo[i] !== uHi.value) continue;
      // dos esferas por muñeco: el torso con la cabeza, y las piernas
      for (let parte = 0; parte < 2; parte++) {
        const alto = parte ? 0.42 : 1.22;
        const radio = parte ? 0.3 : 0.4;
        const vx = cur[o] - origen.x;
        const vy = cur[o + 1] + alto * e - origen.y;
        const vz = cur[o + 2] - origen.z;
        const t = vx * dir.x + vy * dir.y + vz * dir.z;
        if (t <= 0 || t >= mejorT) continue;
        const d2 = vx * vx + vy * vy + vz * vz - t * t;
        if (d2 < radio * radio * e * e) {
          mejor = i;
          mejorT = t;
        }
      }
    }
    return mejor;
  }

  return {
    mesh,
    irA,
    tick,
    tocar,
    /** De cerca, el muñeco entero; de lejos, el de pocas cajas (ver main.js). */
    detalle(cerca) {
      mesh.geometry = cerca ? geo : geoLejos;
    },
    /** Si la gente hace sombra (la calidad mínima se la saca). */
    sombras(si) {
      if (sombraDe) sombraDe.castShadow = si;
      else if (!si) mesh.castShadow = false;
    },
    /** Lo que hace falta para dibujar a esa persona sola: piel, pelo, peinado y la camiseta de ahora. */
    retrato(i) {
      return {
        piel: piel.slice(i * 3, i * 3 + 3),
        pelo: pelo.slice(i * 3, i * 3 + 3),
        estilo: estilo[i],
        remera: colA.slice(i * 3, i * 3 + 3),
      };
    },
    resaltar(k) {
      uHi.value = k;
    },
    lugar(i, out) {
      const o = i * CAMPOS;
      return out.set(cur[o], cur[o + 1] + 1.9 * cur[o + 4], cur[o + 2]);
    },
    get andando() {
      return andando || pendiente;
    },
  };
}
