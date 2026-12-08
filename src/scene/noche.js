// La maqueta de noche: el sol se apaga, el cielo queda azul oscuro y alumbran las cuatro torres de
// verdad, con un reflector (SpotLight) en cada una que apunta a la cancha. Cada muñequito hace cuatro
// sombras, una por torre, como en un partido de noche. En el barrio se prenden algunas ventanas.
//
// La luz de las torres es casi blanca a propósito: las camisetas cuentan el dato y tienen que seguir
// pareciéndose a los colores de la leyenda.
//
// Cambiar de día a noche cambia cuántas luces hay, y eso recompila los materiales una vez al principio
// y otra al final del pasaje: un tirón chico, solo al apretar el botón.

import * as THREE from 'three';

import { FONDO } from './barrio.js';

const DIA = { fondo: FONDO, cielo: '#f1f6ff', suelo: '#d9d3c6', hemi: 1.42, sol: 2.0, focos: 0.55 };
const NOCHE = { fondo: '#172033', cielo: '#7d8fbf', suelo: '#2a2b35', hemi: 0.72, sol: 0, focos: 2.6 };

/** Los reflectores: dónde apuntan, qué tan abiertos y qué tan fuerte. */
const FOCO = {
  color: '#fff8ee',
  intensidad: 3.4,
  angulo: 0.66, // la mitad del cono, en radianes: cubre toda la cancha y algo de las tribunas
  penumbra: 0.6,
  // apuntan a la cancha y no a la tribuna de enfrente: a un punto entre el medio y la torre (la
  // fracción del camino desde el medio); las otras torres cubren la otra mitad
  mira: 0.3,
  bajar: 7, // metros: el resplandor ancho, corrido desde los reflectores hacia donde alumbran
  halo: 9, // metros: el brillo fuerte de los reflectores
  aura: 30, // y el resplandor ancho y tenue alrededor de cada torre
  haz: 0.55, // qué tan visible es el haz de luz que baja hacia la cancha (0: nada)
  abrir: 0.3, // la mitad del haz visible, en radianes: más cerrado que la luz, que tiene que cubrir la cancha
};
/**
 * Luz de relleno, que no se ve: una sobre cada cabecera de la cancha, alta. Las torres
 * quedan en las esquinas y apuntan hacia adentro, así que el medio de cada punta (entre las dos torres
 * de ese lado) queda más oscuro; esta lo empareja. Alumbra desde el lado del medio de la cancha hacia
 * la punta, para que les dé de frente a los muñequitos y no solo en la cabeza.
 */
const RELLENO = {
  intensidad: 1.5,
  alto: 45, // metros
  desde: 0.3, // dónde está, como fracción de la distancia del medio a la punta
  hasta: 0.75, // y adónde apunta
  angulo: 0.7,
  penumbra: 1,
  // hace sombra como las torres: si no, su luz atraviesa las tribunas y alumbra la calle de afuera.
  // Donde no hay sombras (teléfonos), se corta antes de llegar detrás de las tribunas
  corte: 85, // metros desde la luz
};
const MS = 1200;

/**
 * Una mancha redonda de luz, blanca en el medio y transparente en el borde. `suave`: para el
 * resplandor ancho, que baja despacio en vez de tener un centro fuerte.
 */
