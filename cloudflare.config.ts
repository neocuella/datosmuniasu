// Publicación en Cloudflare (Worker solo con archivos estáticos): sirve dist/ en
// datosmuniasu.rickovelar.com. `npm run deploy` arma la página y la publica con el CLI `cf`.
// Sin import de "cf/config": defineConfig solo devuelve el objeto, así no hace falta instalar `cf`
// en el proyecto (se usa el que está instalado en la máquina).
export default {
  worker: {
    name: 'datosmuniasu',
    compatibilityDate: '2026-12-01',
    domains: ['datosmuniasu.rickovelar.com'],
    workersDev: false,
    previewUrls: false,
  },
};
