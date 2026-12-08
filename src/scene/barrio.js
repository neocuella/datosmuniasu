// El barrio alrededor del estadio (Sajonia), como maqueta de papel: casas bajas, calles y árboles
// de OpenStreetMap (© colaboradores de OpenStreetMap, ODbL; ver scripts/build_barrio.py).
//
// Pensado para que no cueste: se carga después del estadio, todas las casas son una sola malla, las
// calles otra y los árboles una malla instanciada; nada del barrio hace sombra, y en vez de niebla
// cada material se va fundiendo con el fondo según lo lejos que esté del medio de la cancha.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** El color del fondo: todo el barrio termina en él, sin borde. */
export const FONDO = '#ebe6db';

const SUELO = '#e4ded0';
const CALLE = '#d3cbbb';
const PARED = '#f6f3ec';
const TECHO = '#f1eee7'; // las losas planas, de hormigón claro
// las tejas de barro, como las de las casas de Asunción: anaranjadas, cada casa un poco distinta
const TEJAS = ['#d98d66', '#cf825c', '#df9b76', '#c97a53', '#e3a782'];

/**
 * Los techos de teja: a dos aguas o a cuatro, sobre el rectángulo que mejor abraza la planta, con un
 * poco de alero. Solo en las casas cuya planta es casi un rectángulo y no son galpones ni edificios
 * altos: las demás (en L, raras, grandes) quedan con losa plana, como se ven en la foto satelital.
 */
const TEJADO = {
  rectangulo: 0.85, // planta / rectángulo que la abraza: desde acá es casi un rectángulo
  maxArea: 600, // m²: más grande es un galpón o un colegio
  maxAlto: 8, // m: más alto es un edificio
  pendiente: Math.tan((24 * Math.PI) / 180),
  maxCumbrera: 3.2, // m: lo más alto que sube el techo sobre las paredes
  alero: 0.35, // m
  cuatroAguas: 0.55, // de las casas con teja, cuántas a cuatro aguas (el resto, a dos)
  losa: 0.12, // de las casas rectangulares, cuántas igual tienen losa plana
};

/** El rectángulo de menor área que contiene la planta: centro, ejes y medidas (a ≥ b). */
function rectangulo(p) {
  let mejor = null;
  for (let j = 0; j < p.length; j++) {
    const a = p[j];
    const b = p[(j + 1) % p.length];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l < 1e-6) continue;
    const ux = (b.x - a.x) / l;
    const uz = (b.y - a.y) / l;
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (const q of p) {
      const u = q.x * ux + q.y * uz;
      const v = -q.x * uz + q.y * ux;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (!mejor || area < mejor.area) mejor = { area, ux, uz, u0, u1, v0, v1 };
  }
  const { ux, uz, u0, u1, v0, v1 } = mejor;
  const cu = (u0 + u1) / 2;
  const cv = (v0 + v1) / 2;
  let r = { cx: cu * ux - cv * uz, cz: cu * uz + cv * ux, ux, uz, a: u1 - u0, b: v1 - v0, area: mejor.area };
  // que `u` vaya a lo largo de la casa
  if (r.b > r.a) r = { ...r, ux: -uz, uz: ux, a: r.b, b: r.a };
  return r;
}
const VERDES = ['#b6cb98', '#a9c18c', '#c1d3a5'];

const CERCA = 150; // hasta acá se ve todo
const LEJOS = 400; // y acá ya es fondo
const Y_SUELO = -0.4; // un cordón más abajo que la resma del estadio
const Y_CALLE = -0.3;

