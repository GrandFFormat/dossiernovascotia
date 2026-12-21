// Ce que les scrapers de Terre-Neuve-et-Labrador partagent (cadre repris de l'Alberta, 16 déc. 2026).
//
// Règle n° 1 : jamais de donnée inventée, jamais de protection contournée. Le robot se présente
// pour ce qu'il est (USER_AGENT). Un 403, un 404 ou un défi anti-robot est une réponse : lire()
// lève une erreur, le scraper s'arrête sans écrire et les données de la veille restent.
//
// assembly.nl.ca : robots.txt relu le 16 déc. 2026 — il n'interdit que /search, pas de
// crawl-delay. Par politesse, cinq secondes entre deux lectures, en file.
//
// ⚠ USAGE COMMERCIAL : l'Assemblée de T.-N.-L. exige un accord ÉCRIT de la présidence
// (ClerkHOA@gov.nl.ca). Non obtenu au 16 déc. 2026.
//
// Deux garde-fous, parce qu'une erreur de programmation ne doit pas pouvoir lire le mauvais site
// ni violer un robots.txt en silence :
//   1. HOTES_PERMIS — tout autre domaine est refusé dans le code. Les scrapers albertains encore
//      présents dans le dépôt échouent donc au lieu de lire l'Alberta sous le nom Newfoundland.
//   2. Le robots.txt de chaque domaine est lu avant sa première page, et toute adresse qu'il
//      interdit est refusée. Une seule reprise, et seulement pour une panne réseau passagère.

import { load } from 'cheerio';

export const USER_AGENT =
  'dossier-newfoundland-scraper/0.1 (projet citoyen independant; +https://dossiernewfoundland.ca)';
export const HOTE = 'https://www.assembly.nl.ca';
const DELAI_MS = 5_000;

// Les seuls domaines que les scrapers de ce site ont le droit de lire. Sur gov.nl.ca, seules les
// pages listées sont permises : son robots.txt porte des jokers, on ne s'y promène pas.
const HOTES_PERMIS = {
  'www.assembly.nl.ca': true,
  'assembly.nl.ca': true,
  // Sur gov.nl.ca, seuls ces chemins. ⚠ Son robots.txt interdit */cabinet-ministers/honourable-* :
  // la LISTE du cabinet est permise, les fiches individuelles des ministres ne le sont PAS.
  'www.gov.nl.ca': ['/exec/', '/premier/', '/cabinet-ministers/'],
  'gov.nl.ca': ['/exec/', '/premier/', '/cabinet-ministers/'],
};

function hotePermis(url) {
  const permis = HOTES_PERMIS[url.hostname];
  if (!permis) return false;
  if (permis === true) return true;
  return permis.some((prefixe) => url.pathname.startsWith(prefixe));
}

const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
let derniere = 0;
let file = Promise.resolve();

// --- Le garde-fou robots.txt ----------------------------------------------------------------
const robots = new Map();   // origine → { interdits: [préfixes], delai }
async function reglesDe(origine) {
  if (robots.has(origine)) return robots.get(origine);
  const res = await fetch(`${origine}/robots.txt`, { headers: { 'User-Agent': USER_AGENT } });
  const regles = { interdits: [], delai: DELAI_MS };
  if (res.ok) {
    let pourNous = false;
    for (const brut of (await res.text()).split(/\r?\n/)) {
      const ligne = brut.replace(/#.*/, '').trim();
      const [cle, ...reste] = ligne.split(':');
      const val = reste.join(':').trim();
      if (/^user-agent$/i.test(cle)) pourNous = val === '*' || /dossier/i.test(val);
      else if (pourNous && /^disallow$/i.test(cle) && val) regles.interdits.push(val);
      else if (pourNous && /^crawl-delay$/i.test(cle) && Number(val)) regles.delai = Math.max(DELAI_MS, Number(val) * 1000);
    }
  }
  robots.set(origine, regles);
  return regles;
}

function interdit(regles, chemin) {
  return regles.interdits.some((motif) => {
    const re = new RegExp('^' + motif.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    return re.test(chemin);
  });
}

/**
 * Lit une adresse d'assembly.nl.ca (ou d'un autre domaine permis), en file, au rythme demandé.
 * @param {string} chemin  chemin absolu sur assembly.nl.ca, ou adresse complète
 * @param {{ binaire?: boolean }} options
 */
export function lire(chemin, options = {}) {
  const url = new URL(chemin.startsWith('http') ? chemin : HOTE + chemin);
  const tache = file.then(async () => {
    if (!hotePermis(url)) {
      throw new Error(`${url} : hors des domaines permis à DossierNewfoundland — on ne le lit pas`);
    }
    const regles = await reglesDe(url.origin);
    if (interdit(regles, url.pathname + url.search)) {
      throw new Error(`${url} : interdit par le robots.txt de ${url.host} — on ne le lit pas`);
    }
    const attente = regles.delai - (Date.now() - derniere);
    if (attente > 0) await dormir(attente);
    let res;
    for (let essai = 1; ; essai++) {
      derniere = Date.now();
      try {
        res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, redirect: 'follow' });
        break;
      } catch (e) {
        if (essai > 1) throw new Error(`${url} : ${e.message}`);
        await dormir(regles.delai);
      }
    }
    const octets = Buffer.from(await res.arrayBuffer());
    const debut = octets.subarray(0, 4000).toString('latin1');
    const defi = Boolean(res.headers.get('cf-mitigated')) || /Just a moment\.\.\.|cf-chl|challenge-platform|Attention Required/i.test(debut);
    if (!res.ok || defi) {
      throw new Error(`${url} : HTTP ${res.status}${defi ? ' (défi anti-robot — on ne le contourne pas)' : ''}`);
    }
    if (options.binaire) return octets;
    // Les textes des projets de loi de T.-N.-L. sont servis en windows-1252 ; les pages du site
    // en UTF-8. On suit ce que la réponse déclare.
    const latin = /charset=(iso-8859-1|windows-1252)/i.test(res.headers.get('content-type') || '')
      || /charset=["']?(iso-8859-1|windows-1252)/i.test(debut);
    return octets.toString(latin ? 'latin1' : 'utf8');
  });
  file = tache.catch(() => {});
  return tache;
}

export const lirePage = async (chemin) => load(await lire(chemin));

/** Texte lisible d'un bout de HTML : une seule espace, entités résolues. */
export function texte(html) {
  return String(html ?? '')
    .replace(/<sup>([\s\S]*?)<\/sup>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
    .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d))
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/\s+/g, ' ')
    .trim();
}

