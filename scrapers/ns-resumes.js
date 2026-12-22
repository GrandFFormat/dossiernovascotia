// Scraper — les résumés en langage clair des projets de loi de la Nouvelle-Écosse, et leur titre français.
//
// CE QUE FAIT CE SCRIPT. Pour chaque projet de loi, il lit le TEXTE OFFICIEL déposé à l'Assemblée
// (le PDF « as introduced » du tableau de bord) et demande à Claude d'en tirer trois à sept puces en
// langage courant, en anglais ET en français, plus une traduction française du titre.
//
// L'ALBERTA NE PUBLIE QU'EN ANGLAIS. Les deux résumés viennent donc du même texte anglais : le
// français n'est pas une traduction du résumé anglais, c'est un résumé rédigé en français depuis le
// texte officiel (règle 1 du guide : jamais résumer une traduction). La fiche le dit (summarySource
// dans bills.js). Le titre français va dans data/titres-fr.json, marqué non officiel.
//
// UN SEUL APPEL PAR PROJET (3 déc. 2026). Le texte source est le même pour les deux langues : l'envoyer
// une fois au lieu de deux coupe le coût d'entrée de moitié (environ 4 $ → 2 $ pour la session 2).
//
// CE QUE LE RÉSUMÉ N'EST PAS : une donnée officielle. Il est marqué, daté, le modèle est nommé, et la
// fiche renvoie toujours au PDF de l'Assemblée. La consigne interdit d'ajouter quoi que ce soit
// d'absent du texte, de juger, et de meubler un projet purement procédural (« sansContenu »).
//
// LES NOTES EXPLICATIVES. Les projets modificatifs de la Nouvelle-Écosse reproduisent, en « Explanatory
// Notes », le texte actuel des articles modifiés. La consigne dit au modèle de résumer ce que le
// projet CHANGE, pas la loi actuelle.
//
// L'ARGENT. Rien n'est jamais repayé : la signature d'un résumé porte le modèle, la version de la
// consigne et l'empreinte du texte source. `--dry-run` chiffre le travail sans dépenser (mais lit les
// PDF qui manquent au cache, à 10 secondes chacun).
//
// CLÉ : ANTHROPIC_API_KEY, prise dans l'environnement ou dans api.env — jamais dans le dépôt,
// api.env est ignoré par git.
//
// Usage :
//   node scrapers/ns-resumes.js --dry-run       ce que ça coûterait, sans rien dépenser
//   node scrapers/ns-resumes.js --limit 4       un petit lot (4 projets) pour relire à la main
//   node scrapers/ns-resumes.js                 tout ce qui manque
//   node scrapers/ns-resumes.js --session 2     une seule session
//   node scrapers/ns-resumes.js --hors-ligne    seulement les textes déjà en cache
//   node scrapers/ns-resumes.js --nums 36,68    ces projets seulement
//   node scrapers/ns-resumes.js --groupe        un seul envoi, à moitié prix (pour un gros lot)

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { lire, apostropheFr } from './ns-commun.js';

const ecrireJson = (chemin, donnees) => writeFileSync(chemin, `${JSON.stringify(donnees, null, 1)}\n`, 'utf8');

const SOURCE = 'data/bills.json';
const SORTIE = 'data/resumes.json';
const TITRES = 'data/titres-fr.json';
const CACHE_TEXTES = 'data/textes';

const MODELE = 'claude-sonnet-5';
const VERSION_CONSIGNE = 4;        // à incrémenter quand la consigne change
// v2 (18 déc. 2026) : la v1 venait de l'Alberta. Elle disait que les « Explanatory Notes » sont à
// la fin du projet puis recopient la loi en vigueur, donc de s'en méfier. Mesuré sur les 42 textes
// de N.-É. : elles sont AVANT « BE IT ENACTED » dans 40 cas, jamais après. Elles décrivent ce
// que le projet ferait, donc la v1 écartait la meilleure source.
// v3 (18 déc. 2026, T.-N.-L.) : le premier lot d'essai avait écrit le terme du Québec ; le nom de
// l'assemblée est fixé dans la consigne. En Nouvelle-Écosse : « Assemblée législative ».
// v4 (21 déc. 2026, N.-É.) : « on or after November 1 » était rendu par « après le 1er novembre ».
const MAX_SIGNES = Infinity;   // aucun plafond : la N.-É. a peu de très longs projets, et Martin a tranché pour « sans plafond »
const MAX_PUCES = 7;
const MAX_JETONS_SORTIE = 2000;    // deux listes de puces et un titre : jamais coupé au milieu
const TARIF = { entree: 3, sortie: 15 };   // $ US par million de jetons, pour l'estimation seulement

