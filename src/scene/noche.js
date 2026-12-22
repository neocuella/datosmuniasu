// La maqueta de noche: el sol se apaga, el cielo queda azul oscuro y alumbran las cuatro torres de
// verdad, con un reflector (SpotLight) en cada una que apunta a la cancha. Cada muñequito hace cuatro
// sombras, una por torre, como en un partido de noche. En el barrio se prenden las ventanas.
//
// La luz de las torres es casi blanca a propósito: las camisetas cuentan el dato y tienen que seguir
// pareciéndose a los colores de la leyenda.
//
// Cambiar de día a noche cambia cuántas luces hay, y eso recompila los materiales una vez al principio
// y otra al final del pasaje: un tirón chico, solo al apretar el botón.

import * as THREE from 'three';

import { FAROL, FONDO } from './barrio.js';
import { SOMBRA_GENTE } from './people.js';
import { SOLO_TORRES } from './stadium.js';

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
const LUNA = 0.9; // la luna de más, toda, mientras se arma la maqueta

/**
 * Los faroles de la calle más cercanos al estadio traen una luz de verdad (sin sombra), cálida, que
 * alumbra la fachada de afuera y las casas de enfrente. Los demás son solo brillo (ver barrio.js).
 */
const ENTRADA = 1.15; // cuánto brilla, de noche, lo que se ve por una entrada abierta
const FAROL_LUZ = { intensidad: 26, distancia: 60, caida: 1 };

/**
 * El pasaje, en milisegundos. A la noche: el cielo se oscurece, se prende el alumbrado de la calle y,
 * ya casi de noche, las torres, de a una, dando la vuelta al estadio, cada una con un parpadeo; después
 * las casas, cada una a su tiempo. Al día: las torres se apagan de a una, con un tirón; después aclara,
 * las casas apagan sus luces y se apaga el alumbrado. `ventanas` y `faroles`: [cuándo empieza el
 * primero, cuánto tardan entre el primero y el último].
 */