export const normaliserChemin = (href) => String(href ?? '').split('\\').join('/');
export const absolue = (href, base = HOTE) => {
  const h = normaliserChemin(href);
  return !h ? null : h.startsWith('http') ? h : new URL(h, base + '/').href;
};

const MOIS_EN = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
/**
 * Les dates de l'Assemblée de T.-N.-L. s'écrivent en toutes lettres : « March 2, 2026 ».
 * Tout ce qui n'est pas une date (RSC, RRSC, RFOP, Adj., Dist., une case vide) vaut null — le
 * texte brut est gardé à côté par le scraper, jamais deviné.
 */
export function dateNL(s) {
  const m = String(s ?? '').match(/\b([A-Z][a-z]{2})[a-z]*\.?\s+(\d{1,2}),\s*(\d{4})\b/);
  if (!m) return null;
  const mois = MOIS_EN[m[1].toLowerCase()];
  if (!mois || +m[2] < 1 || +m[2] > 31) return null;
  return `${m[3]}-${String(mois).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

/** Même logique que norm() côté page : sans accents, casse, tirets ni apostrophes. */
export function plierNom(nom) {
  return (nom || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[-–—'’.\\]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Les titres professionnels que l'Assemblée intercale dans un nom (« Parsons, K.C., Andrew »). */
const TITRES = /^(K\.C\.|Q\.C\.|C\.M\.|O\.C\.|M\.D\.|Ph\.D\.|LL\.D\.|Dr\.?)$/i;

/** « Hogan, John » → « John Hogan » ; « Parsons, K.C., Andrew » → « Andrew Parsons ». */
export function nomCourant(officiel) {
  const morceaux = String(officiel ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (morceaux.length < 2) return String(officiel ?? '').replace(/\s+/g, ' ').trim();
  const prenom = morceaux.slice(1).filter((m) => !TITRES.test(m)).join(' ');
  return prenom ? `${prenom} ${morceaux[0]}` : morceaux[0];
}

/**
 * La clé de jonction du guide : premier prénom + dernier mot du nom de famille, sans initiales
 * ni titres. C'est elle qui a fait passer l'Ontario de 117/124 à 124/124.
 */
export function cleNom(nom) {
  const plie = plierNom(nomCourant(nom));
  const mots = plie.split(' ').filter((m) => m.length > 1);
  if (mots.length < 2) return plie;
  return `${mots[0]} ${mots[mots.length - 1]}`;
}

/**
 * Les partis siégeant à la Chambre d’assemblée, tels que members-index.js les écrit, relevés le
 * 16 déc. 2026 : Progressive Conservative 20, Liberal 15, Independent/Non-Affiliated 3,
 * New Democrat 2 = 40. Le nom français est une TRADUCTION — T.-N.-L. ne publie aucun nom de parti
 * en français. Un parti absent de cette table arrête deputes.js : on n'étiquette personne au hasard.
 */
export const PARTIS = {
  'Progressive Conservative':   { code: 'PC',  en: 'Progressive Conservative',     fr: 'Parti progressiste-conservateur' },
  'Liberal':                    { code: 'LIB', en: 'Liberal',                      fr: 'Parti libéral' },
  'New Democrat':               { code: 'NPD', en: 'New Democrat',                 fr: 'Nouveau Parti démocratique' },
  'Independent/Non-Affiliated': { code: 'IND', en: 'Independent/Non-Affiliated',   fr: 'Indépendant·e / non inscrit·e' },
};

/**
 * L’apostrophe française (19 déc. 2026). Les modèles de langage écrivent la droite, « l'alcool »,
 * alors que tout le reste du site porte la courbe, « l’alcool » : à l’écran, la droite signe le
 * texte comme venant d’une machine. On ne le demande pas au modèle, qui l’oublierait : on le
 * corrige dans le code, à l’écriture.
 *
 * Uniquement le FRANÇAIS. Les titres officiels anglais de la Chambre d’assemblée portent la
 * droite. On ne retouche pas une source.
 *
 * Touche l’apostrophe qui suit une lettre ET qui précède une lettre, un chiffre ou un guillemet
 * ouvrant : « l'alcool », « jusqu'à », « la définition d'« organisme » ». Une droite isolée, ou
 * qui ouvre une citation, n’est pas une élision et reste telle quelle.
 */
export const apostropheFr = (s) => String(s ?? '').replace(/(\p{L})'(?=[\p{L}\p{N}«“"])/gu, '$1\u2019');