/* ─── La consigne ─────────────────────────────────────────────────────────── */

const CONSIGNE = `You write plain-language summaries of bills of the House of Assembly of Nova Scotia for an independent citizen website, for readers in a hurry or who struggle with long blocks of text. The site is bilingual: you return the SAME summary twice, once written in ENGLISH (puces_en) and once written in FRENCH (puces_fr), plus a French translation of the bill's title (titre_fr). The bill text is in English (Nova Scotia publishes its bills in English only); write the French bullets directly from that text, in natural Canadian French.

Format, for each language:
- Between 3 and ${MAX_PUCES} bullets. Never more than ${MAX_PUCES}, however complex the bill: keep the ones that matter most to the public and drop the rest.
- One concrete idea per bullet, ordinary words, about fifteen words maximum.
- No introduction, no conclusion, no heading — bullets only.
- The French and English bullets say the same things, in the same order.
- In French, translate the names of Nova Scotia acts and bodies into plain French when the translation is obvious; otherwise keep the English name.
- In French, the legislature is ALWAYS called « Assemblée législative » (the House of Assembly). Never « Chambre d'assemblée », never « Assemblée nationale » — those are other provinces. Someone appointed by it is « haut fonctionnaire de l’Assemblée législative ».

French title (titre_fr): a faithful French translation of the English title, without the bill number, in Canadian legislative style (« Loi modifiant… », « Loi de 2026 sur… »).

Substance:
- Summarise ONLY what the supplied text actually says. Never invent, never infer, never add context from your own knowledge.
- The "Explanatory Notes" come FIRST in a Nova Scotia bill, before "BE IT ENACTED". They state what the bill would do, so they are usually the clearest statement of the change: use them. Where a note quotes the CURRENT law to set the context, do not summarise that quote as if it were the change. Say what the bill CHANGES.
- Stay neutral: no value judgement (good/bad, welcome/controversial), no opinion, no verdict on anyone.
- Do not describe the legislative process (readings, committee, royal assent) — the site already shows that elsewhere. Say what the bill DOES.
- Prefer concrete changes that reach people — amounts, obligations, prohibitions, new bodies, dates — over legal machinery.
- Never recompute or round a figure: copy it as the text gives it.
- Keep dates exact in both languages: "on or after November 1" is « à compter du 1er novembre » or « le 1er novembre ou après », never « après le 1er novembre ».
- If the text is procedural, too short or too technical to summarise honestly, set sansContenu to true and return empty bullet lists (still give titre_fr). That is a valid answer, and a better one than padding.`;

const OUTIL = {
  name: 'resume',
  description: 'Returns the bill summary as bullets in English and in French, and the French title.',
  input_schema: {
    type: 'object',
    properties: {
      puces_en: { type: 'array', items: { type: 'string' }, maxItems: MAX_PUCES, description: 'The bullets, written IN ENGLISH.' },
      puces_fr: { type: 'array', items: { type: 'string' }, maxItems: MAX_PUCES, description: 'Les mêmes puces, rédigées EN FRANÇAIS.' },
      titre_fr: { type: 'string', description: 'La traduction française du titre anglais, sans le numéro du projet.' },
      sansContenu: { type: 'boolean', description: 'True if the text does not allow an honest summary (procedural, too short, too technical).' },
    },
    required: ['puces_en', 'puces_fr', 'titre_fr', 'sansContenu'],
  },
};

/* ─── Le texte officiel ───────────────────────────────────────────────────── */

const empreinte = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);

