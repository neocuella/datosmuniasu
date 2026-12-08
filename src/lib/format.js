// Números y fechas como se escriben en Paraguay: punto para los miles, coma para los decimales.

export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'];

export function fmtInt(n) {
  const s = Math.round(Math.abs(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return n < 0 ? `-${s}` : s;
}

export function fmtDec(n, d = 1) {
  const f = Math.pow(10, d);
  const r = Math.round(Math.abs(n) * f) / f;
  const [a, b = ''] = r.toFixed(d).split('.');
  const s = a.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (d ? `,${b}` : '');
  return n < 0 ? `-${s}` : s;
}

export const gs = (n) => `Gs. ${fmtInt(n)}`;

/** 44.027.648.641 → "44.028 millones"; 5.853.962 → "5,9 millones" */
export function millones(n) {
  const m = n / 1e6;
  if (m >= 1000) return `${fmtInt(m)} millones`;
  if (m >= 100) return `${fmtInt(m)} millones`;
  return `${fmtDec(m, 1)} millones`;
}

export const pct = (x, d = 1) => `${fmtDec(x * 100, d)}%`;

/** "2026-10" → "octubre de 2026" */
export function periodoLargo(p) {
  const [y, m] = p.split('-').map(Number);
  return `${MESES[m - 1]} de ${y}`;
}

export const anioDe = (p) => Number(p.slice(0, 4));

/** "JEFE DE UNIDAD" → "Jefe de unidad" */
export function frase(s) {
  if (!s) return '';
  const l = s.toLowerCase();
  return l.charAt(0).toUpperCase() + l.slice(1);
}

// La planilla viene en mayúsculas y sin tildes. Para mostrar, se las devolvemos a las palabras
// que no dejan dudas (no a "secretaria", que puede ser la persona o la oficina).
const TILDES = {
  academico: 'académico', albanil: 'albañil', area: 'área', bailarin: 'bailarín', basico: 'básico', bioquimico: 'bioquímico', botanico: 'botánico',
  contraloria: 'contraloría', defensoria: 'defensoría', economicos: 'económicos', estrategico: 'estratégico',
  fonoaudiologo: 'fonoaudiólogo', fotografo: 'fotógrafo', genero: 'género', generos: 'géneros', guia: 'guía',
  japones: 'japonés', jardin: 'jardín', juridico: 'jurídico', juridicos: 'jurídicos', kinesiologo: 'kinesiólogo',
  maquina: 'máquina', maquinas: 'máquinas', mecanico: 'mecánico', medico: 'médico', metodos: 'métodos', minimo: 'mínimo',
  musico: 'músico', ninez: 'niñez', odontologo: 'odontólogo', omnibus: 'ómnibus', pedagogica: 'pedagógica',
  pedagogico: 'pedagógico', peon: 'peón', policia: 'policía', policlinico: 'policlínico', politicas: 'políticas',
  psicologo: 'psicólogo', publico: 'público', radiologo: 'radiólogo', tecnica: 'técnica', tecnico: 'técnico',
  tecnologia: 'tecnología', tecnologias: 'tecnologías', tecnologo: 'tecnólogo', tipografo: 'tipógrafo', titulo: 'título',
  topografo: 'topógrafo', trafico: 'tráfico', transito: 'tránsito', zoologico: 'zoológico',
};

/** "Policia Municipal de Transito (pmt)" → "Policía Municipal de Tránsito (PMT)" */
export function acentuar(s) {
  return s
    .replace(/[A-Za-zÁÉÍÓÚÑáéíóúñ]+/g, (w) => {
      const l = w.toLowerCase();
      const r = TILDES[l] || (/[^aeiou]ion$/.test(l) ? `${l.slice(0, -3)}ión` : null);
      if (!r) return w;
      if (w.length > 1 && w === w.toUpperCase()) return r.toUpperCase();
      return w[0] === w[0].toUpperCase() ? r[0].toUpperCase() + r.slice(1) : r;
    })
    .replace(/\(([a-z]{2,5})\)/g, (m, a) => `(${a.toUpperCase()})`);
}

const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'da', 'do', 'dos', 'das', 'van', 'von']);

/** "ACOSTA DE BENITEZ, JUAN CARLOS" → "Acosta de Benitez, Juan Carlos". No se le agregan tildes. */
export function nombrePropio(s) {
  return s
    .toLowerCase()
    .split(' ')
    .map((w, i) => (i > 0 && PARTICULAS.has(w) ? w : w.replace(/(^|['-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase())))
    .join(' ');
}
