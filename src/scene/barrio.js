// El barrio alrededor del estadio (Sajonia), como maqueta de papel: casas bajas, calles y árboles
// de OpenStreetMap (© colaboradores de OpenStreetMap, ODbL; ver scripts/build_barrio.py).
//
// Pensado para que no cueste: se carga después del estadio, todas las casas son una sola malla, las
// calles otra y los árboles una malla instanciada; nada del barrio hace sombra, y en vez de niebla
// cada material se va fundiendo con el fondo según lo lejos que esté del medio de la cancha.

import * as THREE from 'three';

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

/** Lambert que se funde con el fondo con la distancia, en el mismo espacio de color que el fondo. */
function material(opciones, fundido) {
  const m = new THREE.MeshLambertMaterial(opciones);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFondo = fundido.color;
    sh.uniforms.uCerca = fundido.cerca;
    sh.uniforms.uLejos = fundido.lejos;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPiso;')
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
      .replace('#include <common>', '#include <common>\nvarying vec2 vPiso;\nuniform vec3 uFondo;\nuniform float uCerca;\nuniform float uLejos;')
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uFondo, smoothstep(uCerca, uLejos, length(vPiso)));`,
      );
  };
  return m;
}

function casas(edificios, fundido) {
  const pos = [];
  const col = [];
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
      return;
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
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return new THREE.Mesh(g, material({ vertexColors: true }, fundido));
}

/**
 * Las ventanas prendidas, para la noche: rectangulitos sobre las paredes, uno de cada tres o cuatro
 * prendido, en cada piso. De día no se ven (ver noche.js).
 */
const VENTANA = { ancho: 1.5, alto: 1.3, cada: 3.4, piso: 3.1, prendidas: 0.32 };
function ventanas(edificios, fundido) {
  const pos = [];
  const { ancho, alto, cada, piso, prendidas } = VENTANA;
  edificios.forEach((e, i) => {
    const h = e[0] / 10;
    const p = [];
    for (let j = 1; j < e.length; j += 2) p.push([e[j] / 10, e[j + 1] / 10]);
    const cx = p.reduce((a, q) => a + q[0], 0) / p.length;
    const cz = p.reduce((a, q) => a + q[1], 0) / p.length;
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
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, material({ color: '#000000', emissive: '#ffd58c', emissiveIntensity: 0, side: THREE.DoubleSide }, fundido));
  m.visible = false;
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
  const m = new THREE.InstancedMesh(copa, material({ flatShading: true }, fundido), n);
  const o = new THREE.Object3D();
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const r = lista[i * 3 + 2] / 10;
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
 * Carga el barrio y lo agrega a la escena. Devuelve el grupo, el color en el que se funde (`fundido`,
 * que la noche oscurece) y las ventanas prendidas, que solo se ven de noche.
 */
export async function crearBarrio(scene) {
  const res = await fetch('./data/barrio.json');
  if (!res.ok) throw new Error(`barrio: ${res.status}`);
  const datos = await res.json();
  const fundido = {
    color: { value: new THREE.Color(FONDO) },
    cerca: { value: CERCA },
    lejos: { value: LEJOS },
  };
  const suelo = new THREE.Mesh(new THREE.CircleGeometry(LEJOS + 50, 72), material({ color: SUELO }, fundido));
  suelo.rotation.x = -Math.PI / 2;
  suelo.position.y = Y_SUELO;
  suelo.receiveShadow = true;
  const grupo = new THREE.Group();
  const luces = ventanas(datos.edificios, fundido);
  grupo.add(suelo, calles(datos.calles, fundido), casas(datos.edificios, fundido), arboles(datos.arboles, fundido), luces);
  scene.add(grupo);
  return { grupo, fundido: fundido.color, ventanas: luces };
}
