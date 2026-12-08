// El retrato de la figurita: el mismo muñequito de la cancha, solo y de cerca, de tres cuartos.
// Tiene su propio renderer chiquito (con fondo transparente, así se ve el dibujo de la figurita
// detrás) y se crea recién la primera vez que alguien mira una ficha.

import * as THREE from 'three';
import { figura, materialFigura } from './people.js';

export const RETRATO = { w: 480, h: 440 }; // px del dibujo: el doble de lo que ocupa en la figurita

export function crearRetrato() {
  let renderer = null;
  let scene;
  let camera;
  let mesh;
  let attrs;
  let ultimo = '';

  function armar() {
    const canvas = document.createElement('canvas');
    canvas.width = RETRATO.w;
    canvas.height = RETRATO.h;
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(RETRATO.w, RETRATO.h, false);
    renderer.setClearColor(0x000000, 0);

    scene = new THREE.Scene();
    // la misma luz que la cancha, más una luz de contra que despega al muñeco del fondo
    scene.add(new THREE.HemisphereLight('#f1f6ff', '#d9d3c6', 1.5));
    const sol = new THREE.DirectionalLight('#fff4e4', 2.1);
    sol.position.set(-2, 3.2, 3);
    scene.add(sol);
    const contra = new THREE.DirectionalLight('#ffffff', 0.9);
    contra.position.set(2.5, 2, -2);
    scene.add(contra);

    const geo = figura();
    attrs = {
      aSkin: new THREE.InstancedBufferAttribute(new Float32Array(3), 3),
      aHair: new THREE.InstancedBufferAttribute(new Float32Array(3), 3),
      aStyle: new THREE.InstancedBufferAttribute(new Float32Array(1), 1),
      aGroup: new THREE.InstancedBufferAttribute(new Float32Array(1).fill(-1), 1),
    };
    for (const [k, a] of Object.entries(attrs)) geo.setAttribute(k, a);
    mesh = new THREE.InstancedMesh(geo, materialFigura(), 1);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3).fill(1), 3);
    mesh.frustumCulled = false;
    // de tres cuartos, mirando un poco hacia la izquierda de la figurita
    mesh.setMatrixAt(0, new THREE.Matrix4().makeRotationY(-0.5));
    scene.add(mesh);

    // de cerca: cabeza y pecho, sin piernas
    camera = new THREE.PerspectiveCamera(17, RETRATO.w / RETRATO.h, 0.5, 30);
    camera.position.set(0.3, 1.8, 4.3);
    camera.lookAt(0, 1.4, 0);
  }

  /** Dibuja a la persona `p` (lo que da gente.retrato(i)) en el canvas 2D `destino`. */
  function pintar(destino, p) {
    if (!destino) return;
    try {
      if (!renderer) armar();
    } catch (e) {
      console.warn('sin retrato', e);
      return;
    }
    const clave = [...p.piel, ...p.pelo, p.estilo, ...p.remera].join();
    if (clave !== ultimo) {
      attrs.aSkin.array.set(p.piel);
      attrs.aHair.array.set(p.pelo);
      attrs.aStyle.array[0] = p.estilo;
      mesh.instanceColor.array.set(p.remera);
      for (const a of Object.values(attrs)) a.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
      renderer.render(scene, camera);
      ultimo = clave;
    }
    const g = destino.getContext('2d');
    g.clearRect(0, 0, destino.width, destino.height);
    g.drawImage(renderer.domElement, 0, 0, destino.width, destino.height);
  }

  return { pintar };
}