const PASAJE = {
  noche: { cielo: 1100, torres: 750, cada: 300, faroles: [350, 1000], ventanas: [1500, 1700] },
  dia: { torres: 0, cada: 260, espera: 650, cielo: 1200, ventanas: [450, 1300], faroles: [900, 900] },
};
/** Cuánto prendida queda una torre, [segundos, de 0 a 1], al prenderse (CHISPA) y al apagarse (APAGON). */
export const CHISPA = [
  [0, 0],
  [0.05, 1],
  [0.1, 0.05],
  [0.18, 0.75],
  [0.25, 0.1],
  [0.34, 0.45],
  [0.95, 1],
];
const APAGON = [
  [0, 1],
  [0.05, 0.12],
  [0.1, 0.65],
  [0.17, 0],
];
/** El valor de una de esas curvas a los `s` segundos, de a tramos rectos. */
export function curva(puntos, s) {
  if (s <= puntos[0][0]) return puntos[0][1];
  for (let k = 1; k < puntos.length; k++) {
    const [t1, v1] = puntos[k];
    if (s < t1) {
      const [t0, v0] = puntos[k - 1];
      return v0 + ((v1 - v0) * (s - t0)) / (t1 - t0);
    }
  }
  return puntos.at(-1)[1];
}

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
  const reflectores = focos.puntos.map((p, i) => {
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
    s.shadow.camera.layers.enable(SOLO_TORRES); // el telón y las gradas hacen sombra solo para las torres
    s.shadow.camera.layers.enable(SOMBRA_GENTE);
    s.visible = false;
    // lo que se ve de la luz: el brillo de los reflectores, el resplandor y el haz
    // con materiales propios: al armar el estadio las torres se prenden de a una (ver armado.js)
    const mats = { halo: halo.clone(), aura: aura.clone(), haz: haz.clone(), foco: focos.materiales[i] };
    const brillo = new THREE.Group();
    const centro = new THREE.Sprite(mats.halo);
    centro.scale.setScalar(FOCO.halo);
    const ancho = new THREE.Sprite(mats.aura);
    ancho.scale.setScalar(FOCO.aura);
    const dir = s.target.position.clone().sub(p);
    const largo = dir.length();
    const cono = new THREE.CylinderGeometry(1.5, largo * Math.tan(FOCO.abrir), largo, 48, 1, true);
    cono.translate(0, -largo / 2, 0); // la punta, en los reflectores
    const rayo = new THREE.Mesh(cono, mats.haz);
    rayo.quaternion.setFromUnitVectors(abajo, dir.normalize());
    ancho.position.copy(dir).multiplyScalar(FOCO.bajar);
    rayo.renderOrder = 9;
    centro.renderOrder = ancho.renderOrder = 10;
    brillo.add(rayo, ancho, centro);
    brillo.position.copy(p);
    brillo.visible = false;
    scene.add(s, s.target, brillo);
    // prendida: la que maneja el armado; luz: la del pasaje entre el día y la noche
    return { s, brillo, mats, prendida: 1, luz: 0, desdeLuz: 0, angulo: Math.atan2(p.z, p.x) };
  });
  // en qué orden se prenden y se apagan: dando la vuelta al estadio
  const ronda = [...reflectores].sort((x, y) => x.angulo - y.angulo);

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
    s.shadow.camera.layers.enable(SOLO_TORRES);
    s.shadow.camera.layers.enable(SOMBRA_GENTE);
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
  /** Una luz apagada no rehace su sombra (sacarle `castShadow` recompilaría los materiales). */
  const sombra = (luz, si) => {
    if (luz.shadow.autoUpdate === si) return;
    luz.shadow.autoUpdate = si;
    luz.shadow.needsUpdate = si;
    renderer.shadowMap.needsUpdate = true;
  };

  let luna = 0;
  let fundido = null;
  let ventanas = null;
  let t = 0; // el cielo: 0 de día, 1 de noche
  let meta = 0;
  let desde = 0;
  let t0 = 0;
  let pasaje = false;
  let prendidas = null; // cuántas casas tienen la luz prendida (de 0 a 1), cuando llega el barrio
  let desdeCasas = 0;
  let faroles = null; // el alumbrado público, cuando llega el barrio
  let desdeFaroles = 0;
  let farolas = []; // las luces de verdad de los faroles de cerca del estadio
  let caida = null; // el reloj de la caída del barrio: cada farola alumbra recién cuando su farol cayó
  let caidaAntes = null;
  let aliviada = false; // con la calidad baja: sin farolas y con menos sombras (ver stage.js)

  /** Prende o apaga luces enteras (eso recompila): solo en las puntas del pasaje. */
  function luces() {
    const hay = t > 0;
    for (const r of reflectores) {
      r.s.visible = hay;
      r.brillo.visible = hay;
    }
    for (const s of relleno) s.visible = hay;
    for (const f of farolas) f.visible = hay && !aliviada;
    if (faroles) for (const m of faroles.luces) m.visible = hay;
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
    // mientras se arma la maqueta, con las torres apagadas, una luna más fuerte (ver armado.js)
    cielo.intensity = mezcla(DIA.hemi, NOCHE.hemi, k) + k * luna * LUNA;
    sol.intensity = mezcla(DIA.sol, NOCHE.sol, k);
    let todas = 0;
    for (const r of reflectores) {
      const p = r.prendida * r.luz;
      todas += p / reflectores.length;
      // apagados de noche quedan apenas grises
      r.mats.foco.emissiveIntensity = mezcla(DIA.focos * (1 - 0.9 * k), NOCHE.focos, p);
      r.s.intensity = FOCO.intensidad * p;
      sombra(r.s, p > 0);
      r.mats.halo.opacity = p;
      r.mats.aura.opacity = 0.85 * p;
      r.mats.haz.uniforms.uFuerza.value = FOCO.haz * p;
    }
    for (const s of relleno) {
      s.intensity = RELLENO.intensidad * todas;
      sombra(s, todas > 0);
    }
    if (ventanas) ventanas.material.emissiveIntensity = 1.8 * k;
    // las entradas del estadio se abren con las torres, y sale luz blanca de adentro
    if (focos.entradas) {
      focos.entradas.material.emissiveIntensity = ENTRADA * todas;
      focos.entradas.luz.value = todas;
    }
    if (faroles) {
      const v = faroles.prendidos.value;
      faroles.cabezas.emissiveIntensity = 2.4 * v;
      const r = caida ? caida.value : Infinity;
      for (const f of farolas) f.intensity = v >= f.userData.prende && r >= f.userData.llega ? FAROL_LUZ.intensidad : 0;
    }
  }

  // con la calidad baja, sin las luces de verdad de los faroles (queda su mapa de luz), el relleno sin
  // sombra (se corta antes de pasar las tribunas) y las sombras de las torres más gruesas; con la
  // mínima, la noche de los teléfonos: tampoco las torres hacen sombra
  stage.calidad.alCambiar((n) => {
    if (n >= 2 && !aliviada) {
      aliviada = true;
      for (const r of reflectores) {
        r.s.shadow.mapSize.setScalar(1024);
        r.s.shadow.map?.dispose();
        r.s.shadow.map = null;
      }
      for (const s of relleno) {
        s.castShadow = false;
        s.distance = RELLENO.corte;
      }
      for (const f of farolas) f.visible = false;
    }
    if (n >= 3) for (const r of reflectores) r.s.castShadow = false;
    renderer.shadowMap.needsUpdate = true;
    stage.pedir();
  });

  stage.alTick((ahora) => {
    // mientras caen las casas (ver armado.js), las farolas se prenden cuando llega su farol
    if (caida && caida.value !== caidaAntes) {
      caidaAntes = caida.value;
      aplicar();
    }
    if (!pasaje) return false;
    if (!t0) t0 = ahora;
    const ms = ahora - t0;
    const P = meta ? PASAJE.noche : PASAJE.dia;
    const c = THREE.MathUtils.clamp((ms - (P.espera ?? 0)) / P.cielo, 0, 1);
    t = mezcla(desde, meta, c);
    let listo = c >= 1;
    // cada torre arranca de donde estaba, por si se cambió a mitad del pasaje
    ronda.forEach((r, n) => {
      const s = (ms - P.torres - n * P.cada) / 1000;
      const [ley, junta] = meta ? [CHISPA, Math.max] : [APAGON, Math.min];
      r.luz = junta(r.desdeLuz, curva(ley, s));
      if (s < ley.at(-1)[0]) listo = false;
    });
    // las casas y los faroles: cada uno se prende (o se apaga) cuando le toca
    const tanda = (u, [v0, vms], de) => {
      const x = THREE.MathUtils.clamp((ms - v0) / vms, 0, 1);
      u.value = meta ? Math.max(de, x) : Math.min(de, 1 - x);
      if (x < 1) listo = false;
    };
    if (prendidas) tanda(prendidas, P.ventanas, desdeCasas);
    if (faroles) tanda(faroles.prendidos, P.faroles, desdeFaroles);
    if (listo) {
      pasaje = false;
      if (prendidas) prendidas.value = meta;
      if (faroles) faroles.prendidos.value = meta;
      t = meta;
      t0 = 0;
      for (const r of reflectores) r.luz = meta;
      luces();
    }
    aplicar();
    return true;
  });

  return {
    get es() {
      return meta === 1;
    },
    /** ¿Está pasando del día a la noche, o al revés? */
    get cambiando() {
      return pasaje;
    },
    /** `ya`: sin el pasaje, de una (para arrancar de noche). */
    poner(si, { ya = false } = {}) {
      const m = si ? 1 : 0;
      if (m === meta) return;
      desde = t;
      meta = m;
      t0 = 0;
      for (const r of reflectores) r.desdeLuz = r.luz;
      if (prendidas) desdeCasas = prendidas.value;
      if (faroles) desdeFaroles = faroles.prendidos.value;
      pasaje = !(quieto || ya);
      if (!pasaje) {
        t = meta;
        for (const r of reflectores) r.luz = meta;
        if (prendidas) prendidas.value = meta;
        if (faroles) faroles.prendidos.value = meta;
      }
      // de noche, las torres se prenden ya; el sol se apaga recién al final (y al revés)
      if (si) {
        for (const r of reflectores) {
          r.s.visible = true;
          r.brillo.visible = true;
        }
        for (const s of relleno) s.visible = true;
        for (const f of farolas) f.visible = true;
        if (faroles) for (const m of faroles.luces) m.visible = true;
        stage.tono(THREE.NeutralToneMapping);
      } else sol.visible = true;
      renderer.shadowMap.needsUpdate = true;
      if (quieto || ya) {
        luces();
        aplicar();
      }
      stage.pedir();
    },
    /** Cuánta luna de más (de 0 a 1): para que se vea el armado con las torres apagadas. */
    luna(v) {
      luna = v;
      aplicar();
    },
    /** Cuánto está prendida la torre `i` (de 0 a 1); sin `i`, todas. Para el armado. */
    prender(v, i) {
      for (const [j, r] of reflectores.entries()) if (i === undefined || i === j) r.prendida = v;
      aplicar();
    },
    /** El barrio llega después que el estadio: que se ponga como esté la hora. */
    barrio(b) {
      fundido = b.fundido;
      ventanas = b.ventanas;
      prendidas = b.prendidas;
      prendidas.value = pasaje ? desdeCasas : meta;
      faroles = b.faroles;
      faroles.prendidos.value = pasaje ? desdeFaroles : meta;
      for (const m of faroles.luces) m.visible = t > 0;
      caida = b.caida.reloj;
      farolas = faroles.cerca.map(({ punto, prende, llega }) => {
        const f = new THREE.PointLight(FAROL.color, 0, FAROL_LUZ.distancia, FAROL_LUZ.caida);
        f.position.copy(punto);
        f.userData.prende = prende;
        f.userData.llega = llega;
        f.visible = t > 0 && !aliviada;
        scene.add(f);
        return f;
      });
      aplicar();
      stage.pedir();
    },
  };
}