/** Un número entre 0 y 1 que depende solo de i: el mismo barrio en cada visita. */
function azar(i, k) {
  const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Al cargar, las casas, sus ventanas y los árboles caen del cielo, de a una y de adentro para afuera
 * (ver armado.js): cada una empieza a caer `retraso` segundos después que el barrio, desde `alto`
 * metros, y tarda `dura`. El piso y las calles aparecen de a poco, antes.
 */
const CAIDA = { alto: 22, dura: 0.55, desde: 110, vel: 230, azar: 0.35 };
let ultima = 0; // la que cae última
const retraso = (x, z, i) => {
  const d = Math.max(0, (Math.hypot(x, z) - CAIDA.desde) / CAIDA.vel) + azar(i, 9) * CAIDA.azar;
  ultima = Math.max(ultima, d);
  return d;
};

const CAER = `
  #ifdef CAE
    float kc = (uReloj - aCae) / ${CAIDA.dura.toFixed(3)};
    float dy = 0.0;
    if (kc < 0.0) transformed = vec3(0.0); // todavía no: un punto, no se dibuja
    else if (kc < 0.72) dy = ${CAIDA.alto.toFixed(1)} * (1.0 - kc * kc / 0.5184);
    else if (kc < 1.0) dy = 0.5 * sin(3.14159 * (kc - 0.72) / 0.28); // un saltito al llegar
    #ifdef USE_INSTANCING
      dy /= length(instanceMatrix[1].xyz); // los árboles están escalados
    #endif
    transformed.y += dy;
  #endif`;

const SIN_TORRES = THREE.ShaderChunk.lights_fragment_begin.replace('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0');
if (SIN_TORRES === THREE.ShaderChunk.lights_fragment_begin) console.warn('barrio: no se pudieron sacar las luces de las torres');

/**
 * Lambert que se funde con el fondo con la distancia, en el mismo espacio de color que el fondo.
 * `cae`: la geometría trae `aCae` (ver CAIDA); si no, aparece con `fundido.ver`.
 */
function material(opciones, fundido, cae = false, ventana = false) {
  const m = new THREE.MeshLambertMaterial(opciones);
  m.defines = {};
  if (cae) m.defines.CAE = '';
  if (ventana) m.defines.VENTANA = '';
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFondo = fundido.color;
    sh.uniforms.uCerca = fundido.cerca;
    sh.uniforms.uLejos = fundido.lejos;
    sh.uniforms.uReloj = fundido.reloj;
    sh.uniforms.uVer = fundido.ver;
    sh.uniforms.uPrendidas = fundido.prendidas;
    conFaroles(sh, fundido);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vPiso;\nuniform float uReloj;\nattribute float aCae;\n#ifdef VENTANA\nuniform float uPrendidas;\nattribute float aPrende;\nvarying float vLuz;\n#endif',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>${CAER}
        #ifdef VENTANA
          vLuz = step(aPrende, uPrendidas); // cada casa prende la luz cuando le toca
        #endif`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 piso = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          piso = instanceMatrix * piso;
        #endif
        vPiso = (modelMatrix * piso).xz;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vPiso;\nuniform vec3 uFondo;\nuniform float uCerca;\nuniform float uLejos;\nuniform float uVer;\n#ifdef VENTANA\nvarying float vLuz;\n#endif',
      )
      // las luces de las torres (y las de relleno) son para adentro del estadio: el barrio no recibe
      // sombras, así que sin esto lo alumbrarían a través de las tribunas, en manchones con la forma del cono
      .replace('#include <lights_fragment_begin>', SIN_TORRES)
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        #ifdef VENTANA
          totalEmissiveRadiance *= vLuz;
        #endif`,
      )
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uFondo, smoothstep(uCerca, uLejos, length(vPiso)));
        #ifndef CAE
          gl_FragColor.rgb = mix(uFondo, gl_FragColor.rgb, uVer);
        #endif`,
      );
  };
  return m;
}

