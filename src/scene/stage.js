// El escenario: render, cámara, luz y el desenfoque de maqueta (tilt-shift).
// Se dibuja solo cuando algo cambia: si nadie se mueve y nadie toca la cámara, no gasta batería.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import { FONDO } from './barrio.js';
import { SOMBRA_GENTE } from './people.js';

/**
 * La calidad, en cuatro escalones. Arranca en la más alta y, si los cuadros tardan (una compu con
 * poca placa de video), baja de a uno: media, menos resolución, menos suavizado de bordes y un
 * desenfoque más barato; baja, además, de noche sin las luces de verdad de los faroles y con menos
 * sombras (solo las de las torres, más gruesas); mínima, sin sombras de noche ni de la gente (como en
 * los teléfonos). Lo de la noche y la gente lo hacen noche.js y main.js, con `calidad.alCambiar`.
 * No vuelve a subir sola. Con ?calidad=alta, media, baja o minima en la dirección queda fija, para probar.
 */
const CALIDAD = [
  { nombre: 'alta', escala: 1, minimo: 1, muestras: 4, taps: 28 },
  { nombre: 'media', escala: 0.75, minimo: 1, muestras: 2, taps: 14 },
  { nombre: 'baja', escala: 0.5, minimo: 0.8, muestras: 0, taps: 8 },
  { nombre: 'minima', escala: 0.5, minimo: 0.8, muestras: 0, taps: 8 },
];
/** Cuántos cuadros seguidos mira, desde cuántos ms por cuadro (la mediana) baja, y cuántos deja pasar después de un cambio. */
const VIGILAR = { cuadros: 90, lento: 25, descanso: 40 };

const CIELO = FONDO; // el barrio se funde en este color: no hay cielo, hay papel
const FOV = 20;