// Nouvelle-Écosse publie ses projets de loi en HTML, pas en PDF (18 déc. 2026). Ce lecteur venait de
// l'Alberta, qui publie des PDF : il cherchait `projet.presentationPdfUrl`, un champ qui n'existe
// pas ici. Le journal du robot écrivait « aucun PDF publié » 44 fois sur 44 : aucun résumé n'a
// jamais été écrit. Les textes, eux, étaient déjà là : scrapers/textes.js les met en cache sous
// data/textes/{id}.html. On lit ce cache.
//
// Les sauts de ligne sont gardés aux balises de bloc : un projet de loi aplati en une seule ligne
// perd ses articles. Le modèle résume mal ce qu'il ne peut pas découper.
const ENTITES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: '\u2019', lsquo: '\u2018',
  ldquo: '\u201c', rdquo: '\u201d', ndash: '\u2013', mdash: '\u2014', sect: '\u00a7', deg: '\u00b0', hellip: '\u2026' };

// Pas exporté : ce fichier lance main() au chargement, alors l'importer ferait travailler le
// robot. Pour la réutiliser ailleurs un jour, la déplacer dans scrapers/ns-commun.js.
function htmlEnTexte(html) {
  return String(html ?? '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    // Les retours du FICHIER d'abord : ces pages sont des exports Word où un même paragraphe est
    // coupé sur dix lignes. Sans ça, « First\nSession » passerait pour deux paragraphes.
    .replace(/\s+/g, ' ')
    .replace(/<\/(p|div|tr|li|h[1-6]|blockquote|table)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&([a-z]+);/gi, (m, n) => ENTITES[n.toLowerCase()] ?? m)
    .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d))
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Le texte anglais d'un projet, depuis le cache HTML de scrapers/textes.js. */
async function texteOfficiel(projet) {
  mkdirSync(CACHE_TEXTES, { recursive: true });
  const chemin = `${CACHE_TEXTES}/${projet.id}.html`;
  let html = existsSync(chemin) ? readFileSync(chemin, 'utf8') : null;
  if (!html) {
    // Le robot repart d'un disque vide : data/textes/ est hors de git. Si textes.js n'a pas
    // tourné, on va chercher la page nous-mêmes et on garnit le cache, comme lui.
    if (!projet.url) return null;
    // --hors-ligne : la récolte lit déjà le site ; on ne double pas ses lectures.
    if (aDrapeau('hors-ligne')) return undefined;
    // Un HTTP 500 (fréquent ici) saute CE projet, sans titre seul : il sera repris au passage suivant.
    try { html = await lire(projet.url); }
    catch (e) { console.log(`  projet ${projet.numero} — texte refusé par la source (${e.message.slice(-20)})`); return undefined; }
    writeFileSync(chemin, html, 'utf8');
  }
  const brut = htmlEnTexte(html);
  // Trop court pour être un projet de loi : page d'erreur, texte pas encore publié, redirection.
  // On rend null plutôt que de lever : le projet est sauté. Un résumé déjà écrit reste en place.
  return brut.length < 200 ? null : brut;
}

/* ─── Le travail ──────────────────────────────────────────────────────────── */

const args = process.argv.slice(2);
const aDrapeau = (nom) => args.includes(`--${nom}`);
const valeur = (nom) => {
  const i = args.indexOf(`--${nom}`);
  return i >= 0 ? args[i + 1] : null;
};

