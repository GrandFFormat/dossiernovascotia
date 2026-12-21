// Le Conseil exécutif (le cabinet) de la Nouvelle-Écosse.
//
// Source : la LISTE https://novascotia.ca/cabinet-ministers/ — et elle seule.
// ⚠ Le robots.txt de novascotia.ca interdit */cabinet-ministers/honourable-* : les fiches
// individuelles des ministres ne sont PAS lues. Le garde-fou de ns-commun.js les refuse dans le
// code, donc une erreur de programmation ne peut pas les atteindre en silence.
//
// Forme de la page (relevée le 16 déc. 2026) :
//   <h2>Honourable Prénom Nom, E.C.N.L.</h2><p>Portefeuille<br />Portefeuille…</p>
// Le premier ministre a le même bloc, sans « Honourable » : <h2>Premier Tony Wakeham, E.C.N.L.</h2>.
//
// Les portefeuilles restent EN ANGLAIS (roleEn). Aucun titre français : N.-É. n'en publie pas,
// et on ne traduit pas en passant — comme pour les titres de projets de loi.
//
// Chaque ministre doit se joindre à un·e député·e par cleNom(). Celui ou celle qui ne se joint pas
// est signalé·e : l'orthographe varie d'une source à l'autre (Conway Ottenheimer /
// Conway-Ottenheimer, apostrophe droite ou courbe).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { lire, texte, cleNom } from './ns-commun.js';

const SOURCE = 'https://novascotia.ca/cabinet-ministers/';
const SORTIE = 'data/ministers.json';
const DEPUTES = 'data/deputes.json';

/** « Honourable Helen Conway Ottenheimer, E.C.N.L. » → « Helen Conway Ottenheimer ». */
function nomSeul(titre) {
  return texte(titre)
    .replace(/\u2019/g, "'")                       // apostrophe courbe → droite, comme la liste des membres
    .replace(/^(?:The\s+)?(?:Honourable|Hon\.?|Premier)\s+/i, '')
    .replace(/,\s*(?:E\.C\.N\.L\.|K\.C\.|Q\.C\.|M\.H\.A\.)\.?\s*$/i, '')
    .replace(/,\s*(?:E\.C\.N\.L\.|K\.C\.|Q\.C\.|M\.H\.A\.)\.?(?=,|$)/gi, '')
    .trim();
}

async function main() {
  const html = await lire(SOURCE);
  const blocs = [...html.matchAll(/<h2>([^<]*(?:Honourable|Premier)[^<]*)<\/h2>\s*<p>([\s\S]*?)<\/p>/gi)];
  if (!blocs.length) throw new Error(`${SOURCE} : aucun bloc de ministre — la page a changé de forme`);

  const deputes = existsSync(DEPUTES) ? JSON.parse(readFileSync(DEPUTES, 'utf-8')).deputes : [];
  if (!deputes.length) throw new Error(`${DEPUTES} manquant — lance d'abord deputes.js`);
  const parCle = new Map(deputes.map((d) => [d.cle, d]));

  const ministers = [];
  const sansJonction = [];
  for (const [, titre, portefeuilles] of blocs) {
    const name = nomSeul(titre);
    const roles = portefeuilles.split(/<br\s*\/?>/i).map((p) => texte(p).replace(/\u2019/g, "'")).filter(Boolean);
    if (!roles.length) throw new Error(`${name} : aucun portefeuille lu — la page a changé de forme`);
    const cle = cleNom(name);
    const depute = parCle.get(cle) ?? null;
    if (!depute) sansJonction.push(`${name} (clé « ${cle} »)`);
    ministers.push({
      name,
      cle,
      role: null,                              // aucun titre français officiel ; pas de traduction en passant
      roleEn: roles.join(' · '),
      rolesEn: roles,
      premier: /\bPremier\b/i.test(titre),
      party: depute?.party ?? null,            // le parti vient de la liste des membres, pas d'ici
      riding: depute?.riding ?? null,
      courriel: depute?.courriel ?? null,
      fiche: depute?.fiche ?? null,            // la fiche de l'Assemblée, PAS celle de novascotia.ca (interdite)
      photo: null,
    });
  }

  const ancien = existsSync(SORTIE) ? JSON.parse(readFileSync(SORTIE, 'utf-8')) : null;
  if (ancien?.ministers?.length && ministers.length < ancien.ministers.length) {
    throw new Error(`${ministers.length} ministres lu·e·s contre ${ancien.ministers.length} hier — on n'écrase pas`);
  }

  if (!existsSync('data')) mkdirSync('data');
  writeFileSync(SORTIE, JSON.stringify({
    source: SOURCE,
    sourceFr: null,
    scrapedAt: new Date().toISOString(),
    avis: 'Liste du Conseil exécutif seulement : le robots.txt de novascotia.ca interdit les fiches ' +
      'individuelles des ministres (*/cabinet-ministers/honourable-*), qui ne sont donc pas lues. ' +
      'Les portefeuilles restent en anglais — N.-É. n’en publie aucun en français.',
    count: ministers.length,
    nonJoints: sansJonction.length,
    ministers,
  }, null, 1) + '\n');

  const pm = ministers.find((m) => m.premier);
  console.log(`${ministers.length} membres du Conseil exécutif écrit·e·s dans ${SORTIE}`);
  console.log(`  premier ministre : ${pm ? pm.name : '⚠ ABSENT de la page'}`);
  console.log(`  portefeuilles en tout : ${ministers.reduce((n, m) => n + m.rolesEn.length, 0)}`);
  console.log(`  joint·e·s à un·e député·e : ${ministers.length - sansJonction.length}/${ministers.length}`);
  if (sansJonction.length) console.log(`  ⚠ sans jonction : ${sansJonction.join(', ')}`);
}

main().catch((e) => { console.error('ministres.js :', e.message); process.exit(1); });
