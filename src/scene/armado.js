// El armado de la portada: al cargar, la maqueta no aparece de golpe, se arma. Primero cae la resma
// de base; después las tribunas, en gajos, de la platea para los dos lados hasta preferencias, y
// las torres. Con el estadio ya armado baja la cancha, como una hoja que cae planeando adentro, y
// sobre ella los arcos y los banderines. Al final las torres se prenden de a una, con un parpadeo.
// Mientras tanto, las casas del barrio caen de adentro para afuera (ver barrio.js).
// Con "reducir movimiento", nada: la maqueta ya está armada.

import * as THREE from 'three';

import { CHISPA, curva } from './noche.js';

/** Cuándo empieza cada cosa (segundos desde el principio), desde qué altura cae (m) y cuánto tarda. */
const ARMADO = {
  base: { t: 0, alto: 12, dura: 0.5 },
  gajos: { t: 0.5, barrido: 1.7, alto: 36, dura: 0.6 }, // terminan de caer a los 2,9 s
  torres: { t: 2.3, cada: 0.14, alto: 30, dura: 0.6 },
  cancha: { t: 2.95, alto: 22, dura: 1.15 }, // con el estadio ya armado
  arcos: { t: 4.0, cada: 0.15, alto: 8, dura: 0.45 },
  banderines: { t: 4.25, cada: 0.08, alto: 6, dura: 0.4 },
  luces: { t: 4.7, cada: 0.22 },
  barrio: { t: 1.2, piso: 0.7 },
};

const ATERRIZA = 0.72; // de la caída, la parte que es caída; el resto es el saltito al llegar
const q = new THREE.Quaternion();

/**
 * `est`: lo que devuelve buildStadium. `noche`: lo que devuelve crearNoche. Devuelve `barrio(b)`,
 * para cuando llega el barrio, y `apurar()`, para cuando se entra a la cancha antes de que termine.
 * Con `esperar`, no arranca hasta `arrancar()`: así no se traba a la mitad mientras todavía llega y
 * se arma lo demás (la planilla, el barrio, los shaders).
 */