async function main() {
  const projetsFichier = JSON.parse(readFileSync(SOURCE, 'utf8'));
  const limite = Number(valeur('limit')) || Infinity;
  const session = valeur('session') ? Number(valeur('session')) : null;
  const essai = aDrapeau('dry-run');
  const nums = valeur('nums')?.split(',') || null;

  const deja = existsSync(SORTIE) ? JSON.parse(readFileSync(SORTIE, 'utf8')) : { resumes: {} };
  const resumes = deja.resumes || {};
  const titres = existsSync(TITRES) ? JSON.parse(readFileSync(TITRES, 'utf8')) : {};
  titres.titres ||= {};

  // Les plus récents d'abord : la session en cours compte le plus.
  const projets = projetsFichier.bills
    .filter((p) => !session || p.introSession === session)
    .filter((p) => !nums || nums.includes(String(p.num)))
    .sort((a, b) => (b.introSession - a.introSession) || String(a.num).localeCompare(String(b.num), 'en', { numeric: true }));
  console.log(`Résumés en langage clair — ${projets.length} projets de loi`);
  console.log(`modèle ${MODELE}, consigne v${VERSION_CONSIGNE}${essai ? ' — ESSAI, rien ne sera dépensé' : ''}`);

  const aFaire = [];
  // Un projet déposé dont le texte n'est pas encore publié n'a pas de résumé (on n'invente rien),
  // mais il paraît quand même sur le site : sans titre français, la version française l'affichait
  // en anglais (n° 37 et 44, 19 déc. 2026). Son titre se traduit seul, depuis le titre officiel.
  const titresSeuls = [];
  for (const projet of projets) {
    projet.numero = `${projet.legislature}-${projet.introSession}-${projet.num}`;
    const texte = await texteOfficiel(projet);
    if (texte === undefined) continue;   // pas lu cette fois-ci : on ne conclut rien
    if (!texte) {
      console.log(`  projet ${projet.numero} — aucun texte lisible`);
      if (!titres.titres[projet.numero] && (projet.titleEn || projet.title)) titresSeuls.push(projet);
      continue;
    }
    const tronque = texte.length > MAX_SIGNES;
    const envoye = tronque ? texte.slice(0, MAX_SIGNES) : texte;
    const signature = `${MODELE}|v${VERSION_CONSIGNE}|${empreinte(envoye)}`;
    const fait = (l) => resumes[`${projet.numero}-${l}`]?.signature === signature || resumes[`${projet.numero}-${l}`]?.relu;
    if (fait('en') && fait('fr')) continue;
    aFaire.push({ projet, texte: envoye, tronque, signature, signes: texte.length });
  }

  if (!aFaire.length && !titresSeuls.length) {
    console.log('\nTout est à jour : aucun résumé à refaire.');
    return;
  }
  if (titresSeuls.length) console.log(`\n${titresSeuls.length} titre(s) à traduire seul(s), sans texte : n° ${titresSeuls.map((p) => p.num).join(', ')}`);

  const lot = aFaire.slice(0, limite);
  if (lot.length) {
    const jetonsEntree = lot.reduce((n, x) => n + Math.ceil(x.texte.length / 4) + 700, 0);
    const jetonsSortie = lot.length * 900;   // deux listes de puces et un titre
    const cout = (jetonsEntree / 1e6) * TARIF.entree + (jetonsSortie / 1e6) * TARIF.sortie;
    console.log(`\n${aFaire.length} projets à résumer (FR + EN)${lot.length < aFaire.length ? `, ${lot.length} dans ce lot` : ''}`);
    console.log(`  textes : médiane ${mediane(lot.map((x) => x.signes))} signes, `
      + `le plus long ${Math.max(...lot.map((x) => x.signes))}, `
      + `${lot.filter((x) => x.tronque).length} tronqué(s) au-delà de ${MAX_SIGNES}`);
    console.log(`  estimation : ${cout.toFixed(2)} $ US au plein tarif`);
  }

  if (essai) {
    console.log('\nEssai : aucun appel au modèle, rien n\'a été écrit (les textes lus restent en cache).');
    return;
  }

  const cle = process.env.ANTHROPIC_API_KEY || cleDepuisFichier();
  if (!cle) throw new Error('ANTHROPIC_API_KEY manque — ni dans l\'environnement, ni dans api.env.');
  const anthropic = new Anthropic({ apiKey: cle });

  let faits = 0;
  let coutReel = 0;
  const enregistrer = () => {
    ecrireJson(SORTIE, {
      luLe: new Date().toISOString(),
      modele: MODELE,
      versionConsigne: VERSION_CONSIGNE,
      avis: 'Résumés écrits par un modèle de langage à partir du texte officiel anglais de l\'Assemblée. Ils ne sont pas officiels.',
      resumes,
    });
    ecrireJson(TITRES, {
      avis: 'Traductions françaises des titres, faites par un modèle de langage. L’Assemblée législative de la Nouvelle-Écosse ne publie qu’en anglais : aucun de ces titres n’est officiel.',
      modele: MODELE,
      titres: titres.titres,
    });
  };
  // Les titres seuls : un court appel par projet, le titre officiel anglais et rien d'autre.
  for (const projet of titresSeuls) {
    const reponse = await anthropic.messages.create({
      model: MODELE,
      max_tokens: 200,
      system: 'Translate the title of a bill of the House of Assembly of Nova Scotia into French, in Canadian legislative style (« Loi modifiant la Loi sur… » for « … Act (Amdt.) », « Loi sur… » for « … Act »). Translate the names of acts into plain French when the translation is obvious. Reply with the French title only, without the bill number, quotes or comment.',
      messages: [{ role: 'user', content: projet.titleEn || projet.title }],
    });
    const u = reponse.usage;
    coutReel += (u.input_tokens / 1e6) * TARIF.entree + (u.output_tokens / 1e6) * TARIF.sortie;
    const fr = reponse.content.find((c) => c.type === 'text')?.text?.trim().replace(/^["«\s]+|["»\s]+$/g, '');
    if (fr && fr.length < 300 && !/\n/.test(fr)) {
      titres.titres[projet.numero] = apostropheFr(fr.replace(/^Projet de loi\s+\S+\s*,\s*/i, ''));
      console.log(`  ${projet.numero} — titre seul : ${titres.titres[projet.numero]}`);
    } else console.log(`  ${projet.numero} — titre seul ÉCARTÉ (réponse mal formée)`);
    enregistrer();
  }
  // Quatre projets à la fois : 309 à la file prendraient près d'une heure.
  const demande = (x) => {
    const entete = x.tronque
      ? `\n\nWARNING: the text below was TRUNCATED at ${MAX_SIGNES} characters. Summarise what you read, without pretending to cover the rest.`
      : '';
    const titre = x.projet.titleEn || x.projet.title;
    return {
      model: MODELE,
      max_tokens: MAX_JETONS_SORTIE,
      system: CONSIGNE + entete,
      tools: [OUTIL],
      tool_choice: { type: 'tool', name: 'resume' },
      messages: [{ role: 'user', content: `Bill ${x.projet.num}, ${titre}\n\n${x.texte}` }],
    };
  };
  // Le tarif d'un envoi groupé (Batches API) est la moitié du plein tarif.
  const recevoir = (x, reponse, rabais = 1) => {

    const sortie = reponse.content.find((c) => c.type === 'tool_use')?.input;
    if (!sortie) throw new Error(`projet ${x.projet.numero} : le modèle n'a pas répondu par l'outil.`);
    const u = reponse.usage;
    coutReel += rabais * ((u.input_tokens / 1e6) * TARIF.entree + (u.output_tokens / 1e6) * TARIF.sortie);

    let puces = { en: [], fr: [] };
    if (!sortie.sansContenu) {
      try {
        puces = { en: normaliserPuces(sortie.puces_en, x, 'en'), fr: normaliserPuces(sortie.puces_fr, x, 'fr') };
      } catch (e) { console.log(`  ${x.projet.numero} — ÉCARTÉ : ${e.message}`); return; }
    }
    if (typeof sortie.titre_fr === 'string' && sortie.titre_fr.trim() && sortie.titre_fr.length < 300) {
      titres.titres[x.projet.numero] = apostropheFr(sortie.titre_fr.trim().replace(/^Projet de loi\s+\S+\s*,\s*/i, ''));
    }
    for (const langue of ['en', 'fr']) {
      resumes[`${x.projet.numero}-${langue}`] = {
        numero: x.projet.numero,
        langue,
        puces: puces[langue],
        sansContenu: !!sortie.sansContenu,
        tronque: x.tronque,
        signature: x.signature,
        modele: MODELE,
        faitLe: new Date().toISOString(),
      };
    }
    faits += 1;
    const etat = sortie.sansContenu ? 'sans contenu à résumer' : `${puces.en.length} + ${puces.fr.length} puces`;
    console.log(`  ${x.projet.numero} — ${etat}${x.tronque ? ', texte tronqué' : ''}`);
    enregistrer();   // après chaque projet : un arrêt en cours de route ne fait rien repayer
  };
  if (aDrapeau('groupe') && lot.length) {
    // --groupe : tout le lot en un envoi, à moitié prix ; la réponse vient en minutes ou en heures.
    // L'identifiant est noté dans data/textes/lot-resumes.txt : --reprendre-lot ID relit un envoi déjà payé.
    let id = valeur('reprendre-lot');
    if (!id) {
      id = (await anthropic.messages.batches.create({
        requests: lot.map((x) => ({ custom_id: x.projet.numero, params: demande(x) })),
      })).id;
      writeFileSync('data/textes/lot-resumes.txt', `${id}\n`);
    }
    console.log(`  envoi groupé ${id}`);
    for (;;) {
      const e = await anthropic.messages.batches.retrieve(id);
      if (e.processing_status === 'ended') break;
      await new Promise((ok) => setTimeout(ok, 20000));
    }
    const parNumero = new Map(lot.map((x) => [x.projet.numero, x]));
    for await (const res of await anthropic.messages.batches.results(id)) {
      const x = parNumero.get(res.custom_id);
      if (!x) continue;
      if (res.result.type !== 'succeeded') { console.log(`  ${res.custom_id} — ÉCHEC : ${res.result.type}`); continue; }
      try { recevoir(x, res.result.message, 0.5); } catch (e) { console.log(`  ${res.custom_id} — ÉCHEC : ${String(e.message).slice(0, 160)}`); }
    }
    enregistrer();
    console.log(`\n${faits} projets résumés (FR + EN), ${coutReel.toFixed(2)} $ US réellement dépensés.`);
    return;
  }
  const file = [...lot];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (file.length) {
      const x = file.shift();
      try { recevoir(x, await anthropic.messages.create(demande(x))); } catch (e) { console.log(`  ${x.projet.numero} — ÉCHEC : ${String(e.message).slice(0, 160)}`); }
    }
  }));
  enregistrer();
  console.log(`\n${faits} projets résumés (FR + EN), ${coutReel.toFixed(2)} $ US réellement dépensés.`);
}