function casas(edificios, fundido) {
  const pos = [];
  const col = [];
  const cae = [];
  const c = new THREE.Color();
  const pared = new THREE.Color(PARED);
  const techo = new THREE.Color(TECHO);
  const tejas = TEJAS.map((t) => new THREE.Color(t));
  const tinta = (n, k) => {
    for (let i = 0; i < n; i++) col.push(c.r * k, c.g * k, c.b * k);
  };
  // un triángulo del techo, dado vuelta si hace falta para que mire hacia afuera de `adentro`
  const A = new THREE.Vector3();
  const B = new THREE.Vector3();
  const C = new THREE.Vector3();
  const n = new THREE.Vector3();
  const m = new THREE.Vector3();
  const tri = (p, q, r, adentro) => {
    A.set(...p);
    B.set(...q);
    C.set(...r);
    n.subVectors(B, A).cross(m.subVectors(C, A));
    m.copy(A).add(B).add(C).divideScalar(3).sub(adentro);
    if (n.dot(m) < 0) pos.push(...p, ...r, ...q);
    else pos.push(...p, ...q, ...r);
  };

  edificios.forEach((e, i) => {
    const h = e[0] / 10;
    let p = [];
    for (let j = 1; j < e.length; j += 2) p.push(new THREE.Vector2(e[j] / 10, e[j + 1] / 10));
    const antes = pos.length;
    const listo = () => {
      const d = retraso(p.reduce((a, q) => a + q.x, 0) / p.length, p.reduce((a, q) => a + q.y, 0) / p.length, i);
      for (let v = antes; v < pos.length; v += 3) cae.push(d);
    };
    // en el sentido de las agujas del reloj (mirado desde arriba, x a la derecha y z hacia abajo),
    // así las paredes miran para afuera
    if (!THREE.ShapeUtils.isClockWise(p)) p = p.reverse();
    const k = 0.95 + azar(i, 1) * 0.07;
    for (let j = 0; j < p.length; j++) {
      const a = p[j];
      const b = p[(j + 1) % p.length];
      pos.push(a.x, Y_SUELO, a.y, b.x, Y_SUELO, b.y, a.x, h, a.y);
      pos.push(b.x, Y_SUELO, b.y, b.x, h, b.y, a.x, h, a.y);
      c.copy(pared);
      tinta(6, k);
    }

    const area = Math.abs(THREE.ShapeUtils.area(p));
    const r = rectangulo(p);
    const teja =
      area / r.area >= TEJADO.rectangulo && area <= TEJADO.maxArea && h <= TEJADO.maxAlto && azar(i, 2) >= TEJADO.losa;
    if (!teja) {
      // losa plana
      const caras = THREE.ShapeUtils.triangulateShape([...p], []);
      c.copy(techo);
      for (const [x, y, z] of caras) {
        // triangulateShape las da al revés de las paredes: se dan vuelta para que miren hacia arriba
        for (const v of [p[x], p[z], p[y]]) pos.push(v.x, h, v.y);
        tinta(3, k);
      }
      return listo();
    }

    // tejas: el rectángulo con alero, la cumbrera a lo largo y, a cuatro aguas, los faldones de las puntas
    const al = TEJADO.alero;
    const a2 = r.a / 2 + al;
    const b2 = r.b / 2 + al;
    const alto = Math.min(TEJADO.maxCumbrera, (r.b / 2) * TEJADO.pendiente);
    const cuatro = azar(i, 5) < TEJADO.cuatroAguas;
    const punta = cuatro ? Math.max(0, a2 - b2) : a2; // dónde termina la cumbrera
    const P = (u, v, y) => [r.cx + u * r.ux - v * r.uz, y, r.cz + u * r.uz + v * r.ux];
    const e0 = h - 0.05; // el alero, apenas debajo del borde de la pared
    const [p1, p2, p3, p4] = [P(-a2, -b2, e0), P(a2, -b2, e0), P(a2, b2, e0), P(-a2, b2, e0)];
    const [c1, c2] = [P(-punta, 0, h + alto), P(punta, 0, h + alto)];
    const adentro = new THREE.Vector3(r.cx, h - 1, r.cz);
    c.copy(tejas[Math.floor(azar(i, 4) * tejas.length)]);
    const kt = 0.94 + azar(i, 6) * 0.1;
    // los dos faldones largos
    tri(p1, p2, c2, adentro);
    tri(p1, c2, c1, adentro);
    tri(p3, p4, c1, adentro);
    tri(p3, c1, c2, adentro);
    tinta(12, kt);
    if (cuatro) {
      // y los de las puntas
      tri(p4, p1, c1, adentro);
      tri(p2, p3, c2, adentro);
      tinta(6, kt);
    } else {
      // a dos aguas: las puntas son paredes en triángulo (del color de las paredes), sobre la pared
      const adentroH = new THREE.Vector3(r.cx, h + alto / 3, r.cz);
      const [q1, q2, q3, q4] = [P(-r.a / 2, -r.b / 2, h), P(r.a / 2, -r.b / 2, h), P(r.a / 2, r.b / 2, h), P(-r.a / 2, r.b / 2, h)];
      const [m1, m2] = [P(-r.a / 2, 0, h + alto), P(r.a / 2, 0, h + alto)];
      tri(q4, q1, m1, adentroH);
      tri(q2, q3, m2, adentroH);
      c.copy(pared);
      tinta(6, k);
    }
    listo();
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aCae', new THREE.Float32BufferAttribute(cae, 1));
  g.computeVertexNormals();
  return new THREE.Mesh(g, material({ vertexColors: true }, fundido, true));
}

/**
 * Las ventanas: rectangulitos de vidrio sobre las paredes, uno de cada tres o cuatro lugares, en cada
 * piso. Se ven siempre; de noche, además, se prenden (ver noche.js).
 */
const VENTANA = { ancho: 1.5, alto: 1.3, cada: 3.4, piso: 3.1, prendidas: 0.32, vidrio: '#aab5c0' };
/**
 * Al anochecer cada casa prende sus luces cuando le toca, y al amanecer las apaga (ver noche.js, que
 * mueve `prendidas` de 0 a 1): las de cerca del estadio primero, pero cada una a su tiempo.
 */
const prende = (x, z, i) => 0.02 + 0.55 * azar(i, 11) + 0.4 * THREE.MathUtils.clamp((Math.hypot(x, z) - 110) / 300, 0, 1);
function ventanas(edificios, fundido) {
  const pos = [];
  const cae = [];
  const cuando = [];
  const { ancho, alto, cada, piso, prendidas } = VENTANA;
  edificios.forEach((e, i) => {
    const h = e[0] / 10;
    const p = [];
    for (let j = 1; j < e.length; j += 2) p.push([e[j] / 10, e[j + 1] / 10]);
    const cx = p.reduce((a, q) => a + q[0], 0) / p.length;
    const cz = p.reduce((a, q) => a + q[1], 0) / p.length;
    const antes = pos.length;
    for (let j = 0; j < p.length; j++) {
      const [ax, az] = p[j];
      const [bx, bz] = p[(j + 1) % p.length];
      const l = Math.hypot(bx - ax, bz - az);
      const n = Math.floor(l / cada);
      if (!n) continue;
      const ux = (bx - ax) / l;
      const uz = (bz - az) / l;
      // hacia afuera de la casa, apenas despegada de la pared
      let nx = uz;
      let nz = -ux;
      if (nx * ((ax + bx) / 2 - cx) + nz * ((az + bz) / 2 - cz) < 0) [nx, nz] = [-nx, -nz];
      nx *= 0.06;
      nz *= 0.06;
      for (let y = Y_SUELO + 1.4; y + alto < h - 0.6; y += piso) {
        for (let k = 0; k < n; k++) {
          if (azar(i * 97 + j * 13 + k, Math.round(y * 7) + 5) > prendidas) continue;
          const m = (l * (k + 0.5)) / n;
          const x0 = ax + ux * (m - ancho / 2) + nx;
          const z0 = az + uz * (m - ancho / 2) + nz;
          const x1 = ax + ux * (m + ancho / 2) + nx;
          const z1 = az + uz * (m + ancho / 2) + nz;
          pos.push(x0, y, z0, x1, y, z1, x0, y + alto, z0, x1, y, z1, x1, y + alto, z1, x0, y + alto, z0);
        }
      }
    }
    const d = retraso(cx, cz, i); // con su casa
    const c = prende(cx, cz, i);
    for (let v = antes; v < pos.length; v += 3) {
      cae.push(d);
      cuando.push(c);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aCae', new THREE.Float32BufferAttribute(cae, 1));
  g.setAttribute('aPrende', new THREE.Float32BufferAttribute(cuando, 1));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, material({ color: VENTANA.vidrio, emissive: '#ffd58c', emissiveIntensity: 0, side: THREE.DoubleSide }, fundido, true, true));
  return m;
}

function calles(lista, fundido) {
  const pos = [];
  for (const cl of lista) {
    const w = cl[0] / 2;
    for (let j = 1; j + 3 < cl.length; j += 2) {
      let ax = cl[j] / 10;
      let az = cl[j + 1] / 10;
      let bx = cl[j + 2] / 10;
      let bz = cl[j + 3] / 10;
      const l = Math.hypot(bx - ax, bz - az) || 1;
      const ux = (bx - ax) / l;
      const uz = (bz - az) / l;
      // cada tramo se estira medio ancho en las puntas, para que las esquinas queden llenas
      ax -= ux * w;
      az -= uz * w;
      bx += ux * w;
      bz += uz * w;
      const nx = -uz * w;
      const nz = ux * w;
      pos.push(ax + nx, Y_CALLE, az + nz, bx + nx, Y_CALLE, bz + nz, ax - nx, Y_CALLE, az - nz);
      pos.push(bx + nx, Y_CALLE, bz + nz, bx - nx, Y_CALLE, bz - nz, ax - nx, Y_CALLE, az - nz);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  const m = new THREE.Mesh(g, material({ color: CALLE, side: THREE.DoubleSide }, fundido));
  m.receiveShadow = true;
  return m;
}

function arboles(lista, fundido) {
  const n = lista.length / 3;
  const copa = new THREE.IcosahedronGeometry(1, 0);
  const m = new THREE.InstancedMesh(copa, material({ flatShading: true }, fundido, true), n);
  const o = new THREE.Object3D();
  const c = new THREE.Color();
  const cae = new Float32Array(n);
  copa.setAttribute('aCae', new THREE.InstancedBufferAttribute(cae, 1));
  for (let i = 0; i < n; i++) {
    const r = lista[i * 3 + 2] / 10;
    cae[i] = retraso(lista[i * 3] / 10, lista[i * 3 + 1] / 10, i + 50000) + 0.15; // después que las casas
    o.position.set(lista[i * 3] / 10, r * 0.85 + 1.3, lista[i * 3 + 1] / 10);
    o.rotation.set(0, azar(i, 3) * Math.PI, 0);
    o.scale.set(r, r * 0.85, r);
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
    m.setColorAt(i, c.set(VERDES[Math.floor(azar(i, 4) * VERDES.length)]));
  }
  m.computeBoundingSphere();
  return m;
}

/**
 * El alumbrado público: un farol en cada esquina y a lo largo de cada cuadra (uno cada `cuadra`
 * metros, más o menos), con la luz anaranjada de las lámparas de sodio de Asunción: de noche, desde
 * arriba, las calles se leen como líneas naranjas entre las casas oscuras. No son luces de
 * verdad (serían cientos): cada uno es un poste con su lámpara, un brillo y una mancha de luz en el
 * piso. Los `cerca` del estadio sí traen una luz de verdad (ver noche.js), que alumbra la fachada.
 * Se prenden al anochecer, cada uno a su tiempo, con `fundido.faroles` (de 0 a 1).
 */
export const FAROL = {
  color: '#ff9c40',
  alto: 7, // m: la lámpara
  brazo: 1.6, // m: cuánto sale hacia la calle
  cuadra: 38, // m: en una cuadra de 100 m van dos, además de los de las esquinas
  minimo: 14, // m: dos faroles nunca más cerca que esto
  lejos: 470, // m: más lejos ya no se ven
  mancha: 15, // m: hasta dónde llega la luz en el piso (fuerte abajo de la lámpara, y se va apagando)
  largo: 1.15, // y estirada a lo largo de la calle, como alumbran los faroles de brazo
  ancho: 0.85, // y menos de vereda a vereda
  luz: 1.5, // cuánto alumbra: se multiplica por el color de lo que toca
  brillo: 1.1, // m: el radio del brillo alrededor de la lámpara
  fuerzaBrillo: 0.5, // y cuánto suma: apenas, que la lámpara se vea prendida sin ser una bola de luz
  cerca: 10, // cuántos, los más cercanos al estadio, traen una luz de verdad
};

/**
 * La luz de los faroles no se suma encima de todo (se vería como bolas de luz): se dibuja, vista
 * desde arriba, en un mapa (`mapa`), y cada material del barrio (y la base del estadio) la lee según
 * dónde está y la multiplica por su color, como una luz de verdad: la calle gris se pone naranja, el
 * papel blanco más todavía, las paredes que dan a la calle también y los techos altos casi nada.
 */
const MAPA = { lado: FAROL.lejos + 40, res: 1024 };
/** La luz blanca que sale por las entradas del estadio, en el piso de adelante (m). */
const BOCA = { color: '#f2f5ff', fuerza: 0.85, fondo: 6, costado: 1.8, cae: 1.0 };
const LUZ_FAROL_VERT_DEF = `
  varying vec3 vMundoF;
  varying vec3 vNormalF;`;
const LUZ_FAROL_VERT = `
  vec4 mundoF = vec4(transformed, 1.0);
  vec3 nF = objectNormal;
  #ifdef USE_INSTANCING
    mundoF = instanceMatrix * mundoF;
    nF = mat3(instanceMatrix) * nF;
  #endif
  mundoF = modelMatrix * mundoF;
  vMundoF = mundoF.xyz;
  vNormalF = normalize(mat3(modelMatrix) * nF);`;
const LUZ_FAROL_FRAG_DEF = `
  uniform sampler2D uMapaFarol;
  uniform float uLuzFarol;
  varying vec3 vMundoF;
  varying vec3 vNormalF;`;
const LUZ_FAROL_FRAG = `
  {
    // las paredes la toman un poco más afuera, del lado de la calle
    vec3 nF = normalize(vNormalF);
    vec2 xz = vMundoF.xz + nF.xz * 2.5;
    vec3 luzF = texture2D(uMapaFarol, vec2(xz.x + ${MAPA.lado.toFixed(1)}, ${MAPA.lado.toFixed(1)} - xz.y) / ${(2 * MAPA.lado).toFixed(1)}).rgb;
    float kF = nF.y < -0.2 ? 0.0 : mix(0.7, 1.0, max(nF.y, 0.0)); // lo que mira para abajo, nada
    kF *= 1.0 - smoothstep(6.0, 11.0, vMundoF.y - (${Y_SUELO.toFixed(2)})); // y más arriba de la lámpara, casi nada
    reflectedLight.directDiffuse += diffuseColor.rgb * luzF * kF * uLuzFarol;
  }`;

/** Le pone a un material Lambert la luz de los faroles (ver MAPA). */
function conFaroles(sh, fundido) {
  sh.uniforms.uMapaFarol = fundido.mapaFarol;
  sh.uniforms.uLuzFarol = { value: FAROL.luz };
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>${LUZ_FAROL_VERT_DEF}`)
    .replace('#include <project_vertex>', `#include <project_vertex>${LUZ_FAROL_VERT}`);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>${LUZ_FAROL_FRAG_DEF}`)
    .replace('#include <aomap_fragment>', `${LUZ_FAROL_FRAG}\n#include <aomap_fragment>`);
}

/** Para los materiales de afuera del barrio que también reciben la luz de los faroles (la base). */
function alumbrar(m, fundido) {
  const antes = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    antes?.call(m, sh, r);
    conFaroles(sh, fundido);
  };
  m.customProgramCacheKey = () => 'con-faroles';
  m.needsUpdate = true;
}

const FAROL_VERT = `
  attribute float aPrende;
  attribute float aCae;
  uniform float uFaroles;
  uniform float uReloj;
  uniform float uCerca;
  uniform float uLejos;
  uniform float uTam;
  varying vec2 vUv;
  varying float vLuz;
  #ifdef BASE
    uniform float uAlto;
    varying vec2 vMundo;
  #endif
  void main() {
    vUv = uv;
    vec4 c = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    vLuz = step(aPrende, uFaroles) * step(aCae + ${CAIDA.dura.toFixed(3)}, uReloj) * (1.0 - smoothstep(uCerca, uLejos, length(c.xz)));
    #ifdef CARTEL
      // de frente a la cámara, siempre
      vec4 v = viewMatrix * c;
      v.xy += position.xy * uTam;
      gl_Position = projectionMatrix * v;
    #else
      vec4 w = modelMatrix * instanceMatrix * vec4(position * uTam, 1.0);
      #ifdef BASE
        // la misma mancha, apoyada arriba de la base del estadio
        w.y = uAlto;
        vMundo = w.xz;
      #endif
      gl_Position = projectionMatrix * viewMatrix * w;
    #endif
  }`;
const FAROL_FRAG = `
  uniform vec3 uColor;
  uniform float uFuerza;
  uniform float uTam;
  varying vec2 vUv;
  varying float vLuz;
  #ifdef BASE
    uniform vec2 uEsq[4];
    uniform float uGiro;
    uniform float uRadio;
    varying vec2 vMundo;
  #endif
  void main() {
    #ifdef BASE
      // solo adentro del contorno de la base: el cuadrilátero, agrandado uRadio con puntas redondas
      float afuera = -1.0;
      float cerca = 1e9;
      for (int i = 0; i < 4; i++) {
        vec2 a = uEsq[i];
        vec2 e = uEsq[(i + 1) % 4] - a;
        vec2 n = normalize(vec2(e.y, -e.x)) * uGiro;
        afuera = max(afuera, dot(vMundo - a, n));
        float t = clamp(dot(vMundo - a, e) / dot(e, e), 0.0, 1.0);
        cerca = min(cerca, length(vMundo - a - e * t));
      }
      if (afuera > 0.0 && cerca > uRadio) discard;
    #endif
    float d = length(vUv * 2.0 - 1.0);
    #if defined( MAPA ) && defined( BOCA )
      // sale de la puerta (u = 0) y se abre sobre la vereda
      float a = pow(max(1.0 - length(vec2(vUv.x, vUv.y * 2.0 - 1.0)), 0.0), 1.7);
      gl_FragColor = vec4(uColor * a * uFuerza * vLuz, 1.0);
    #elif defined( MAPA )
      // como una lámpara a FAROL.alto metros: fuerte abajo, y se apaga de a poco con la distancia
      float h = ${FAROL.alto.toFixed(1)};
      float m = d * uTam;
      float a = pow(h * h / (h * h + m * m), 2.0) * (1.0 - smoothstep(0.6, 1.0, d));
      gl_FragColor = vec4(uColor * a * uFuerza * vLuz, 1.0);
    #else
      float a = pow(max(1.0 - d, 0.0), 2.2);
      gl_FragColor = vec4(uColor, a * uFuerza * vLuz);
    #endif
  }`;

function faroles(lista, fundido, renderer, entradas) {
  const calles = lista.map((cl) => {
    const p = [];
    for (let j = 1; j + 1 < cl.length; j += 2) p.push([cl[j] / 10, cl[j + 1] / 10]);
    return { w: cl[0] / 2, p };
  });
  // las esquinas: donde se juntan tres tramos o más
  const clave = (q) => `${q[0]},${q[1]}`;
  const grado = new Map();
  for (const { p } of calles) {
    for (let j = 0; j + 1 < p.length; j++) for (const q of [p[j], p[j + 1]]) grado.set(clave(q), (grado.get(clave(q)) || 0) + 1);
  }
  const esquina = (q) => grado.get(clave(q)) >= 3;
  const lamparas = []; // [x, z, hacia dónde mira el brazo]
  // el giro (en y) que deja el brazo, que sale hacia +x, apuntando hacia (dx, dz)
  const hacia = (dx, dz) => Math.atan2(-dz, dx);
  const poner = (x, z, ang) => {
    if (Math.hypot(x, z) > FAROL.lejos) return;
    for (const [a, b] of lamparas) if ((a - x) ** 2 + (b - z) ** 2 < FAROL.minimo ** 2) return;
    lamparas.push([x, z, ang]);
  };
  for (const { w, p } of calles) {
    const lado = w + 0.9; // en la vereda
    // en cada esquina, en la ochava
    p.forEach((q, j) => {
      if (!esquina(q)) return;
      const r = p[j + 1] ?? p[j - 1];
      const l = Math.hypot(r[0] - q[0], r[1] - q[1]) || 1;
      const ux = (r[0] - q[0]) / l;
      const uz = (r[1] - q[1]) / l;
      poner(q[0] + (ux - uz) * lado, q[1] + (uz + ux) * lado, hacia(uz - ux, -(uz + ux)));
    });
    // y a lo largo de cada cuadra, de esquina a esquina, del lado derecho
    let tramo = [p[0]];
    for (let j = 1; j < p.length; j++) {
      tramo.push(p[j]);
      if (!esquina(p[j]) && j < p.length - 1) continue;
      const largos = tramo.slice(1).map((q, k) => Math.hypot(q[0] - tramo[k][0], q[1] - tramo[k][1]));
      const L = largos.reduce((a, b) => a + b, 0);
      const n = Math.round(L / FAROL.cuadra);
      for (let k = 1; k <= n; k++) {
        let m = (L * k) / (n + 1);
        let i = 0;
        while (i < largos.length - 1 && m > largos[i]) m -= largos[i++];
        const [ax, az] = tramo[i];
        const [bx, bz] = tramo[i + 1];
        const ux = (bx - ax) / (largos[i] || 1);
        const uz = (bz - az) / (largos[i] || 1);
        poner(ax + ux * m - uz * lado, az + uz * m + ux * lado, hacia(uz, -ux));
      }
      tramo = [p[j]];
    }
  }

  const n = lamparas.length;
  const cae = new Float32Array(n);
  const prende = new Float32Array(n);
  const o = new THREE.Object3D();
  // el poste con su brazo, mirando hacia +x; la lámpara, en la punta del brazo
  const poste = mergeGeometries([
    new THREE.CylinderGeometry(0.07, 0.1, FAROL.alto + 0.3, 6).translate(0, (FAROL.alto + 0.3) / 2, 0),
    new THREE.BoxGeometry(FAROL.brazo, 0.07, 0.07).translate(FAROL.brazo / 2, FAROL.alto + 0.2, 0),
  ]);
  const lampara = new THREE.BoxGeometry(0.55, 0.14, 0.26).translate(FAROL.brazo - 0.1, FAROL.alto + 0.1, 0);
  poste.setAttribute('aCae', new THREE.InstancedBufferAttribute(cae, 1));
  lampara.setAttribute('aCae', new THREE.InstancedBufferAttribute(cae, 1));
  const postes = new THREE.InstancedMesh(poste, material({ color: '#8f9299' }, fundido, true), n);
  const cabezas = new THREE.InstancedMesh(
    lampara,
    material({ color: '#d9d4c6', emissive: FAROL.color, emissiveIntensity: 0 }, fundido, true),
    n,
  );
  // el brillo y la mancha: suman luz, sin tapar nada
  const uniformes = (tam, fuerza) => ({
    uColor: { value: new THREE.Color(FAROL.color) },
    uFuerza: { value: fuerza },
    uTam: { value: tam },
    uFaroles: fundido.faroles,
    uReloj: fundido.reloj,
    uCerca: fundido.cerca,
    uLejos: fundido.lejos,
  });
  const suma = (tam, fuerza, defines = {}, extra = {}) =>
    new THREE.ShaderMaterial({
      uniforms: { ...uniformes(tam, fuerza), ...extra },
      vertexShader: FAROL_VERT,
      fragmentShader: FAROL_FRAG,
      defines,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
  const plano = new THREE.PlaneGeometry(2, 2);
  plano.setAttribute('aCae', new THREE.InstancedBufferAttribute(cae, 1));
  plano.setAttribute('aPrende', new THREE.InstancedBufferAttribute(prende, 1));
  const brillos = new THREE.InstancedMesh(plano, suma(FAROL.brillo, FAROL.fuerzaBrillo, { CARTEL: '' }), n);
  // la mancha: el mismo plano, acostado, con los mismos datos de cada farol
  const piso = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  piso.setAttribute('aCae', plano.getAttribute('aCae'));
  piso.setAttribute('aPrende', plano.getAttribute('aPrende'));
  const manchas = new THREE.InstancedMesh(piso, suma(FAROL.mancha, 1, { MAPA: '' }), n);
  brillos.renderOrder = 8;
  manchas.material.blending = THREE.CustomBlending; // suma la luz de cada farol, sin más
  manchas.material.blendSrc = manchas.material.blendDst = THREE.OneFactor;

  const cerca = [];
  lamparas.forEach(([x, z, ang], i) => {
    cae[i] = retraso(x, z, i + 90000) + 0.1;
    // primero las de cerca del estadio, cada una a su tiempo
    prende[i] = 0.02 + 0.6 * azar(i, 21) + 0.35 * THREE.MathUtils.clamp((Math.hypot(x, z) - 110) / 300, 0, 1);
    o.position.set(x, Y_SUELO, z);
    o.rotation.set(0, ang, 0);
    o.updateMatrix();
    postes.setMatrixAt(i, o.matrix);
    cabezas.setMatrixAt(i, o.matrix);
    // la lámpara, en la punta del brazo
    const lx = x + Math.cos(ang) * (FAROL.brazo - 0.1);
    const lz = z - Math.sin(ang) * (FAROL.brazo - 0.1);
    o.position.set(lx, Y_SUELO + FAROL.alto - 0.1, lz);
    o.rotation.set(0, 0, 0);
    o.updateMatrix();
    brillos.setMatrixAt(i, o.matrix);
    o.position.set(lx, Y_CALLE + 0.04, lz);
    o.rotation.set(0, ang, 0);
    o.scale.set(FAROL.ancho, 1, FAROL.largo);
    o.updateMatrix();
    o.scale.set(1, 1, 1);
    manchas.setMatrixAt(i, o.matrix);
    // `llega`: cuándo termina de caer (en el reloj de la caída), para no alumbrar antes
    cerca.push({ i, d: Math.hypot(x, z), punto: new THREE.Vector3(lx, Y_SUELO + FAROL.alto - 0.4, lz), prende: prende[i], llega: cae[i] + CAIDA.dura });
  });
  for (const m of [postes, cabezas, brillos, manchas]) m.computeBoundingSphere();
  brillos.frustumCulled = manchas.frustumCulled = false; // se agrandan en el shader
  const grupo = new THREE.Group();
  grupo.add(postes, cabezas, brillos);
  // las manchas no van en la escena: se dibujan desde arriba en el mapa de la luz
  const escena = new THREE.Scene();
  escena.add(manchas);
  if (entradas?.lista.length) escena.add(bocas(entradas, suma));
  const L = MAPA.lado;
  const camara = new THREE.OrthographicCamera(-L, L, L, -L, 1, 60);
  camara.position.set(0, 30, 0);
  camara.rotation.set(-Math.PI / 2, 0, 0); // x a la derecha, -z para arriba
  camara.updateMatrixWorld();
  const mapa = fundido.mapaFarol.value.renderTarget;
  const fondo = new THREE.Color();
  let antes = '';
  /** Vuelve a dibujar el mapa si algo cambió: cuántos faroles hay prendidos, o la caída. */
  const pintar = () => {
    const clave = `${fundido.faroles.value}|${fundido.reloj.value}|${entradas?.luz.value}`;
    if (clave === antes) return false;
    antes = clave;
    const rt = renderer.getRenderTarget();
    renderer.getClearColor(fondo);
    const alfa = renderer.getClearAlpha();
    renderer.setRenderTarget(mapa);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(escena, camara);
    renderer.setRenderTarget(rt);
    renderer.setClearColor(fondo, alfa);
    return false;
  };
  cerca.sort((a, b) => a.d - b.d);
  return { grupo, cabezas: cabezas.material, luces: [brillos], pintar, cerca: cerca.slice(0, FAROL.cerca) };
}

/** La luz de las entradas del estadio en el piso: una mancha blanca delante de cada una. */
function bocas(entradas, suma) {
  const { lista } = entradas;
  const k = lista.length;
  const g = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2).translate(1, 0, 0); // de la puerta para afuera
  // ya en su lugar cuando bajan las tribunas; y se prenden todas con `entradas.luz`
  g.setAttribute('aCae', new THREE.InstancedBufferAttribute(new Float32Array(k).fill(BOCA.cae), 1));
  g.setAttribute('aPrende', new THREE.InstancedBufferAttribute(new Float32Array(k).fill(-1), 1));
  const mat = suma(1, 1, { MAPA: '', BOCA: '' });
  mat.uniforms.uColor.value.set(BOCA.color).multiplyScalar(BOCA.fuerza);
  mat.uniforms.uFuerza = entradas.luz;
  mat.blending = THREE.CustomBlending;
  mat.blendSrc = mat.blendDst = THREE.OneFactor;
  const m = new THREE.InstancedMesh(g, mat, k);
  const o = new THREE.Object3D();
  lista.forEach(({ x, z, nx, nz, ancho }, i) => {
    o.position.set(x - nx * 0.5, Y_CALLE + 0.04, z - nz * 0.5);
    o.rotation.set(0, Math.atan2(-nz, nx), 0);
    o.scale.set(BOCA.fondo / 2, 1, ancho / 2 + BOCA.costado);
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
  });
  m.frustumCulled = false;
  return m;
}

/**
 * Carga el barrio y lo agrega a la escena. Devuelve el grupo, el color en el que se funde (`fundido`,
 * que la noche oscurece), las ventanas, el alumbrado público (`faroles`) y `caida`: el reloj de la
 * caída de las casas y cuánto se ve el piso, para el armado.
 */
export async function crearBarrio(stage, { base, entradas } = {}) {
  const { scene, renderer } = stage;
  const res = await fetch('./data/barrio.json');
  if (!res.ok) throw new Error(`barrio: ${res.status}`);
  const datos = await res.json();
  const fundido = {
    color: { value: new THREE.Color(FONDO) },
    cerca: { value: CERCA },
    lejos: { value: LEJOS },
    // armado.js los mueve al cargar; así, sin armado, está todo en su lugar
    reloj: { value: 1e6 },
    ver: { value: 1 },
    prendidas: { value: 1 }, // de las ventanas, ver noche.js
    faroles: { value: 1 }, // del alumbrado público, ídem
    mapaFarol: { value: null }, // la luz de los faroles, vista desde arriba (ver MAPA)
  };
  const mapa = new THREE.WebGLRenderTarget(MAPA.res, MAPA.res, { type: THREE.HalfFloatType, depthBuffer: false });
  mapa.texture.renderTarget = mapa;
  fundido.mapaFarol.value = mapa.texture;
  if (base) for (const m of [].concat(base.malla.material)) alumbrar(m, fundido);
  const suelo = new THREE.Mesh(new THREE.CircleGeometry(LEJOS + 50, 72), material({ color: SUELO }, fundido));
  suelo.rotation.x = -Math.PI / 2;
  suelo.position.y = Y_SUELO;
  suelo.receiveShadow = true;
  const grupo = new THREE.Group();
  const luces = ventanas(datos.edificios, fundido);
  const alumbrado = faroles(datos.calles, fundido, renderer, entradas);
  stage.alTick(alumbrado.pintar);
  grupo.add(suelo, calles(datos.calles, fundido), casas(datos.edificios, fundido), arboles(datos.arboles, fundido), luces, alumbrado.grupo);
  scene.add(grupo);
  const fin = ultima + CAIDA.dura + 0.2;
  return {
    grupo,
    fundido: fundido.color,
    ventanas: luces,
    prendidas: fundido.prendidas,
    faroles: { ...alumbrado, prendidos: fundido.faroles },
    caida: { reloj: fundido.reloj, ver: fundido.ver, fin },
  };
}
