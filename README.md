# ¿Cuántos trabajan y cuánto cobran en la Muni de Asunción?

Toda la gente que cobra de la Municipalidad de Asunción, parada en la cancha del Defensores del
Chaco: un muñequito por persona, mes por mes, con la planilla de salarios que la Municipalidad
publica en su portal de datos abiertos, [HESAKA](https://www.asuncion.gov.py/hesaka).

![La planilla de la Municipalidad en la cancha del Defensores del Chaco](docs/sitio.jpg)

> **Es un proyecto educativo.** Todo lo que muestra sale de datos reales que publica la
> Municipalidad de Asunción, **salvo quiénes son mujeres y quiénes hombres**: la planilla no lo dice,
> así que se deduce del nombre de pila. Es una estimación y puede tener errores con una persona en
> particular; sirve para mirar el conjunto. Cómo se hace está en
> [`data/README.md`](data/README.md#mujeres-y-hombres-una-estimación).

## Qué se puede ver

- Cada planilla mensual desde enero de 2018 hasta la última publicada, y los totales de los años
  anteriores que solo tienen resumen anual.
- Siete hojas para mirar la planilla de distintas maneras: vínculo, sueldo, antigüedad, cargo,
  dependencia, mujeres y hombres, y "antes y ahora" (quién cobra más o menos que en otro año).
- En la cancha, una persona por metro cuadrado; en la gradería, una por butaca.
- Un buscador por nombre y la ficha de cada persona, con lo que cobró concepto por concepto.

Los nombres son los que publica la Municipalidad. Las cédulas no se muestran y no están en este
repositorio.

## Cómo correrlo

Hace falta [Node.js](https://nodejs.org) 20.11 o más nuevo. Los datos ya vienen armados en
`public/data/`, así que para ver el sitio no hace falta nada más.

```bash
npm install
```

```bash
npm run dev
```

Se abre en <http://localhost:5183>. Para armar la versión para publicar:

```bash
npm run build
```

Queda en `dist/`: es un sitio estático, sin servidor, que se puede subir tal cual a cualquier
hosting de archivos (GitHub Pages, Netlify, un bucket) y funciona también dentro de una subcarpeta.

Antes de publicarlo, completá en `package.json`:

- `homepage`: la dirección pública del sitio (por ejemplo `https://usuario.github.io/repo/`). De ahí
  salen las direcciones completas de la imagen que aparece al compartir el enlace
  (`public/compartir.jpg`), del canónico y de los datos estructurados para buscadores. Sin ella
  quedan relativas, y Facebook, X o WhatsApp no muestran la imagen.
- `bugs.url`: la dirección de los issues del repositorio (por ejemplo
  `https://github.com/usuario/repo/issues`), para el enlace a los comentarios de "Sobre los datos".
  Sin ella, ese enlace no aparece.
- `author`: tu nombre (`name`) y, si querés, tu perfil en X (`url`), para el "Hecho por" de "Sobre
  los datos": con el perfil de X dice tu usuario de X; sin él, tu nombre. Sin `author`, no aparece.

## De dónde salen los datos

HESAKA publica cada planilla mensual y cada resumen anual como un PDF del que no se puede copiar el
texto. Los scripts de `scripts/` bajan esos PDF, reconocen cada letra por el dibujo de su contorno,
arman una tabla por planilla y, al final, juntan todo en los archivos que lee el sitio. El detalle
(qué publica HESAKA, qué se verificó y cómo se arma cada número) está en
[`data/README.md`](data/README.md).

Para rehacerlos hace falta Python 3 (se usó 3.15). Los PDF pesan unos 240 MB.

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
```

```bash
.venv/bin/python scripts/download_hesaka.py
```

```bash
.venv/bin/python scripts/build_glyph_db.py
```

```bash
.venv/bin/python scripts/extract.py
```

```bash
.venv/bin/python scripts/build_dataset.py
```

El barrio alrededor del estadio sale de OpenStreetMap y se arma aparte (usa `curl`):

```bash
python3 scripts/build_barrio.py
```

El visor nuevo de HESAKA solo ofrece el último mes publicado, en un CSV que trae la cédula de cada
persona. Ese CSV no está en el repositorio: `download_hesaka.py` baja el del momento en que se
corre, y los meses que ya no están en el visor (y todavía no salieron en PDF) solo están en los
archivos ya armados de `public/data/`.

## Qué hay en cada carpeta

| Carpeta | Qué hay |
| --- | --- |
| `index.html`, `src/` | El sitio, en JavaScript sin framework: la escena 3D con [three.js](https://threejs.org) en `src/scene/`, los datos y las hojas en `src/lib/`, y el resto en `src/main.js` y `src/styles.css` |
| `public/data/` | Lo que lee el sitio, ya armado: `muni.json` (las personas, el último mes y la serie de cada mes), `meses/` (los otros meses), `inicio.json` (las medidas del estadio, para dibujarlo antes), `desglose/` (la ficha de cada persona) y `barrio.json` (el mapa) |
| `public/` | Lo que se publica tal cual: los íconos, la imagen para compartir el enlace, `robots.txt`, `llms.txt` (qué es el sitio y cómo son sus datos, en texto, para buscadores y asistentes) y `_headers` (que el navegador guarde un año los archivos de `assets/`, que cambian de nombre cuando cambian) |
| `scripts/` | Los scripts de Python que bajan los PDF, los leen y arman los datos |
| `data/` | Las listas hechas a mano para este sitio (nombres de pila → mujer u hombre, medidas del estadio), la lista de archivos bajados con su sha256 y [`data/README.md`](data/README.md), que explica los datos |
| `docs/` | Las imágenes de este README |

## Comentarios y errores

¿Encontraste un error, una persona mal estimada como mujer u hombre, o tenés una idea? Contalo en
un [issue](../../issues/new/choose): hay un formulario para comentarios y otro para errores en los
datos. Los issues son públicos: no pongas cédulas ni datos personales.

Las preguntas sobre la planilla oficial en sí van a la Municipalidad, en
[HESAKA](https://www.asuncion.gov.py/hesaka).

El sitio lleva a esos formularios desde "Sobre los datos" (con `bugs.url`, más arriba).

## Licencia y créditos

- El código, bajo licencia [MIT](LICENSE).
- La planilla de salarios es información pública de la Municipalidad de Asunción, publicada en
  [HESAKA](https://www.asuncion.gov.py/hesaka).
- El mapa del barrio (`public/data/barrio.json`) y el contorno del estadio salen de
  [OpenStreetMap](https://www.openstreetmap.org/copyright): © colaboradores de OpenStreetMap,
  bajo licencia ODbL.
- La tipografía [Geist](https://vercel.com/font), bajo SIL Open Font License
  ([`src/fonts/OFL-Geist.txt`](src/fonts/OFL-Geist.txt)).
- Para verificar la lectura de los PDF se comparó con
  [DiegoYegros/planillas-muni-asuncion](https://github.com/DiegoYegros/planillas-muni-asuncion).