/** Les puces telles qu'on accepte de les publier ; tout le reste est refusé plutôt que rendu de travers. */
function normaliserPuces(brut, x, langue) {
  let puces = brut;
  if (typeof puces === 'string') {
    try { puces = JSON.parse(puces); }
    catch { puces = [...puces.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\"/g, '"')); }
  }
  if (!Array.isArray(puces) || !puces.length) throw new Error(`(${langue}) pas de tableau de puces lisible`);
  // L’apostrophe française sur les puces françaises : le modèle écrit la droite, le reste du site
  // porte la courbe. L’anglais garde la sienne, celle des titres officiels de la Chambre.
  puces = puces.map((p) => (langue === 'fr' ? apostropheFr(String(p).trim()) : String(p).trim())).filter(Boolean);
  if (puces.length > MAX_PUCES) throw new Error(`(${langue}) ${puces.length} puces rendues, le maximum est ${MAX_PUCES}`);
  const trop = puces.find((p) => p.length > 300);
  if (trop) throw new Error(`(${langue}) une puce fait ${trop.length} signes — réponse mal formée`);
  return puces;
}

function mediane(xs) {
  const t = [...xs].sort((a, b) => a - b);
  return t.length % 2 ? t[(t.length - 1) / 2] : Math.round((t[t.length / 2 - 1] + t[t.length / 2]) / 2);
}

function cleDepuisFichier() {
  if (!existsSync('api.env')) return null;
  const m = readFileSync('api.env', 'utf8').match(/^ANTHROPIC_API_KEY\s*=\s*(.+)$/m);
  return m ? m[1].trim().replace(/^["']|["']$/g, '') : null;
}

main().catch((e) => { console.error(e.message); process.exit(1); });
