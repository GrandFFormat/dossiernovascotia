// Injecte data/deputes.json dans index.html, entre les marqueurs
// DEPUTES_DATA_START / DEPUTES_DATA_END (le tableau `deputesRaw`).

import { readFileSync, writeFileSync } from 'node:fs';

const IN_PATH = 'data/deputes.json';
const HTML_PATH = 'gabarit.html';   // le MODÈLE, jamais servi : les pages en sont tirées
const START_MARKER = '/* DEPUTES_DATA_START';
const END_MARKER = '/* DEPUTES_DATA_END */';

function main() {
  const data = JSON.parse(readFileSync(IN_PATH, 'utf-8'));

  // 6e valeur : le nombre de mandats (scrapers/mandats.js, relancé à la main après une élection).
  let mandats = {};
  try { mandats = JSON.parse(readFileSync('data/mandats.json', 'utf-8')).mandats ?? {}; } catch {}
  // 7e valeur : la page Wikipédia (scrapers/wikipedia.js), ou null.
  let wiki = {};
  try { wiki = JSON.parse(readFileSync('data/wikipedia.json', 'utf-8')).liens ?? {}; } catch {}
  const rows = data.deputes
    .map((d) => `["${d.name}","${d.riding}","${d.region ?? ''}","${d.party ?? ''}",${d.assnatId ?? 'null'},${mandats[d.assnatId] ?? 'null'},${wiki[d.assnatId] ? JSON.stringify(wiki[d.assnatId]) : 'null'},${d.role ? JSON.stringify(d.role) : 'null'}]`)   // N.-B. : 8e valeur, le rôle (« speaker » pour la présidence, lu sur nslegislature.ca)
    .join(',');

  const html = readFileSync(HTML_PATH, 'utf-8');
  const startIdx = html.indexOf(START_MARKER);
  const endIdx = html.indexOf(END_MARKER);
  if (startIdx === -1 || endIdx === -1) {
    throw new Error(`Marqueurs DEPUTES_DATA_START/END introuvables dans ${HTML_PATH}`);
  }

  const block = `${START_MARKER} — généré automatiquement par scrapers/build-deputes-data.js à partir\n   de data/deputes.json (voir scrapers/deputes.js). Nom, district et parti sont\n   scrapés en direct depuis nslegislature.ca à chaque exécution.\n   La 5e valeur (ID de fiche) est TOUJOURS null ici : /js/members-index.js n'en donne aucun.\n   Le rapprochement avec les votes se fera par le nom plié (cleNom, scrapers/ns-commun.js).\n   [Nom complet, Circonscription, Région (toujours vide ici), Parti, ID de fiche (null), mandats, Wikipédia, rôle]. Ne pas éditer ce bloc à la main.\n   Généré le ${new Date().toISOString()} */\nconst deputesRaw = [\n${rows}\n];\n`;

  const updated = html.slice(0, startIdx) + block + html.slice(endIdx);
  writeFileSync(HTML_PATH, updated);
  console.log(`${data.deputes.length} député·e·s injecté·e·s dans ${HTML_PATH}`);
}

main();