function texturaHalo(suave = false) {
  const n = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const g = cv.getContext('2d');
  const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  const paradas = suave
    ? [[0, 0.7], [0.15, 0.45], [0.4, 0.15], [0.7, 0.04], [1, 0]]
    : [[0, 1], [0.12, 0.85], [0.35, 0.22], [1, 0]];
  for (const [x, a] of paradas) r.addColorStop(x, `rgba(255,244,215,${a})`);
  g.fillStyle = r;
  g.fillRect(0, 0, n, n);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * El haz de cada torre: un cono abierto desde los reflectores hasta la cancha, que suma luz. Es más
 * fuerte cerca de la torre y en el medio del cono (donde se mira a través de más "aire"), y se apaga
 * hacia la punta y los bordes, así no se ve como un cono de papel.
 */
const HAZ_VERT = /* glsl */ `
varying float vLargo;
varying vec3 vN;
varying vec3 vV;
void main() {
  vLargo = 1.0 - uv.y;
  vec4 p = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal);
  vV = normalize(cameraPosition - p.xyz);
  gl_Position = projectionMatrix * viewMatrix * p;
}`;
const HAZ_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uFuerza;
varying float vLargo;
varying vec3 vN;
varying vec3 vV;
void main() {
  // pow con base 0 no está definido en GLSL (en algunas placas da NaN, que el desenfoque vuelve manchas negras)
  float medio = pow(max(abs(dot(normalize(vN), normalize(vV))), 1e-4), 2.2);
  float largo = pow(max(1.0 - vLargo, 1e-4), 1.8) * smoothstep(0.0, 0.04, vLargo);
  gl_FragColor = vec4(uColor, uFuerza * medio * largo);
}`;

/**
 * `focos`: lo que devuelve buildStadium (el material de los reflectores y desde dónde alumbra cada
 * torre). Devuelve `poner(si)`, `barrio(b)` para cuando llega el barrio, y `es` (¿es de noche?).
 */
export function crearNoche(stage, focos, { liviano = false, quieto = false } = {}) {
  const { scene, renderer } = stage;
  const { cielo, sol } = stage.luces;

  const halo = new THREE.SpriteMaterial({
    map: texturaHalo(),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    opacity: 0,
    toneMapped: false,
  });
  const aura = halo.clone();
  aura.map = texturaHalo(true);
  const haz = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(FOCO.color) }, uFuerza: { value: 0 } },
    vertexShader: HAZ_VERT,
    fragmentShader: HAZ_FRAG,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const abajo = new THREE.Vector3(0, -1, 0);
  const reflectores = focos.puntos.map((p) => {
    const s = new THREE.SpotLight(FOCO.color, 0, 0, FOCO.angulo, FOCO.penumbra, 0);
    s.position.copy(p);
    s.target.position.set(p.x * FOCO.mira, 0, p.z * FOCO.mira);
    // en los teléfonos la gente ya no hace sombra (ver createPeople): las torres tampoco
    s.castShadow = !liviano;
    s.shadow.mapSize.setScalar(2048);
    s.shadow.camera.near = 20;
    s.shadow.camera.far = 260;
    s.shadow.bias = -0.0005;
    s.shadow.normalBias = 0.06;
    s.shadow.radius = 2;
    s.visible = false;
    // lo que se ve de la luz: el brillo de los reflectores, el resplandor y el haz
    const brillo = new THREE.Group();
    const centro = new THREE.Sprite(halo);
    centro.scale.setScalar(FOCO.halo);
    const ancho = new THREE.Sprite(aura);
    ancho.scale.setScalar(FOCO.aura);
    const dir = s.target.position.clone().sub(p);
    const largo = dir.length();
    const cono = new THREE.CylinderGeometry(1.5, largo * Math.tan(FOCO.abrir), largo, 48, 1, true);
    cono.translate(0, -largo / 2, 0); // la punta, en los reflectores
    const rayo = new THREE.Mesh(cono, haz);
    rayo.quaternion.setFromUnitVectors(abajo, dir.normalize());
    ancho.position.copy(dir).multiplyScalar(FOCO.bajar);
    rayo.renderOrder = 9;
    centro.renderOrder = ancho.renderOrder = 10;
    brillo.add(rayo, ancho, centro);
    brillo.position.copy(p);
    brillo.visible = false;
    scene.add(s, s.target, brillo);
    return { s, brillo };
  });

  // una por punta: x de la punta, sacada de las torres de ese lado
  const relleno = [1, -1].map((lado) => {
    const xs = focos.puntos.filter((p) => Math.sign(p.x) === lado).map((p) => Math.abs(p.x));
    const punta = lado * (xs.reduce((a, b) => a + b, 0) / xs.length);
    const s = new THREE.SpotLight(FOCO.color, 0, liviano ? RELLENO.corte : 0, RELLENO.angulo, RELLENO.penumbra, 0);
    s.position.set(punta * RELLENO.desde, RELLENO.alto, 0);
    s.target.position.set(punta * RELLENO.hasta, 0, 0);
    s.castShadow = !liviano;
    s.shadow.mapSize.setScalar(1024); // es luz suave: no hace falta más detalle
    s.shadow.camera.near = 10;
    s.shadow.camera.far = 160;
    s.shadow.bias = -0.0008;
    s.shadow.normalBias = 0.08;
    s.shadow.radius = 3;
    s.visible = false;
    scene.add(s, s.target);
    return s;
  });

  const de = {};
  const a = {};
  for (const k of ['fondo', 'cielo', 'suelo']) {
    de[k] = new THREE.Color(DIA[k]);
    a[k] = new THREE.Color(NOCHE[k]);
  }
  const mezcla = (x, y, t) => x + (y - x) * t;

  let fundido = null;
  let ventanas = null;
  let t = 0; // 0 de día, 1 de noche
  let meta = 0;
  let desde = 0;
  let t0 = 0;

  /** Prende o apaga luces enteras (eso recompila): solo en las puntas del pasaje. */
  function luces() {
    const hay = t > 0;
    for (const r of reflectores) {
      r.s.visible = hay;
      r.brillo.visible = hay;
    }
    for (const s of relleno) s.visible = hay;
    if (ventanas) ventanas.visible = hay;
    sol.visible = t < 1;
    stage.tono(hay ? THREE.NeutralToneMapping : THREE.NoToneMapping);
    renderer.shadowMap.needsUpdate = true;
  }

  function aplicar() {
    const k = t * t * (3 - 2 * t);
    scene.background.lerpColors(de.fondo, a.fondo, k);
    if (fundido) fundido.value.copy(scene.background);
    cielo.color.lerpColors(de.cielo, a.cielo, k);
    cielo.groundColor.lerpColors(de.suelo, a.suelo, k);
    cielo.intensity = mezcla(DIA.hemi, NOCHE.hemi, k);
    sol.intensity = mezcla(DIA.sol, NOCHE.sol, k);
    focos.material.emissiveIntensity = mezcla(DIA.focos, NOCHE.focos, k);
    for (const r of reflectores) r.s.intensity = FOCO.intensidad * k;
    for (const s of relleno) s.intensity = RELLENO.intensidad * k;
    // lo que solo hace sombra de noche: el telón que no deja salir la luz a la calle y las gradas, que
    // si no la dejan pasar por debajo de las tribunas. A mitad del pasaje, con el sol a media luz
    focos.telon.castShadow = focos.gradas.castShadow = t > 0.5;
    halo.opacity = k;
    aura.opacity = 0.85 * k;
    haz.uniforms.uFuerza.value = FOCO.haz * k;
    if (ventanas) ventanas.material.emissiveIntensity = 1.8 * k;
  }

  stage.alTick((ahora) => {
    if (t === meta) return false;
    if (!t0) t0 = ahora;
    const p = Math.min(1, (ahora - t0) / MS);
    t = mezcla(desde, meta, p);
    if (p >= 1) {
      t = meta;
      t0 = 0;
      luces();
    }
    aplicar();
    return true;
  });

  return {
    get es() {
      return meta === 1;
    },
    /** `ya`: sin el pasaje, de una (para arrancar de noche). */
    poner(si, { ya = false } = {}) {
      const m = si ? 1 : 0;
      if (m === meta) return;
      desde = t;
      meta = m;
      t0 = 0;
      if (quieto || ya) t = meta;
      // de noche, las torres se prenden ya; el sol se apaga recién al final (y al revés)
      if (si) {
        for (const r of reflectores) {
          r.s.visible = true;
          r.brillo.visible = true;
        }
        for (const s of relleno) s.visible = true;
        if (ventanas) ventanas.visible = true;
        stage.tono(THREE.NeutralToneMapping);
      } else sol.visible = true;
      renderer.shadowMap.needsUpdate = true;
      if (quieto || ya) {
        luces();
        aplicar();
      }
      stage.pedir();
    },
    /** El barrio llega después que el estadio: que se ponga como esté la hora. */
    barrio(b) {
      fundido = b.fundido;
      ventanas = b.ventanas;
      ventanas.visible = t > 0;
      aplicar();
      stage.pedir();
    },
  };
}
