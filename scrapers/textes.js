// Le texte officiel de chaque projet de loi : parrain, titre long et note explicative.
//
// Source : la page du texte, dont l'adresse vient de data/bills.json (lue dans la ligne du
// tableau, jamais construite). Les textes sont des exports Word : un CSS énorme en ligne, qu'il
// faut retirer avant de lire, sinon « le texte » fait 33 000 signes de mso-style-name.
//
// ⚠ L'Assemblée ne permet que des EXTRAITS. Le texte entier reste en cache local, dans
// data/textes/, qui est hors de git. Seuls le parrain, le titre long, la note explicative et la
// longueur entrent dans data/bills.json.
//
// Ce que la page du texte donne et que le tableau n'a pas :
//   HONOURABLE JOEDY WALL              ← le parrain, en capitales
//   Minister of Social Supports…       ← son titre LE JOUR DU DÉPÔT, gardé tel qu'imprimé
//   EXPLANATORY NOTES …                ← la note explicative officielle
//
// Un 403 ou un 404 est une réponse : le projet est marqué sans texte et on continue, on ne
// retente pas. Un projet déjà en cache n'est pas relu, SAUF s'il n'avait pas de texte la
// dernière fois — le texte peut arriver plus tard.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { lire, texte, cleNom } from './nl-commun.js';

const BILLS = 'data/bills.json';
const CACHE = 'data/textes';
const PLAFOND = 60_000;   // comme sur DQ : au-delà, on ne résume pas

/** Le HTML d'un export Word, débarrassé de ce qui n'est pas du texte. */
const nettoyer = (html) => String(html)
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<!--[\s\S]*?-->/g, ' ');

/**
 * Le parrain et son titre, tels qu'imprimés en tête du texte. Le nom est en CAPITALES et le titre
 * commence au premier mot qui porte une minuscule — c'est la seule règle fiable :
 *   « HONOURABLE HELEN CONWAY OTTENHEIMER, KC | Minister of Justice… »  (virgule dans le nom)
 *   « HONOURABLE LLOYD PARROTT | Government House Leader »              (titre sans « Minister »)
 * Un titre coupé sur deux lignes est recollé par texte(), qui ramène tout à une seule espace.
 */
function parrainDe(t) {
  const m = t.match(/\b(?:THE\s+)?(?:HONOURABLE|HON\.|MR\.|MS\.|MRS\.)\s+([\s\S]{3,220}?)\s+Ordered to be printed/i);
  if (!m) return { nom: null, titre: null, initiales: null, titreDuJourDuDepot: false };
  const mots = m[1].trim().split(/\s+/);
  let i = 0;
  while (i < mots.length && !/[a-z]/.test(mots[i])) i++;
  const initiales = [];
  const nom = mots.slice(0, i).join(' ')
    .replace(/,?\s*\b(K\.?C\.?|Q\.?C\.?|M\.?D\.?|LL\.?D\.?)\b/g, (x, g) => { initiales.push(g); return ''; })
    .replace(/[,\s]+$/, '').replace(/\s+/g, ' ').trim();
  const titre = mots.slice(i).join(' ').replace(/\s+/g, ' ').trim() || null;
  if (!nom) return { nom: null, titre: null, initiales: null, titreDuJourDuDepot: false };
  return { nom, titre, initiales: initiales.length ? initiales : null, titreDuJourDuDepot: Boolean(titre) };
}

/** Le titre long (« AN ACT RESPECTING… »), tel qu'imprimé. */
function titreLongDe(t) {
  const m = t.match(/\bBILL\s+\d+\s+(AN ACT[^]{0,300}?)\s+(?:Received and Read|Ordered to be printed|EXPLANATORY)/i);
  return m ? m[1].replace(/\s+/g, ' ').trim() : null;
}

/** La note explicative officielle, entre « EXPLANATORY NOTES » et le début du texte de loi. */
function noteDe(t) {
  const m = t.match(/EXPLANATORY NOTES?\s+([^]*?)(?:\s+(?:BE IT ENACTED|CHAPTER\s|ANALYSIS\b)|$)/i);
  if (!m) return null;
  const n = m[1].replace(/\s+/g, ' ').trim();
  return n.length > 20 ? n : null;
}