const POST_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// Desenfoque en disco que crece al alejarse de una franja horizontal en foco: lo que hace que
// una foto de algo enorme parezca una maqueta. Después, un poco más de color y viñeta.
const POST_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec2 uPx;
uniform float uFocus;
uniform float uBand;
uniform float uMax;
uniform float uSat;
varying vec2 vUv;
void main() {
  float d = abs(vUv.y - uFocus);
  float r = uMax * smoothstep(uBand, uBand + 0.4, d);
  vec3 col;
  if (r < 0.4) {
    col = texture2D(tDiffuse, vUv).rgb;
  } else {
    vec3 acc = vec3(0.0);
    for (int i = 0; i < TAPS; i++) {
      float fi = float(i);
      float rr = sqrt((fi + 0.5) / float(TAPS)) * r;
      float th = fi * 2.39996323;
      acc += texture2D(tDiffuse, vUv + vec2(cos(th), sin(th)) * rr * uPx).rgb;
    }
    col = acc / float(TAPS);
  }
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, uSat);
  vec2 q = vUv - 0.5;
  col *= 1.0 - 0.16 * smoothstep(0.35, 0.95, length(q) * 1.25);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createStage(canvas, { liviano = false, quieto = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  const DPR = Math.min(window.devicePixelRatio || 1, liviano ? 1.5 : 2);
  let dpr = DPR; // baja con la calidad
  renderer.setPixelRatio(dpr);
  renderer.shadowMap.enabled = true;
  // Safari (iPhone, iPad y Mac) falla con PCFShadowMap: toma todo como en sombra y el estadio de día
  // queda gris. VSM sí le funciona; en el resto de los navegadores se queda PCF.
  const ua = navigator.userAgent;
  const webkit = /AppleWebKit/.test(ua) && !/Chrome|Chromium|Edg|OPR|Firefox/.test(ua);
  renderer.shadowMap.type = webkit ? THREE.VSMShadowMap : THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(CIELO);

  const camera = new THREE.PerspectiveCamera(FOV, 1, 20, 3000);
  camera.position.set(0, 300, 300);

  // cielo apenas frío + sol apenas cálido: el papel blanco queda blanco y las sombras, azuladas
  const cielo = new THREE.HemisphereLight('#f1f6ff', '#d9d3c6', 1.42);
  scene.add(cielo);
  const sol = new THREE.DirectionalLight('#fff4e4', 2.0);
  sol.position.set(-150, 260, 120);
  sol.castShadow = true;
  sol.shadow.mapSize.setScalar(liviano ? 2048 : 4096);
  Object.assign(sol.shadow.camera, { left: -135, right: 135, top: 110, bottom: -110, near: 50, far: 700 });
  sol.shadow.bias = -0.0004;
  sol.shadow.normalBias = 0.06;
  sol.shadow.radius = 2.5;
  sol.shadow.camera.layers.enable(SOMBRA_GENTE); // la gente hace sombra con un muñeco más simple
  scene.add(sol);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minPolarAngle = 0.12;
  controls.maxPolarAngle = Math.PI / 2 - 0.36;
  controls.minDistance = 30;
  controls.maxDistance = 1400;
  controls.zoomToCursor = true;
  controls.screenSpacePanning = false;
  controls.autoRotateSpeed = 0.35;

  // con la barra espaciadora apretada, arrastrar con el botón izquierdo mueve en vez de girar, igual
  // que con Mayús. Solo con el mouse sobre la maqueta y fuera de un campo de texto: si no, el espacio
  // sigue siendo el de siempre (escribir, apretar un botón con el teclado)
  let espacio = false;
  let sobreMaqueta = false;
  // con cada movimiento y no al entrar: si la página carga con el mouse ya encima, no hay "entrar"
  window.addEventListener('pointermove', (e) => (sobreMaqueta = e.target === canvas), { passive: true });
  document.addEventListener('pointerleave', () => (sobreMaqueta = false));
  const soltarEspacio = () => {
    if (!espacio) return;
    espacio = false;
    controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
    canvas.classList.remove('mover');
  };
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if (!espacio && !sobreMaqueta) return;
    e.preventDefault(); // ni bajar la página ni apretar el botón que tenga el foco
    if (espacio) return;
    espacio = true;
    controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
    canvas.classList.add('mover');
  });
  window.addEventListener('keyup', (e) => {
    if (e.code !== 'Space' || !espacio) return;
    e.preventDefault();
    soltarEspacio();
  });
  window.addEventListener('blur', soltarEspacio);

  // --- pos-proceso
  const rt = new THREE.WebGLRenderTarget(4, 4, { samples: 4, type: THREE.HalfFloatType, depthBuffer: true });
  const post = new THREE.ShaderMaterial({
    defines: { TAPS: liviano ? 14 : 28 },
    uniforms: {
      tDiffuse: { value: rt.texture },
      uPx: { value: new THREE.Vector2() },
      uFocus: { value: 0.5 },
      uBand: { value: 0.12 },
      uMax: { value: 0 },
      uSat: { value: 1.12 },
    },
    vertexShader: POST_VERT,
    fragmentShader: POST_FRAG,
    depthTest: false,
    depthWrite: false,
  });
  const postScene = new THREE.Scene();
  const tri = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), post);
  tri.frustumCulled = false;
  postScene.add(tri);
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  let W = 1;
  let H = 1;
  const libre = { izq: 0, der: 0, arriba: 0, abajo: 0 };
  let sucio = true;
  let sombras = true;
  let distRef = 400;

  function aplicarVista() {
    // el centro de la escena va al centro de lo que no tapan los paneles
    const cx = (libre.izq + (W - libre.der)) / 2;
    const cy = (libre.arriba + (H - libre.abajo)) / 2;
    camera.aspect = W / H;
    camera.setViewOffset(W, H, W / 2 - cx, H / 2 - cy, W, H);
    camera.updateProjectionMatrix();
  }

  function medir() {
    const r = canvas.getBoundingClientRect();
    W = Math.max(1, Math.round(r.width));
    H = Math.max(1, Math.round(r.height));
    renderer.setSize(W, H, false);
    rt.setSize(Math.round(W * dpr), Math.round(H * dpr));
    post.uniforms.uPx.value.set(1 / (W * dpr), 1 / (H * dpr));
    aplicarVista();
    sucio = true;
  }
  new ResizeObserver(medir).observe(canvas);

  // --- la calidad (ver CALIDAD)
  const fija = CALIDAD.findIndex((c) => c.nombre === new URLSearchParams(location.search).get('calidad'));
  const auto = fija < 0;
  let nivel = 0;
  const oyentes = [];
  function ponerCalidad(n) {
    nivel = n;
    const c = CALIDAD[n];
    dpr = Math.max(Math.min(c.minimo, DPR), DPR * c.escala);
    renderer.setPixelRatio(dpr);
    if (rt.samples !== c.muestras) {
      rt.samples = c.muestras;
      rt.dispose(); // se vuelve a armar, con las muestras nuevas, al dibujar
    }
    post.defines.TAPS = Math.min(c.taps, liviano ? 14 : 28);
    post.needsUpdate = true;
    if (n >= 2 && sol.shadow.mapSize.x > 2048) {
      sol.shadow.mapSize.setScalar(2048);
      sol.shadow.map?.dispose();
      sol.shadow.map = null;
    }
    medir();
    renderer.shadowMap.needsUpdate = true;
    for (const f of oyentes) f(n);
  }
  if (fija > 0) ponerCalidad(fija);

  // mira cuánto tarda cada cuadro, solo entre cuadros dibujados seguidos (la maqueta quieta no se dibuja)
  const tiempos = [];
  let saltar = VIGILAR.descanso; // al principio se compilan cosas: esos cuadros no cuentan
  let medianaAntes = 0;
  let rendida = false; // si bajar no hizo más rápidos los cuadros, no es la placa de video: no baja más
  function vigilar(ms) {
    if (ms > 250) return; // la pestaña estuvo escondida
    if (saltar > 0) {
      saltar--;
      return;
    }
    tiempos.push(ms);
    if (tiempos.length < VIGILAR.cuadros) return;
    tiempos.sort((x, y) => x - y);
    const mediana = tiempos[tiempos.length >> 1];
    tiempos.length = 0;
    if (mediana <= VIGILAR.lento) return;
    // lo que tarda no depende de cuánto se dibuja (la compu, o el navegador que ahorra batería y
    // dibuja a 30 cuadros por segundo): bajar más solo empeora cómo se ve
    if (medianaAntes && mediana > medianaAntes * 0.9) {
      rendida = true;
      return;
    }
    medianaAntes = mediana;
    ponerCalidad(nivel + 1);
    saltar = VIGILAR.descanso;
  }

  /** Dónde poner la cámara para que entre una caja de w × d × h metros vista con esa elevación. */
  function encuadre({ w, d, h = 0, elev, az = 0, centro = [0, 0, 0], aire = 1.08 }) {
    const fw = Math.max(120, W - libre.izq - libre.der);
    const fh = Math.max(120, H - libre.arriba - libre.abajo);
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const e = THREE.MathUtils.degToRad(elev);
    const ancho = Math.abs(Math.cos(az)) * w + Math.abs(Math.sin(az)) * d;
    const fondo = Math.abs(Math.sin(az)) * w + Math.abs(Math.cos(az)) * d;
    const dH = ancho / 2 / ((tan * fw) / H);
    const dV = (fondo * Math.sin(e) + h * Math.cos(e)) / 2 / ((tan * fh) / H);
    return { centro, az, pol: Math.PI / 2 - e, dist: Math.max(dH, dV) * aire };
  }

  const esf = new THREE.Spherical();
  const v = new THREE.Vector3();
  function poner({ centro, az, pol, dist }) {
    controls.target.set(...centro);
    esf.set(dist, pol, az);
    camera.position.setFromSpherical(esf).add(controls.target);
    controls.update();
    sucio = true;
  }

  let vuelo = null;
  /** `ref`: si la distancia de llegada pasa a ser la "vista completa" con la que se mide el desenfoque. */
  function volar(dest, ms = 1400, ref = true) {
    if (ref) distRef = dest.dist;
    if (quieto || ms <= 0) {
      vuelo = null;
      poner(dest);
      return;
    }
    v.copy(camera.position).sub(controls.target);
    esf.setFromVector3(v);
    let dAz = dest.az - esf.theta;
    dAz = Math.atan2(Math.sin(dAz), Math.cos(dAz));
    vuelo = {
      t0: performance.now(),
      ms,
      de: { c: controls.target.toArray(), az: esf.theta, pol: esf.phi, dist: esf.radius },
      a: { c: dest.centro, az: esf.theta + dAz, pol: dest.pol, dist: dest.dist },
    };
  }
  controls.addEventListener('start', () => {
    vuelo = null;
    controls.autoRotate = false;
  });
  controls.addEventListener('change', () => {
    sucio = true;
  });

  const alRender = [];
  const alTick = [];
  const mezcla = (a, b, t) => a + (b - a) * t;

  let previo = 0;
  let dibujoPrevio = false;
  function cuadro(ahora) {
    requestAnimationFrame(cuadro);
    const dibujo = dibujar(ahora);
    if (auto && !rendida && dibujo && dibujoPrevio && nivel < CALIDAD.length - 1) vigilar(ahora - previo);
    previo = ahora;
    dibujoPrevio = dibujo;
  }

  function dibujar(ahora) {
    let vivo = false;
    for (const f of alTick) if (f(ahora)) vivo = true;
    if (vivo && sombras) renderer.shadowMap.needsUpdate = true;
    if (vuelo) {
      const t = Math.min(1, (ahora - vuelo.t0) / vuelo.ms);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      const { de, a } = vuelo;
      poner({
        centro: [0, 1, 2].map((i) => mezcla(de.c[i], a.c[i], e)),
        az: mezcla(de.az, a.az, e),
        pol: mezcla(de.pol, a.pol, e),
        dist: mezcla(de.dist, a.dist, e),
      });
      if (t >= 1) vuelo = null;
      vivo = true;
    } else if (controls.update()) {
      vivo = true;
    }
    if (!vivo && !sucio) return false;
    sucio = false;

    // foco donde mira la cámara; de cerca casi no se desenfoca, para poder mirar a la gente
    const dist = camera.position.distanceTo(controls.target);
    v.copy(controls.target).project(camera);
    const u = post.uniforms;
    u.uFocus.value = THREE.MathUtils.clamp(v.y * 0.5 + 0.5, 0.2, 0.8);
    const lejos = THREE.MathUtils.clamp(dist / distRef, 0.12, 1.25);
    u.uMax.value = (liviano ? 4.5 : 6.5) * dpr * lejos * Math.min(1.3, H / 800);
    u.uBand.value = mezcla(0.3, 0.1, THREE.MathUtils.clamp(lejos, 0, 1));

    renderer.setRenderTarget(rt);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(postScene, postCam);
    for (const f of alRender) f(camera, W, H);
    return true;
  }

  const rayo = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  return {
    scene,
    camera,
    controls,
    renderer,
    /** Las luces del día, para que la noche las cambie (ver noche.js). */
    luces: { cielo, sol },
    aniso: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
    /** La calidad: `nivel` (0 alta, 1 media, 2 baja, 3 mínima) y `alCambiar(f)`, que llama a f(nivel) ya si no es la alta. */
    calidad: {
      get nivel() {
        return nivel;
      },
      get nombre() {
        return CALIDAD[nivel].nombre;
      },
      alCambiar(f) {
        oyentes.push(f);
        if (nivel) f(nivel);
      },
      poner: ponerCalidad,
    },
    empezar() {
      medir();
      requestAnimationFrame(cuadro);
    },
    /** Píxeles que tapan los paneles en cada borde. */
    margenes(m) {
      Object.assign(libre, m);
      aplicarVista();
      sucio = true;
    },
    encuadre,
    poner(dest) {
      distRef = dest.dist;
      poner(dest);
    },
    volar,
    /** Vuela hasta mirar de cerca un punto, desde el mismo lado en que ya está la cámara. */
    acercarA(centro, dist, ms = 1300, alzar = 0) {
      v.copy(camera.position).sub(controls.target);
      esf.setFromVector3(v);
      const az = esf.theta;
      const pol = THREE.MathUtils.clamp(esf.phi, 0.85, 1.05);
      // `alzar`: cuántos píxeles más arriba del centro tiene que quedar el punto (deja lugar abajo)
      const m = alzar / this.pxPorMetro(dist);
      const c = [centro[0] + Math.cos(pol) * Math.sin(az) * m, centro[1] - Math.sin(pol) * m, centro[2] + Math.cos(pol) * Math.cos(az) * m];
      volar({ centro: c, az, pol, dist }, ms, false);
    },
    /** Cuántos píxeles ocupa un metro, mirado de frente, a esa distancia. */
    pxPorMetro(dist) {
      return H / (2 * dist * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
    },
    girarSolo(si) {
      controls.autoRotate = si && !quieto;
      sucio = true;
    },
    acercar(k) {
      v.copy(camera.position).sub(controls.target);
      const d = THREE.MathUtils.clamp(v.length() * k, controls.minDistance, controls.maxDistance);
      camera.position.copy(controls.target).add(v.setLength(d));
      sucio = true;
    },
    pedir() {
      sucio = true;
    },
    /** La curva de tono del pos-proceso (de noche, Neutral: baja lo que se pasa de blanco, sin tocar los colores). */
    tono(t) {
      if (renderer.toneMapping === t) return;
      renderer.toneMapping = t;
      post.needsUpdate = true;
      sucio = true;
    },
    sombras(si) {
      sombras = si;
      renderer.shadowMap.needsUpdate = true;
      sucio = true;
    },
    /**
     * Compila de antemano los shaders de todo lo que hay en la escena, también lo escondido (las
     * piezas que todavía no cayeron): si no, se compilan la primera vez que aparecen y la animación
     * se traba. Las sombras y el pos-proceso se arman con un cuadro dibujado con todo a la vista,
     * que no llega a verse: en el mismo turno se dibuja encima el cuadro de verdad.
     */
    async precompilar() {
      const mostrar = () => {
        const ocultos = [];
        scene.traverse((o) => {
          if (!o.visible) {
            ocultos.push(o);
            o.visible = true;
          }
        });
        return () => ocultos.forEach((o) => (o.visible = false));
      };
      let volver = mostrar();
      const listo = renderer.compileAsync(scene, camera);
      volver();
      await listo;
      volver = mostrar();
      renderer.shadowMap.needsUpdate = true;
      renderer.setRenderTarget(rt);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(postScene, postCam);
      volver();
      renderer.shadowMap.needsUpdate = true;
      sucio = true;
      dibujar(performance.now());
    },
    /** Un cuadro a mano, con la hora que se le pase (para probar sin esperar al navegador). */
    dibujar(ahora) {
      sucio = true;
      dibujar(ahora);
    },
    alTick: (f) => alTick.push(f),
    alRender: (f) => alRender.push(f),
    /** Rayo desde un punto de la pantalla (coordenadas del canvas en px CSS). */
    rayo(x, y) {
      ndc.set((x / W) * 2 - 1, -(y / H) * 2 + 1);
      rayo.setFromCamera(ndc, camera);
      return rayo.ray;
    },
    /** Punto del mundo → px CSS dentro del canvas. Devuelve false si queda detrás. */
    aPantalla(p, out) {
      v.copy(p).project(camera);
      out.x = (v.x * 0.5 + 0.5) * W;
      out.y = (-v.y * 0.5 + 0.5) * H;
      return v.z < 1;
    },
    get tam() {
      return { W, H };
    },
  };
}
