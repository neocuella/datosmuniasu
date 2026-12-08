# Datos

Todo sale del portal de datos abiertos de la Municipalidad de Asunción, **HESAKA**:
<https://www.asuncion.gov.py/hesaka>

## Qué publica HESAKA y en qué se diferencia cada cosa

| Fuente | Qué es | Una fila es… | Trae | Cubre |
| --- | --- | --- | --- | --- |
| **Planilla mensual** | Un PDF por mes | Un concepto pagado a una persona ese mes | Cédula, nombre, relación laboral, monto, concepto, dependencia, cargo, año de ingreso | 2018-01 → 2026-09 |
| **Archivo** | La misma planilla mensual, de los años viejos, en otra página del portal | Igual que la mensual | Igual que la mensual | 2018 → 2020 |
| **Resumen de salarios anual** | Un PDF por año | Una cédula y un concepto, con 12 columnas (una por mes) y una fila "Total general" por cédula | Solo cédula, concepto y montos. **Sin** nombre, dependencia, cargo ni relación laboral | 2016 → 2025 |
| **Visor** (`hesaka.asuncion.gov.py`) | Aplicación nueva con buscador y descarga CSV | Igual que la mensual | Igual que la mensual | Solo el último mes publicado (octubre de 2026) |

En corto: **archivo = planilla mensual vieja**. La mensual y el resumen anual cuentan la misma
plata de dos maneras: la mensual dice quién es cada persona y dónde trabaja; el resumen deja ver
el año entero por cédula y es lo único que hay para 2016 y 2017.

## Carpetas