async function main() {
  if (!existsSync(BILLS)) throw new Error(`${BILLS} manquant — lance d'abord bills.js`);
  const data = JSON.parse(readFileSync(BILLS, 'utf-8'));
  if (!existsSync(CACHE)) mkdirSync(CACHE, { recursive: true });

  let lus = 0, enCache = 0, refuses = 0, sansParrain = [], tropLongs = [];
  for (const b of data.bills) {
    if (!b.url) continue;
    const fichier = `${CACHE}/${b.id}.html`;
    let html;
    if (existsSync(fichier)) { html = readFileSync(fichier, 'utf-8'); enCache++; }
    else {
      try { html = await lire(b.url); writeFileSync(fichier, html); lus++; }
      catch (e) {
        console.log(`  n° ${b.num} : ${e.message.slice(0, 90)}`);
        b.texteErreur = e.message; refuses++; continue;
      }
    }
    const t = texte(nettoyer(html));
    const p = parrainDe(t);
    b.sponsorImprime = p.nom;                 // tel qu'imprimé en tête du texte, en capitales
    b.sponsorTitre = p.titre;                 // son titre LE JOUR DU DÉPÔT, pas celui d'aujourd'hui
    b.sponsorInitiales = p.initiales;
    b.sponsorCle = p.nom ? cleNom(p.nom) : null;
    b.titleLongEn = titreLongDe(t);
    b.noteExplicativeEn = noteDe(t);
    b.texteSignes = t.length;
    b.texteTropLong = t.length > PLAFOND;
    b.texteErreur = null;
    if (!p.nom) sansParrain.push(b.num);
    if (b.texteTropLong) tropLongs.push(b.num);
  }

  // Jonction des parrains aux député·e·s.
  const deputes = existsSync('data/deputes.json') ? JSON.parse(readFileSync('data/deputes.json', 'utf-8')).deputes : [];
  const parCle = new Map(deputes.map((d) => [d.cle, d]));
  const cles = new Set(parCle.keys());
  // sponsor porte le nom OFFICIEL de la liste des membres (« Wall, Joedy »), comme partout
  // ailleurs dans le cadre ; sponsorImprime garde ce que le texte imprime (« JOEDY WALL »).
  for (const b of data.bills) b.sponsor = b.sponsorCle ? (parCle.get(b.sponsorCle)?.officiel ?? null) : null;
  const parrainsInconnus = [...new Set(data.bills.filter((b) => b.sponsorCle && !cles.has(b.sponsorCle)).map((b) => `${b.sponsor} (${b.sponsorCle})`))];

  data.textesLuLe = new Date().toISOString();
  writeFileSync(BILLS, JSON.stringify(data, null, 1) + '\n');

  const avecTexte = data.bills.filter((b) => b.texteSignes);
  console.log(`\n${lus} textes lus, ${enCache} déjà en cache, ${refuses} refusés par la source`);
  console.log(`  parrain trouvé : ${avecTexte.filter((b) => b.sponsor).length}/${avecTexte.length}` +
    `${sansParrain.length ? ` ⚠ sans parrain : n° ${sansParrain.join(', n° ')}` : ''}`);
  console.log(`  note explicative : ${avecTexte.filter((b) => b.noteExplicativeEn).length}/${avecTexte.length}`);
  console.log(`  titre long : ${avecTexte.filter((b) => b.titleLongEn).length}/${avecTexte.length}`);
  console.log(`  parrains joints à un·e député·e : ${avecTexte.filter((b) => b.sponsorCle && cles.has(b.sponsorCle)).length}/${avecTexte.filter((b) => b.sponsorCle).length}`);
  if (parrainsInconnus.length) console.log(`  ⚠ parrains sans jonction : ${parrainsInconnus.join(', ')}`);
  if (tropLongs.length) console.log(`  ⚠ au-delà de ${PLAFOND} signes (pas de résumé) : n° ${tropLongs.join(', n° ')}`);
  const signes = avecTexte.reduce((n, b) => n + b.texteSignes, 0);
  console.log(`  ${signes.toLocaleString('fr-CA')} signes en tout, ${Math.round(signes / avecTexte.length).toLocaleString('fr-CA')} en moyenne`);
}

main().catch((e) => { console.error('textes.js :', e.message); process.exit(1); });
