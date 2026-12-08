import { readFileSync, readdirSync } from 'node:fs';
import { defineConfig } from 'vite';
import { ShaderChunk } from 'three/src/renderers/shaders/ShaderChunk.js';
import { ShaderLib } from 'three/src/renderers/shaders/ShaderLib.js';

// La dirección pública del sitio sale de "homepage" en package.json (por ejemplo
// https://usuario.github.io/repo/). Con ella, index.html lleva direcciones completas para compartir
// el enlace (la imagen de vista previa, el canónico) y para los buscadores. Sin ella, las
// direcciones quedan relativas y se sacan las que solo sirven completas.
function direccionDelSitio() {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8'));
  const sitio = (pkg.homepage || '').replace(/\/+$/, '');
  return {
    name: 'direccion-del-sitio',
    transformIndexHtml: {
      order: 'pre', // antes de que Vite busque sus propias %VARIABLES% en el HTML
      handler(html) {
        if (sitio) return html.replaceAll('%SITIO%', sitio);
        return html
          .replace(/^.*(rel="canonical"|property="og:url").*\n/gm, '')
          .replaceAll('%SITIO%/', './');
      },
    },
  };
}

// three.js trae el código de los shaders de todos sus materiales, se usen o no: unos 70 KB de texto.
// Este paso deja solo los de los materiales que aparecen en src/ (más los que el renderer usa por su
// cuenta: sombras y fondos) y los pedazos que incluyen los shaders propios del sitio. Si un material
// nuevo necesitara uno de los que se sacan, la consola lo dice al compilar el shader (con npm run dev,
// la lista se arma al arrancar: después de sumar un material, hay que reiniciarlo).
const SHADER_DE = {
  // la tabla de three.js (src/renderers/webgl/WebGLPrograms.js): qué shader usa cada material
  MeshDepthMaterial: 'depth', MeshDistanceMaterial: 'distance', MeshNormalMaterial: 'normal',
  MeshBasicMaterial: 'basic', MeshLambertMaterial: 'lambert', MeshPhongMaterial: 'phong',
  MeshToonMaterial: 'toon', MeshStandardMaterial: 'physical', MeshPhysicalMaterial: 'physical',
  MeshMatcapMaterial: 'matcap', LineBasicMaterial: 'basic', LineDashedMaterial: 'dashed',
  PointsMaterial: 'points', ShadowMaterial: 'shadow', SpriteMaterial: 'sprite',
};
const SIEMPRE = ['depth', 'distance', 'background', 'backgroundCube', 'cube', 'equirect'];
// los que el renderer agrega por su cuenta a todos los shaders (src/renderers/webgl/WebGLProgram.js)
const AGREGADOS = ['tonemapping_pars_fragment', 'colorspace_pars_fragment'];

function shadersUsados(dir) {
  const fuente = readdirSync(dir, { recursive: true })
    .filter((f) => f.endsWith('.js'))
    .map((f) => readFileSync(new URL(f, dir), 'utf-8'))
    .join('\n');
  const quedan = new Set();
  const sumar = (texto) => {
    for (const [, n] of texto.matchAll(/#include +<([\w./]+)>/g)) {
      if (quedan.has(n) || !(n in ShaderChunk)) continue;
      quedan.add(n);
      sumar(ShaderChunk[n]);
    }
  };
  const libs = new Set(SIEMPRE);
  for (const [, m] of fuente.matchAll(/\b(\w+Material)\b/g)) if (SHADER_DE[m]) libs.add(SHADER_DE[m]);
  const textos = [...AGREGADOS.map((n) => ShaderChunk[n]), fuente]; // fuente: los shaders propios
  for (const k of libs) textos.push(ShaderLib[k].vertexShader, ShaderLib[k].fragmentShader);
  for (const t of textos) {
    for (const n in ShaderChunk) if (ShaderChunk[n] === t) quedan.add(n);
    sumar(t);
  }
  return quedan;
}

function recortarShaders() {
  let quedan;
  return {
    name: 'recortar-shaders',
    buildStart() {
      quedan = shadersUsados(new URL('./src/', import.meta.url));
    },
    transform(code, id) {
      if (!id.split('?')[0].replaceAll('\\', '/').endsWith('/three/build/three.module.js')) return;
      let sacados = 0;
      const nuevo = code.replace(/^const ShaderChunk = \{\n[\s\S]*?\n\};$/m, (bloque) =>
        bloque.replace(/^(\t(\w+): )[\w$]+(,?)$/gm, (linea, antes, nombre, coma) => {
          if (quedan.has(nombre)) return linea;
          sacados++;
          return `${antes}${JSON.stringify(`#error falta el shader ${nombre} de three.js: lo saca vite.config.js`)}${coma}`;
        }),
      );
      if (!sacados) this.warn('no encontré los shaders de three.js: quedan todos');
      return { code: nuevo, map: null }; // cada línea queda donde estaba
    },
  };
}

// Sitio estático: todo lo que muestra sale de public/data/muni.json (ver scripts/build_dataset.py).
export default defineConfig({
  base: './',
  plugins: [direccionDelSitio(), recortarShaders()],
  // three.js sin empaquetar aparte, para que el recorte de shaders corra también con npm run dev
  optimizeDeps: { exclude: ['three'] },
  server: { port: 5183, strictPort: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