| Carpeta | Contenido |
| --- | --- |
| `raw/mensual/AAAA/AAAA-MM.pdf` | Los 105 PDF mensuales, tal cual se bajaron |
| `raw/resumen_anual/resumen_AAAA.pdf` | Los 10 PDF de resumen anual |
| `raw/visor/2026-10/` | CSV y parámetros del visor |
| `raw/manifest.json` | URL, tamaño y sha256 de cada archivo bajado |
| `planillas/planilla_AAAA-MM.csv` | La planilla mensual en CSV: `cedula, nombre, relacion_laboral, monto, concepto, dependencia, cargo, anio_ingreso, pagina` |
| `resumen/resumen_AAAA.csv` | El resumen anual en CSV: `cedula, concepto, m01 … m12` (`__TOTAL__` es la fila "Total general") |
| `referencias.csv` | Medidas de la cancha y butacas del Defensores, con su fuente |
| `nombres_sexo.csv` | Lista armada a mano para este sitio: nombre de pila → `M` (mujer), `H` (hombre), `?` (sirve para los dos) o `X` (no es un nombre). No viene de HESAKA |
| `sexo_a_mano.csv` | Las pocas personas que el nombre no alcanza a decidir (sin nombre de pila, con uno cortado o con uno que en la planilla llevan mujeres y hombres), decididas a mano para este sitio: nombre completo, como lo publica la planilla → `M` o `H`. No viene de HESAKA |
| `external/` | Copia de [DiegoYegros/planillas-muni-asuncion](https://github.com/DiegoYegros/planillas-muni-asuncion), usada solo para comparar |
| `../public/data/muni.json` | Lo que lee el sitio. Trae el nombre de cada persona, como lo publica la planilla, y el sexo estimado por ese nombre; **no trae cédulas** |
| `../public/data/meses/AAAA-MM.json` | La foto de cada mes salvo el último, que ya viene en `muni.json`. El sitio la baja recién al usarla |
| `../public/data/inicio.json` | Lo que el sitio necesita antes que la planilla: las medidas del estadio, para dibujarlo mientras baja `muni.json`, y cuánto pesa `muni.json`, para la barra de carga del botón |
| `../public/data/desglose/AAAA-MM.json` | El desglose de cada persona, concepto por concepto, de cada planilla mensual. El sitio lo baja recién al abrir una ficha |

`raw/mensual/`, `raw/resumen_anual/`, `planillas/`, `resumen/`, `work/` y `external/` no se suben
al repo (pesan cientos de MB y los CSV traen nombres y cédulas): se regeneran con los scripts.
`raw/visor/` tampoco: el CSV del visor trae la cédula de cada persona. Como el visor solo ofrece el
último mes publicado y después ya no se puede volver a bajar, hay que guardarlo aparte.

## Cómo se regenera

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

Los PDF del portal no dejan copiar el texto (las fuentes vienen sin tabla de caracteres). `extract.py`
reconoce cada letra por el dibujo de su contorno (`glyphs.py`, `build_glyph_db.py`,
`glyph_manual.json`) y arma las columnas por posición en la página (`pdftext.py`).

## Qué se verificó

- En los 10 resúmenes anuales, la suma de conceptos de cada cédula coincide con su "Total general".
- El total de cada planilla mensual coincide con el total de ese mes en el resumen anual. Las únicas
  diferencias: 2018-04 (−1,46 %: 34 filas salen impresas como `###` en el PDF) y 2018-12 (+0,70 %).
- Octubre de 2018 a 2025 coincide guaraní por guaraní.
- En los 21 meses que también están en el repo de DiegoYegros, coinciden todas las filas
  (cédula, monto y concepto).

## Qué muestra el sitio

`build_dataset.py` arma, para cada planilla mensual, una persona por cédula: lo que cobró (suma de
todas sus filas del mes) y el vínculo, la dependencia y el cargo de las filas que más plata suman.
Solo la planilla del **último mes** va dentro de `muni.json`, porque el sitio abre ahí; cada uno de
los otros meses va en `meses/AAAA-MM.json` (unos 130 KB, unos 45 KB comprimido) y el sitio lo baja
recién cuando lo usa. Así `muni.json` pesa unos 180 KB comprimido (con los nueve octubres adentro
pesaba 570 KB). Mientras se mira la portada, el sitio ya baja el mismo mes del año anterior (para
quién entró y quién salió) y del primer año (para "Antes y ahora"), así que lo primero que se ve
adentro no espera nada. El estadio se dibuja antes de que llegue la planilla, con las medidas de
`inicio.json`.

Una persona tiene el mismo índice en todos los meses: son 10.977 cédulas distintas en las 105
planillas (10.480 en los octubres). Cada una va con su nombre, tal como figura en su planilla más
reciente (los datos ya son públicos), y sin cédula; el orden se mezcla con una semilla fija.
`muni.json` dice además en qué mes figura cada persona por última vez (`visto`), para que el
buscador lleve a cada persona a su última planilla cuando no está en la que se ve. En los nombres solo se arreglan
letras rotas del PDF (`NU?EZ` → `NUÑEZ`, `ARGÃELLO` → `ARGÜELLO`, `J0RGE` → `JORGE`); no se agregan
tildes. Muchos nombres vienen cortados a 30 letras: si la misma cédula figura con el nombre entero en
otro mes, se usa el entero (684 casos).

Los nombres de las dependencias se unifican con los de los octubres (mismo nombre escrito de varias
formas, o cortado); los de los otros meses se llevan a uno de esos cuando es el mismo nombre cortado
o con un agregado. Quedan aparte unas 16 que solo aparecen fuera de octubre (por ejemplo, FONACIDE).

### Personas con muchas filas

Una persona tiene en promedio unas cuatro filas por mes: el sueldo y cada bonificación, subsidio u
hora extra van en una fila aparte (la planilla los llama *conceptos*; hay 78 rótulos distintos entre
los octubres, muchos abreviados). El sitio las junta así:

- **Lo que cobró** es la suma de todas sus filas. Por eso la cantidad de personas no cuenta a nadie
  dos veces y el total coincide con el de la planilla.
- **Vínculo, dependencia y cargo** son los de las filas que suman más plata.
- **La ficha** muestra el desglose: `desglose/AAAA-MM.json` trae, por persona, cada fila con monto
  mayor a cero, de mayor a menor (`[concepto, monto]`). Si la fila es de otro vínculo u otra
  dependencia que los de la ficha, lleva dos datos más (`[concepto, monto, vínculo, dependencia]`,
  con −1 cuando es el mismo). Cada archivo pesa unos 400 KB (unos 100 KB comprimido; 42 MB entre
  los 105). La suma de las filas de cada persona coincide con lo que cobró en los 789.559 casos
  (persona y mes) de las 105 planillas.

Unas pocas personas cobran más de un sueldo a la vez. En octubre de 2026 son 43 con dos o más filas
de sueldo (la mayoría con cargo de profesor, en el Teatro Municipal y el Instituto Municipal de Arte)
y 20 tienen filas de otro vínculo u otra dependencia (13 son nombradas y contratadas a la vez).
Cuentan una sola vez, en el grupo de lo que más plata suma: la plata que queda en un grupo distinto
del de su fila es el 0,08 % del total.

En octubre de 2026, 107 personas no tienen ninguna fila de sueldo: 69 son comisionados (vienen de
otra institución, que en general les sigue pagando el sueldo) y 38, nombrados con solo pagos extra
ese mes. Para ellos, lo que "cobró" es solo lo que les paga la Municipalidad.

Debajo de los años hay una fila con los doce meses del año elegido (2018 → 2026); al elegir uno, la
cancha pasa a esa planilla (baja `meses/AAAA-MM.json`). Cuánta gente cobró en cada mes (se ve al
pasar el mouse por el mes o por el año) sale de la otra parte de `muni.json`, `serie`: una fila por
mes (130, de enero de 2016 a octubre de 2026) con cuántas personas cobraron y cuánto se pagó. 2016, 2017 y marzo de 2025 no tienen planilla mensual y salen del resumen anual: hay totales
pero no el detalle de cada persona, así que marzo de 2025 aparece sin poder elegirse (2016 y 2017
no tienen año para elegir). La cantidad de personas y el total de cada uno de los 105 meses
coinciden con los de `serie`.

Al elegir otro año, el sitio se queda en el mes que se está mirando. Si ese año no tiene la planilla
de ese mes (marzo de 2025, o los meses de 2026 que todavía no salieron), va al mes más cercano y lo
anota al lado del año. Todo lo que compara lo hace contra el mismo mes de otro año: quién entró y quién salió
(contra el año anterior, o contra el año elegido cuando se mira "Antes y ahora"), los colores de "Antes y ahora"
(contra ese año elegido) y cuántas mujeres había en el
primer año de la serie.

### Mujeres y hombres: una estimación

Ninguna fuente de HESAKA dice el sexo de las personas. La hoja "Mujeres y hombres" y las
columnas M (mujeres) y H (hombres) de las demás hojas, que dicen qué parte de cada grupo serían,
lo **estiman por el nombre de pila** (`sexo_estimado` en `build_dataset.py`):

1. Manda el primer nombre: `MARIA JOSE` es mujer y `JOSE MARIA`, hombre.
2. Si el nombre está en `nombres_sexo.csv`, vale lo que dice la lista (`CARMEN` → M, `JUAN` → H).
3. Si no está, decide la última letra: `-A` mujer, `-O` hombre.
4. Si el primero no decide (`CRUZ`, un nombre raro), se prueba con el segundo y, si tampoco, con el
   tercero (`ANGIE STEPHANIE FABIOLA`). Un `DEL` adelante se saltea (`DEL ROSARIO`); uno en el medio
   corta (`NATIVIDAD DE JESUS`).
5. A veces la planilla pone los nombres antes de la coma (`MARIA STELLA, CHAPARRO DE GODOY`): se
   nota porque lo que sigue a la coma es un apellido, y entonces mandan los de antes.
6. La última palabra de un nombre de 30 letras justas puede venir cortada: decide solo si todos los
   nombres enteros de la planilla que empiezan así son del mismo sexo (`ROGELIO` sí; `DANIEL`, que
   puede ser `DANIELA`, no).
7. Si los nombres no deciden, se mira a los demás que llevan el mismo primer nombre: si son 3 o
   más y 4 de cada 5 son del mismo sexo según su segundo nombre, ese (`ALEXIS`: los 9 que tienen un
   segundo nombre que lo aclara son hombres).
8. Último recurso: `VDA` o `APELLIDO DE APELLIDO` antes de la coma (`GONZALEZ DE ESPINOLA`) es casi
   siempre una mujer casada: 562 de 570 entre quienes el nombre sí dice el sexo. Los otros 8 son
   apellidos compuestos (`DE LEON`), por eso esto va al final.
9. Las pocas personas que nada de eso alcanza a decidir (sin nombre de pila, `NIELSEN VILLALBA
   BARRIOCANAL,`; con uno cortado, `ENRIQUE`, que puede ser `ENRIQUETA`; o con uno que en la planilla
   llevan mujeres y hombres, `DEL ROSARIO` o `ASUNCION` solo, cuando hay `ASUNCION ELENA` y
   `ASUNCION ANIBAL`) se decidieron a mano, una por una, en `sexo_a_mano.csv`.
10. Si nada de lo anterior decide, la persona queda **sin determinar**. Hoy no queda ninguna.

Los nombres raros que quedaban sin determinar se buscaron en diccionarios de nombres y estadísticas
de uso: los que tienen un uso claro entraron a la lista (`SANTOS`, `NICOLA`, `DERLY`: hombre). Los
que siguieron sin un uso claro se decidieron a mano para este sitio (`SHAERTHY`, `IRLEIM`, `SHADY`:
mujer; `HURSON`, `TARED`, `RODI`, `YINMI`: hombre).

Resultado: 3.989 mujeres y 6.988 hombres entre las 10.977 personas; ninguna sin determinar.
Control: de las 101 personas que alguna vez figuran con un cargo que empieza con un sustantivo en
femenino (`DIRECTORA`, `BARRENDERA`, `ABOGADA`, `ENFERMERA`…), 98 salen como mujeres y 3 como
hombres (uno de ellos, `GALEANO AGUERO, ASUNCION`, figura como `BARRENDERA` y se decidió a mano).

Es una estimación para mirar el conjunto. Con una persona en particular puede fallar, y un nombre
no dice cómo se identifica nadie; por eso la ficha de cada persona no lo menciona.

## Problemas de origen

- `2025-03.pdf` es en realidad marzo de **2024**: el enlace "Marzo 2025" del portal apunta al
  archivo viejo. Marzo de 2025 solo está en el resumen anual.
- `2019-11.pdf` dice "Octubre 2019" en el título, pero los datos son de noviembre.
- Entre octubre de 2022 y enero de 2025 la columna de cargo viene casi vacía (alrededor de un
  tercio de las filas tiene cargo, contra 86–98 % en el resto).
- En 2023-07 hay 141 filas sin relación laboral.
- Los nombres de las dependencias cambian con los años y a veces vienen cortados; el script los
  unifica cuando el prefijo no deja dudas.
- En algunos meses los nombres de las dependencias traen letras rotas: la Ó sale como `Ă“`, `Ã`,
  `Ë` o `�` (`DIRECCIĂ“N`), la Ñ como `Ă‘`, `Ð`, `Ã` o `?` (`NI?EZ`) y el mercado como `Nro 4`,
  `N° 4` o `NÂş 4`. `limpiar_dep` los arregla antes de unificar; así, por ejemplo, "Mercado Nº 4" y
  "Niñez y Adolescencia" dejan de aparecer partidos en dos o tres.