export function crearArmado(stage, est, noche, { quieto = false, pausado = false, esperar = false } = {}) {
  if (quieto) return { barrio() {}, apurar() {}, arrancar() {} };
  const { scene } = stage;
  const P = est.piezas;
  const piezas = [];
  /** `papel`: planea, se mece y se apoya; si no, cae como una piedra y rebota un poquito. */
  const pieza = (obj, t, { alto, dura }, { papel = false, giro = 0 } = {}) => {
    const a = Math.random() * Math.PI * 2;
    // lo más lejos que llega del punto donde se apoya: al inclinarse, ninguna punta baja del piso
    const caja = new THREE.Box3().setFromObject(obj);
    const lejos = (k) => Math.max(Math.abs(caja.min[k] - obj.position[k]), Math.abs(caja.max[k] - obj.position[k]));
    const radio = Math.max(1, Math.hypot(lejos('x'), lejos('z')));
    piezas.push({
      radio,
      obj,
      t,
      alto,
      dura,
      papel,
      giro,
      pos: obj.position.clone(),
      quat: obj.quaternion.clone(),
      eje: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)),
    });
    obj.visible = false;
  };

  pieza(P.base, ARMADO.base.t, ARMADO.base);
  pieza(P.cancha, ARMADO.cancha.t, ARMADO.cancha, { papel: true, giro: 0.1 });
  // los gajos: de la platea (z < 0, ángulo -90°) para los dos lados, hasta preferencias
  const G = ARMADO.gajos;
  P.tribunas.visible = false;
  for (const g of P.gajos) {
    const lejos = Math.abs(Math.atan2(Math.sin(g.userData.angulo + Math.PI / 2), Math.cos(g.userData.angulo + Math.PI / 2))) / Math.PI;
    scene.add(g);
    pieza(g, G.t + lejos * G.barrido + Math.random() * 0.08, G, { giro: 0.12 });
  }
  P.arcos.forEach((o, i) => pieza(o, ARMADO.arcos.t + i * ARMADO.arcos.cada, ARMADO.arcos));
  P.banderines.forEach((o, i) => pieza(o, ARMADO.banderines.t + i * ARMADO.banderines.cada, ARMADO.banderines));
  P.torres.forEach((o, i) => pieza(o, ARMADO.torres.t + i * ARMADO.torres.cada, ARMADO.torres, { giro: 0.05 }));
  const torres = P.torres.length;
  const finLuces = ARMADO.luces.t + (torres - 1) * ARMADO.luces.cada + CHISPA.at(-1)[0];
  noche.prender(0);
  noche.luna(1);

  let caida = null; // la del barrio, cuando llega
  let tBarrio = 0;
  let reloj = 0;
  let antes = 0;
  let vel = pausado ? 0 : 1; // pausado: para revisarlo cuadro por cuadro, con `ir(t)`
  let estadio = true; // ¿falta terminar el estadio?
  let espera = esperar && !pausado;

  function mover(p, t) {
    const u = (t - p.t) / p.dura;
    const { obj } = p;
    if (u < 0) return false;
    obj.visible = true;
    if (u >= 1) {
      obj.position.copy(p.pos);
      obj.quaternion.copy(p.quat);
      return true;
    }
    let y;
    let ang;
    if (p.papel) {
      y = p.alto * Math.pow(1 - u, 3);
      ang = p.giro * Math.sin(u * Math.PI * 2.5) * (1 - u);
    } else if (u < ATERRIZA) {
      const v = u / ATERRIZA;
      y = p.alto * (1 - v * v);
      ang = p.giro * (1 - v);
    } else {
      const w = Math.sin((Math.PI * (u - ATERRIZA)) / (1 - ATERRIZA));
      y = Math.min(0.6, p.alto * 0.025) * w;
      ang = -p.giro * 0.2 * w;
    }
    ang = THREE.MathUtils.clamp(ang, -y / p.radio, y / p.radio);
    obj.position.copy(p.pos);
    obj.position.y += y;
    obj.quaternion.copy(p.quat).premultiply(q.setFromAxisAngle(p.eje, ang));
    return false;
  }

  /** Vuelve a las tribunas enteras, que se dibujan de una. */
  function terminarEstadio() {
    estadio = false;
    for (const g of P.gajos) {
      scene.remove(g);
      g.traverse((o) => o.isMesh && o.geometry.dispose());
    }
    P.gajos.length = 0;
    P.tribunas.visible = true;
    noche.prender(1);
    noche.luna(0);
  }

  stage.alTick((ahora) => {
    if (espera || (!estadio && !caida)) return false;
    // un reloj propio: no salta si la pestaña estuvo escondida, y se puede apurar
    const dt = antes ? Math.min(0.1, (ahora - antes) / 1000) : 0;
    antes = ahora;
    reloj += dt * vel;
    if (estadio) {
      let listas = 0;
      for (const p of piezas) if (mover(p, reloj)) listas++;
      for (let i = 0; i < torres; i++) noche.prender(curva(CHISPA, reloj - ARMADO.luces.t - i * ARMADO.luces.cada), i);
      // la luna de más se va a medida que se prenden las torres
      noche.luna(1 - THREE.MathUtils.smoothstep(reloj, ARMADO.luces.t, finLuces));
      if (listas === piezas.length && reloj >= finLuces) terminarEstadio();
    }
    if (caida) {
      const t = reloj - tBarrio;
      caida.ver.value = THREE.MathUtils.clamp(t / ARMADO.barrio.piso, 0, 1);
      caida.reloj.value = t - ARMADO.barrio.piso * 0.5;
      if (caida.reloj.value >= caida.fin) {
        caida.reloj.value = 1e6;
        caida.ver.value = 1;
        caida = null;
      }
    }
    return true;
  });

  return {
    /** El barrio llega cuando llega: si es tarde, cae igual, desde que llegó. */
    barrio(b) {
      caida = b.caida;
      tBarrio = Math.max(ARMADO.barrio.t, reloj);
      caida.ver.value = 0;
      caida.reloj.value = -1;
    },
    /** Que empiece (con `esperar`). */
    arrancar() {
      if (!espera) return;
      espera = false;
      stage.pedir();
    },
    /** Al entrar a la cancha antes de que termine: lo que falta, más rápido. */
    apurar() {
      if (vel) vel = 3;
    },
    /** Para revisarlo: salta al segundo `t` (solo hacia adelante) y dibuja. */
    ir(t) {
      reloj = t;
      stage.pedir();
    },
  };
}
