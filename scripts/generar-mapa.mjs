// Genera helpers/worldMap.ts: el mundo en puntos para el planeta de la radio.
// Solo hace falta volver a correrlo si se quiere cambiar la cuadrícula:
//   (en una carpeta aparte) npm i world-atlas topojson-client d3-geo i18n-iso-countries
//   node generar-mapa.mjs <carpeta con node_modules> <salida.ts>
// Datos: Natural Earth (dominio público), a través de world-atlas.
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const [dir, out] = process.argv.slice(2);
const req = createRequire(path.resolve(dir, "x.js"));
const topo = req("topojson-client");
const iso = req("i18n-iso-countries");
const geo = await import(req.resolve("d3-geo"));
const w50 = JSON.parse(fs.readFileSync(path.join(dir, "node_modules/world-atlas/countries-50m.json"), "utf8"));
const w110 = JSON.parse(fs.readFileSync(path.join(dir, "node_modules/world-atlas/countries-110m.json"), "utf8"));

const feats = topo.feature(w50, w50.objects.countries).features;
const areas = [];
for (const f of feats) {
  const cc = f.id ? iso.numericToAlpha2(String(f.id).padStart(3, "0")) : f.properties.name === "Kosovo" ? "XK" : null;
  const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  areas.push({ cc: cc ?? "", polys: polys.map((c) => ({ type: "Polygon", coordinates: c })) });
}

// Países: centro y tamaño del polígono más grande (así Francia no cae en el Atlántico).
const codes = [];
const table = [];
for (const a of areas) {
  if (!a.cc || codes.includes(a.cc) || a.cc === "AQ") continue;
  const big = a.polys.reduce((m, p) => (geo.geoArea(p) > geo.geoArea(m) ? p : m));
  const [lon, lat] = geo.geoCentroid(big);
  const deg = (Math.sqrt(geo.geoArea(big) / Math.PI) * 180) / Math.PI;
  codes.push(a.cc);
  table.push(`${a.cc}${lat.toFixed(1)},${lon.toFixed(1)},${deg.toFixed(1)}`);
}

// Puntos: filas cada grado; en cada fila, los mismos grados de separación sobre la esfera.
const boxes = areas.flatMap((a) =>
  a.polys.map((p) => {
    const ring = p.coordinates[0];
    let y0 = 90, y1 = -90, x0 = 180, x1 = -180;
    for (const [x, y] of ring) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
    return { cc: a.cc, p, y0: y0 - 0.5, y1: y1 + 0.5, x0, x1 };
  }),
);
const at = (lon, lat) => {
  for (const b of boxes) {
    if (lat < b.y0 || lat > b.y1 || lon < b.x0 || lon > b.x1) continue;
    if (geo.geoContains(b.p, [lon, lat])) return b.cc || "--";
  }
  return "";
};
let dots = 0;
const rows = [];
for (let r = 0; r < 143; r++) {
  const lat = 83.5 - r; // hasta -58.5: sin la Antártida
  const n = Math.round(360 * Math.cos((lat * Math.PI) / 180));
  let row = "", last = null, run = 0;
  const flush = () => { if (last !== null) row += `${last}${run}`; };
  for (let i = 0; i < n; i++) {
    const cc = at(-180 + ((i + 0.5) * 360) / n, lat) || "_";
    if (cc !== "_") dots++;
    if (cc === last) run++;
    else { flush(); last = cc; run = 1; }
  }
  flush();
  rows.push(row);
}

// Fronteras y costas, en décimas de grado y como diferencias.
const lines = topo.mesh(w110, w110.objects.countries).coordinates;
let pts = 0;
const enc = lines
  .map((l) => {
    let px = 0, py = 0;
    const o = [];
    l.forEach(([x, y], i) => {
      const X = Math.round(x * 10), Y = Math.round(y * 10);
      if (Y < -590) return;
      if (i && X === px && Y === py) return;
      o.push(X - px, Y - py);
      px = X; py = Y; pts++;
    });
    return o.length > 2 ? o.join(" ") : "";
  })
  .filter(Boolean)
  .join(";");

fs.writeFileSync(
  out,
  `// Generado con scripts/generar-mapa.mjs (Natural Earth, dominio público). No editar a mano.\n` +
    `/** País: código, latitud, longitud y tamaño (radio en grados). */\nexport const COUNTRY_TABLE =\n  "${table.join(";")}";\n` +
    `/** Tierra por filas de un grado, de 83.5° N hacia el sur: país (o _ si es mar) y cuántos puntos seguidos. */\nexport const LAND_ROWS =\n  "${rows.join(";")}";\n` +
    `/** Costas y fronteras en décimas de grado, como diferencias entre puntos. */\nexport const BORDERS =\n  "${enc}";\n`,
);
console.log({ paises: codes.length, dots, pts, bytes: fs.statSync(out).size });
