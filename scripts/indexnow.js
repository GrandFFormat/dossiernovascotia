// Avertit Bing (et les autres moteurs du protocole IndexNow : Yandex, Seznam, Naver…) que les
// pages de DossierNewfoundland ont changé, pour qu'il repasse sans attendre sa tournée. Ajouté le
// 27 sept. 2026 : Bing montrait encore le titre « Dossier » et un bout de résumé de projet de loi,
// d'avant le chantier du référencement du 21 septembre.
//
//   node scripts/indexnow.js            envoie toutes les adresses du sitemap
//   node scripts/indexnow.js --du-jour  seulement celles dont le <lastmod> est aujourd'hui (le robot quotidien)
//   node scripts/indexnow.js --essai    affiche ce qui partirait, sans rien envoyer
//
// La clé n'est PAS un secret : IndexNow la veut publique, dans un fichier à la racine du site
// (<clé>.txt, qui contient la clé), pour prouver qu'on parle bien au nom de dossiernewfoundland.ca.
// Lancé par .github/workflows/refresh.yml, après une publication (--du-jour).

import { readFileSync } from 'node:fs';

const HOTE = 'dossiernewfoundland.ca';
const CLE = '2cf1958668951a633ccea5f6212122af';   // Terre-Neuve-et-Labrador : clé propre au site (17 déc. 2026), fichier 2cf1958668951a633ccea5f6212122af.txt à la racine.
// Elle etait restée celle de l'Alberta (7f57f0…), copiée avec le cadre, et son fichier manquait : IndexNow
// aurait refusé chaque annonce.

const sitemap = readFileSync('sitemap.xml', 'utf8');
if (!/<loc>/.test(sitemap)) throw new Error('sitemap.xml ne contient aucune adresse');
// Le <lastmod> n'avance que pour une page dont le HTML a vraiment changé (build-section-pages.js) :
// avec --du-jour, on n'annonce que celles-là.
const aujourdhui = new Date().toISOString().slice(0, 10);
const adresses = [...sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)]
  .map((m) => ({ loc: (m[1].match(/<loc>([^<]+)<\/loc>/) || [])[1]?.trim(), lastmod: (m[1].match(/<lastmod>([^<]+)<\/lastmod>/) || [])[1]?.trim() }))
  .filter((u) => u.loc && (!process.argv.includes('--du-jour') || (u.lastmod || '').startsWith(aujourdhui)))
  .map((u) => u.loc);
if (!adresses.length) { console.log('IndexNow : aucune page changée aujourd’hui, rien à annoncer.'); process.exit(0); }

const corps = { host: HOTE, key: CLE, keyLocation: `https://${HOTE}/${CLE}.txt`, urlList: adresses };
if (process.argv.includes('--essai')) {
  console.log(`${adresses.length} adresses, rien d'envoyé :`);
  for (const a of adresses) console.log(`  ${a}`);
  process.exit(0);
}

const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify(corps),
});
// 200 : reçu ; 202 : reçu, clé en cours de vérification. Le reste est une vraie erreur.
console.log(`IndexNow : ${res.status} pour ${adresses.length} adresses.`);
if (![200, 202].includes(res.status)) {
  console.error(await res.text());
  process.exit(1);
}
