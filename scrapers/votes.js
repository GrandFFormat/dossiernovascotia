// Les votes nominatifs de la Chambre d'assemblée de Terre-Neuve-et-Labrador.
//
// LA SOURCE EST LE HANSARD, PAS UN PROCÈS-VERBAL (16 déc. 2026).
// Vérifié en ouvrant les documents : l'expression « Votes and Proceedings » n'existe pas à
// T.-N.-L. Ce que la Chambre publie comme registre des travaux s'appelle « Journals », et la
// série s'arrête au 22 mai 2025 — elle ne couvre PAS la 51e Assemblée générale, celle que ce
// site suit. Pour la législature en cours, le seul compte rendu publié est le Hansard, en HTML,
// un fichier par jour de séance : /HouseBusiness/Hansard/ga<LEG>session<SES>/AA-MM-JJ.htm
//
// LA FORME D'UN VOTE NOMINATIF, relevée mot à mot dans le Hansard :
//
//   AN HON. MEMBER: Division.
//   SPEAKER: Division has been called. Call in the Members.
//   Division
//   SPEAKER: Are House Leaders ready? All those in favour of the amendment, please rise.
//   TABLE OFFICER (Russell): John Hogan, Lisa Dempster, … Sheilagh O'Leary.
//   SPEAKER: All those against the amendment, please rise.
//   TABLE OFFICER: Tony Wakeham, Lloyd Parrott, … Eddie Joyce.
//   CLERK (Hawley George): Speaker, the ayes: 16; the nays: 21.
//   SPEAKER: The amendment has been defeated.
//
// Ce qu'il faut en retenir, et qui a dicté le code :
//   • L'ancre n'est PAS « TABLE OFFICER ». Ce rôle lit aussi le titre des projets de loi
//     (« A bill, An Act Respecting the Disability Advocate. (Bill 1) ») et répond aux
//     questions en comité. Trois séances en portent une sans le moindre vote. L'ancre est
//     la formule « All those in favour … please rise/stand », suivie de sa liste.
//   • En comité plénier, c'est le CHAIR qui préside, pas le SPEAKER.
//   • La Chambre dit « please rise » ET « please stand » : les deux comptent.
//   • Le greffier annonce les totaux (« the ayes: 16; the nays: 21 »), mais PAS toujours.
//     Quand il les annonce, on les compare à ce qu'on a lu et on refuse le vote s'ils
//     divergent. Quand il ne les annonce pas, on publie le compte lu, sans filet.
//   • Les noms sont COMPLETS (« John Hogan »), pas des initiales. C'est ce qui permet de
//     distinguer James Dinn de Paul Dinn, et Jim Parsons de Pam Parsons.
//   • Le Hansard contient des coquilles : « Betina Ford » le 11 mars, « Bettina Ford » le
//     30. On rattrape par le nom de famille SEULEMENT s'il ne désigne qu'une personne.
//
// Le fichier de sortie garde exactement la forme attendue par scrapers/build-votes-data.js.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { load } from 'cheerio';
import { lire, lirePage, texte, HOTE } from './nl-commun.js';

const OUT_PATH = 'data/votes.json';
const CACHE_PATH = 'data/votes-hansard.json';
const SESSION = (leg, ses) => `/HouseBusiness/Hansard/ga${leg}session${ses}/`;

/* ------------------------------------------------------------------ lecture */

/**
 * Les séances d'une session, dans l'ordre.
 * Le nom de fichier COMMENCE par la date, mais ne s'y arrête pas toujours :
 * « 26-04-29Budget Day.htm » est une vraie séance. Un motif strict AA-MM-JJ.htm l'écartait
 * en silence — on accepte donc tout ce qui commence par une date et on laisse la lecture
 * décider. « 25-11-03ElectionofSpeaker.htm » entre aussi : la présidence est élue au
 * scrutin secret, la lecture n'y trouve rien, et c'est très bien ainsi.
 * (L'astérisque de l'index ne marque pas une révision : « Dates that are marked with an
 * asterisk (*) indicate that a Night Sitting took place », les deux séances étant réunies
 * dans un seul document.)
 */
async function seances(leg, ses) {
  const $ = await lirePage(SESSION(leg, ses));
  const zone = $('#maincontent').length ? $('#maincontent') : $('body');
  const vus = new Map();
  zone.find('a[href]').each((_, a) => {
    const href = String($(a).attr('href') || '').trim();
    const m = href.match(/^(\d\d)-(\d\d)-(\d\d)[^/]*\.html?$/i);
    if (m && !vus.has(href)) vus.set(href, { fichier: href, session: ses, date: `20${m[1]}-${m[2]}-${m[3]}` });
  });
  return [...vus.values()].sort((a, b) => a.fichier.localeCompare(b.fichier));
}

/** Le texte lisible d'une séance, espaces normalisées. */
const texteSeance = (html) => texte(load(html)('body').html()).replace(/\s+/g, ' ').trim();

/* ------------------------------------------------------------- les divisions */

// « All those in favour of the amendment, please rise. » / « … please stand. »
// L'objet est parfois absent (« All those in favour, please rise. »), et l'appel du
// « contre » s'écrit sans « of » : « All those against the amendment, please rise. »
const APPEL = /All those (in favour|against)(?:\s+(?:of\s+)?([^,.]{1,90}?))?\s*,?\s*please\s+(?:rise|stand)\s*\.?/gi;

// QUI LIT LA LISTE. L'officier de table d'habitude, MAIS le 27 mai 2026 c'est le greffier
// qui lit le « contre », et il enchaîne le décompte dans la même réplique. Prendre
// « CLERK » comme simple borne d'arrêt faisait perdre ce vote en silence.
// La casse varie aussi : « TABLE OFFICER » le 11 mars, « Table Officer » le 30.
const LECTEUR = /(?:TABLE OFFICER|CLERK)(?:\s*\([^)]*\))?\s*:\s*/gi;
// Un segment de liste s'arrête au prochain intervenant, ou au décompte collé derrière.
const FIN_SEGMENT = /\b(?:SPEAKER|CHAIR|TABLE OFFICER|CLERK|SOME HON|AN HON)\b|(?:Mr\.\s*)?Speaker,\s*the ayes:/i;
const TOTAUX = /the ayes:\s*(\d+)\s*;\s*the nays:\s*(\d+)/i;
const ISSUE = /\bThe (amendment|motion|resolution|subamendment|bill|closure motion)\s+(?:has been|is|was)\s+(carried|defeated|lost|passed)/i;
// Chaque vote nominatif ouvre un bloc intitulé « Division », suivi de la présidence.
// On les compte pour savoir si on en a manqué un. On ne compte PAS « Division has been
// called » : le 22 avril 2026, la présidence a dit « I'm assuming Division is being
// called. I never heard anyone say the word. » — la formule manquait, le vote non.
const BLOC_DIVISION = /\bDivision\s+(?:SPEAKER|CHAIR)\b/g;
// QUI PRÉSIDE CE VOTE-LÀ. Le Hansard le nomme entre parenthèses (« CHAIR (Dwyer): »,
// « SPEAKER (Lane): »). Il faut le savoir : qui préside ne vote pas, et sans ça le
// taux de présence le compte absent. Jeff Dwyer affichait 80 % alors qu'il présidait
// les trois votes « manqués ».
const PRESIDE = /\b(SPEAKER|CHAIR)\s*\(([^)]{2,40})\)\s*:/g;

/**
 * Les noms d'un segment : « John Hogan, Lisa Dempster, … »
 * Le titre de courtoisie qui ouvre l'annonce du décompte (« … Sheilagh O'Leary. Mr.
 * Speaker, the ayes: 22 ») se collait au dernier nom et faisait refuser tout le vote.
 */
function nomsDeLaListe(brut) {
  return String(brut || '')
    .split(/,| and /)
    .map((s) => s.replace(/[.\u2014\u2013]/g, ' ').replace(/\s+/g, ' ').trim())
    .map((s) => s.replace(/\s+(?:Mr|Mrs|Ms|Madam|Hon|Speaker|Chair)$/i, '').trim())
    .filter((s) => {
      const mots = s.split(' ');
      return mots.length >= 2 && mots.length <= 5 && /^[A-Z]/.test(s)
        && !/^(?:Mr|Mrs|Ms|Madam|Hon|The|A|An)\s/i.test(s);
    });
}

/**
 * Tous les noms lus dans une fenêtre, reprises comprises : le 4 novembre 2026, la liste
 * est coupée par « SOME HON. MEMBERS: Oh, oh! » puis reprise — n'en lire que la première
 * moitié donnait 13 noms contre les 15 annoncés.
 */
function listesDe(fenetre) {
  const noms = [];
  let fin = 0;
  for (const m of String(fenetre).matchAll(LECTEUR)) {
    const reste = fenetre.slice(m.index + m[0].length);
    const arret = reste.search(FIN_SEGMENT);
    const trouves = nomsDeLaListe(arret >= 0 ? reste.slice(0, arret) : reste);
    if (trouves.length) {
      noms.push(...trouves);
      fin = m.index + m[0].length + (arret >= 0 ? arret : reste.length);
    }
  }
  return noms.length ? { noms, fin } : null;
}

// CE QUI EST MIS AUX VOIX, dans les mots mêmes de la présidence.
// On a d'abord essayé de remonter jusqu'au texte complet de la motion déposée. Mauvaise
// idée : entre son dépôt et le vote, d'autres motions passent (une mise en comité, une
// suspension), et la plus récente n'est pas celle qu'on vote. Le 30 mars 2026, le vote
// sur un amendement se retrouvait décrit comme « this House do now stand in recess ».
// On s'en tient donc aux trois formules que la présidence prononce JUSTE avant de voter :
// elles sont courtes, mais elles portent sur CE vote-là et sur aucun autre.
const QUESTION = /(?:We(?:\u2019|')re now voting on|The question is,\s*shall|Is it the pleasure of the House to adopt)\s+([^.?]{1,120}?)(?:\s+carry)?\s*[.?]/gi;

/** La dernière question énoncée avant le vote. */
function questionDe(avant) {
  const trouves = [...String(avant).matchAll(QUESTION)]
    .map((m) => m[1].replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  return trouves.length ? trouves[trouves.length - 1] : null;
}

/* Les tournures que la Chambre emploie, et leur nom français. Ce sont des termes de
   procédure parlementaire courants, pas des traductions libres. Une tournure absente de
   cette table reste en anglais, entre guillemets : on ne traduit pas au jugé. */
const OBJETS = [
  // null : le Hansard ne dit rien de plus que l'étape. Mieux vaut une carte qui l'avoue
  // qu'un titre comme « Amendement — Amendement », qui répète le mot sans rien apprendre.
  [/^the (?:main )?budget motion$/i,                     'Motion du budget',        'Budget motion'],
  [/^the closure motion$/i,                              'Motion de clôture',       'Closure motion'],
  [/^the sub-?amendment$/i,                              null,                      null],
  [/^the amendment$/i,                                   null,                      null],
  [/^the (?:amended motion|motion as amended)$/i,        'Motion amendée',          'Motion as amended'],
  [/^the main motion$/i,                                 'Motion principale',       'Main motion'],
  [/^the private Member.s (?:motion|resolution)$/i,      'Motion d\u2019un·e député·e', "Private Member's motion"],
  [/^the resolution$/i,                                  'Résolution',              'Resolution'],
  [/^the motion$/i,                                      null,                      null],
];

/** Le nom de l'objet du vote, en français et en anglais. */
function nommerObjet(objet) {
  const o = String(objet || '').replace(/\s+/g, ' ').trim();
  if (!o) return null;
  // fr vaut null quand le Hansard ne dit rien de plus que l'étape : la carte l'écrira.
  for (const [re, fr, en] of OBJETS) if (re.test(o)) return fr === null ? null : { fr, en };
  return { fr: `\u00ab\u00a0${o}\u00a0\u00bb`, en: `\u201c${o}\u201d` };   // mot à mot, jamais traduit au jugé
}

const ETAPES = {
  deuxieme: ['Deuxième lecture', 'Second Reading'],
  troisieme: ['Troisième lecture', 'Third Reading'],
  amendement: ['Amendement', 'Amendment'],
  'sous-amendement': ['Sous-amendement', 'Subamendment'],
  cloture: ['Clôture du débat', 'Closure of debate'],
  motion: ['Motion', 'Motion'],
};

/** L'étape, déduite de l'objet de l'appel puis du texte qui précède. */
function etapeDe(objet, avant) {
  const o = String(objet || '').toLowerCase();
  if (/subamendment|sub-amendment/.test(o)) return 'sous-amendement';
  if (/amendment/.test(o)) return 'amendement';
  if (/closure/.test(o)) return 'cloture';
  const queue = String(avant || '').slice(-2000);
  if (/\bbe now read a third time\b/i.test(queue)) return 'troisieme';
  if (/\bbe now read a second time\b/i.test(queue)) return 'deuxieme';
  if (/\bclosure motion\b/i.test(queue)) return 'cloture';
  return 'motion';
}

/**
 * Le numéro du projet de loi, s'il y en a un : le plus proche AVANT le vote, et
 * SEULEMENT pour une étape de projet de loi. Sans cette réserve, un projet de loi
 * simplement nommé en passant s'accroche à la motion d'un·e député·e — le 27 mai 2026,
 * le vote sur la motion du budget se retrouvait étiqueté « projet de loi 13 ».
 */
function billDe(avant, etape) {
  if (!['deuxieme', 'troisieme', 'cloture'].includes(etape)) return null;
  const proches = [...String(avant).slice(-2500).matchAll(/\bBill\s+(\d{1,3})\b/gi)];
  return proches.length ? Number(proches[proches.length - 1][1]) : null;
}

/**
 * Les votes nominatifs d'une séance, plus le nombre de votes ANNONCÉS : si les deux
 * ne concordent pas, la séance est signalée au lieu d'être passée sous silence.
 */
export function lireVotes(t) {
  const appels = [...t.matchAll(APPEL)];
  const votes = [];
  for (let i = 0; i < appels.length; i++) {
    const a = appels[i];
    if (a[1].toLowerCase() !== 'in favour') continue;
    const b = appels[i + 1];
    if (!b || b[1].toLowerCase() !== 'against') continue;   // appel isolé : on ne devine pas

    // Le « pour » se cherche ENTRE les deux appels : il ne peut pas déborder sur le « contre ».
    const entre = t.slice(a.index + a[0].length, b.index);
    const apresB = t.slice(b.index + b[0].length);
    // Le « contre » s'arrête avant l'appel suivant : le 22 avril 2026, deux votes se
    // suivent sans décompte entre eux, et une fenêtre libre faisait lire 54 noms pour 17.
    const suivant = appels[i + 2] ? appels[i + 2].index - (b.index + b[0].length) : Infinity;
    const zone = apresB.slice(0, Math.min(suivant, 5000));
    const tot = zone.match(TOTAUX);
    // Et la liste s'arrête AU DÉCOMPTE : après lui, la séance reprend son cours et
    // l'officier de table lit autre chose (« A bill, An Act… », « Clause 1 »). Sans cette
    // borne, ces bouts entraient dans le vote et le faisaient refuser — trois votes
    // perdus, dont la troisième lecture du projet de loi 9.
    const listable = (tot ? zone.slice(0, tot.index) : zone)
      .replace(/(?:(?:Mr|Mrs|Madam)\.?\s+)?Speaker,?\s*$/i, '');

    const lA = listesDe(entre);
    const lB = listesDe(listable);
    if (!lA || !lB) continue;                                // pas de liste : ce n'est pas un vote nominatif

    const iss = zone.slice(tot ? tot.index : lB.fin).match(ISSUE);

    const avant = t.slice(0, a.index);
    // L'appel nomme souvent l'objet (« All those in favour of the amendment »). Quand il
    // ne le nomme pas, on prend la question que la présidence vient d'énoncer.
    const objet = (a[2] || b[2] || '').replace(/\s+/g, ' ').trim() || questionDe(avant);
    const etape = etapeDe(objet, avant);

    votes.push({
      objet,
      etape,
      billNum: billDe(avant, etape),
      pour: lA.noms,
      contre: lB.noms,
      annonce: tot ? { pour: Number(tot[1]), contre: Number(tot[2]) } : null,
      issue: iss ? { quoi: iss[1].toLowerCase(), resultat: /carried|passed/i.test(iss[2]) ? 'adopte' : 'rejete' } : null,
      preside: /CHAIR\s*:\s*[^.]{0,120}$/i.test(t.slice(Math.max(0, a.index - 200), a.index)) ? 'comite' : 'chambre',
      // Le dernier nommé avant le vote : la présidence peut changer en cours de séance.
      presideNom: (() => {
        const tous = [...avant.matchAll(PRESIDE)];
        return tous.length ? tous[tous.length - 1][2].replace(/\s+/g, ' ').trim() : null;
      })(),
    });
    i++;   // l'appel « against » est consommé
  }
  return { votes, annonces: (t.match(BLOC_DIVISION) || []).length };
}

/**
 * Le rattacheur : un nom du Hansard -> une personne.
 * Exact d'abord (nom complet plié). Sinon le nom de famille, mais UNIQUEMENT s'il ne
 * désigne qu'une seule personne — c'est ce qui absorbe « Betina » pour « Bettina » sans
 * jamais confondre James Dinn avec Paul Dinn.
 */
function rattacheur(personnes) {
  const plier = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[-–—'’.]/g, ' ').replace(/\s+/g, ' ').trim();
  const parComplet = new Map();
  const parFamille = new Map();
  for (const p of personnes) {
    parComplet.set(plier(p.name), p);
    const fam = plier(String(p.officiel || '').split(',')[0]);
    if (!parFamille.has(fam)) parFamille.set(fam, []);
    parFamille.get(fam).push(p);
  }
  return (nom) => {
    const n = plier(nom);
    if (parComplet.has(n)) return parComplet.get(n);
    const mots = n.split(' ');
    // Un nom seul : c'est ainsi que le Hansard nomme la présidence (« SPEAKER (Lane): »).
    // La boucle ci-dessous partait de k = 1 et ne voyait donc jamais ce cas — les 15 votes
    // sortaient « présidence non relevée ».
    const seul = mots.length === 1 ? parFamille.get(n) : null;
    if (seul && seul.length === 1) return seul[0];
    for (let k = 1; k < mots.length; k++) {
      const fam = mots.slice(k).join(' ');
      const liste = parFamille.get(fam);
      if (liste && liste.length === 1) return liste[0];      // nom de famille sans ambiguïté
    }
    return null;
  };
}

/* ----------------------------------------------------------------------- main */

async function main() {
  const lus = JSON.parse(readFileSync('data/deputes.json', 'utf-8'));
  const personnes = [...(lus.deputes || []), ...(lus.anciens || [])];
  if (!personnes.length) throw new Error('data/deputes.json est vide — lance scrapers/deputes.js avant');
  if (personnes.some((p) => p.assnatId == null)) {
    throw new Error('des député·e·s n’ont pas d’identifiant : relance scrapers/deputes.js (il écrit data/deputes-ids.json)');
  }
  const trouver = rattacheur(personnes);

  const { bills, legislature: leg } = JSON.parse(readFileSync('data/bills.json', 'utf-8'));
  const sessions = [...new Set(bills.map((b) => b.introSession))].sort();
  const billSession = (ses, num) => bills.find((b) => b.introSession === ses && String(b.num) === String(num)) || null;

  // Le cache garde les votes DÉJÀ LUS, pas le texte des séances. Une correction de la
  // grammaire doit donc tout faire relire : on l'estampille. À monter d'un cran chaque
  // fois que lireVotes() change, sinon les vieilles lectures survivent à la correction.
  const PARSEUR = 8;
  const cache = existsSync(CACHE_PATH) ? JSON.parse(readFileSync(CACHE_PATH, 'utf-8')) : {};
  if (cache.province !== 'NL' || cache.parseur !== PARSEUR || !cache.seances) {
    if (cache.seances) console.log('  la grammaire a changé : toutes les séances sont relues');
    cache.province = 'NL'; cache.parseur = PARSEUR; cache.seances = {};
  }

  const liste = [];
  for (const ses of sessions) liste.push(...await seances(leg, ses));
  if (!liste.length) throw new Error(`aucune séance de Hansard pour la ${leg}e Assemblée générale`);

  // Une séance déjà lue n'est pas relue, SAUF si elle est récente : le Hansard du soir
  // paraît « partiellement révisé » et la version revue arrive des semaines plus tard.
  // On relit donc par l'ÂGE, pas par le rang : garder « les trois dernières » figeait une
  // séance de novembre dès qu'une seule séance plus récente paraissait.
  const JOURS_REVISION = 70;
  const limite = new Date(Date.now() - JOURS_REVISION * 86400e3).toISOString().slice(0, 10);
  const aLire = liste.filter((s) => !cache.seances[s.fichier] || s.date >= limite);
  console.log(`${liste.length} séances de la ${leg}e Assemblée générale (${aLire.length} à lire, une toutes les cinq secondes)`);

  for (const s of aLire) {
    const chemin = SESSION(leg, s.session) + s.fichier;
    let t;
    try { t = texteSeance(await lire(chemin)); }
    catch (e) { console.error(`  ${s.fichier} ILLISIBLE : ${e.message.slice(0, 80)}`); continue; }
    const v = lireVotes(t);
    cache.seances[s.fichier] = { ...s, url: HOTE + chemin, votes: v.votes, annonces: v.annonces };
    if (v.annonces || v.votes.length) {
      console.log(`  ${s.fichier}  ${v.votes.length} vote(s) lu(s) sur ${v.annonces} annonce(s)`);
    }
    writeFileSync(CACHE_PATH, JSON.stringify(cache) + '\n');   // une coupure ne perd rien
  }

  const votes = [];
  const rejetes = [];
  // Ce qui mérite d'être dit sans empêcher la publication (ne pas mêler aux refus).
  const avertissements = [];
  const numParSession = {};
  for (const s of Object.values(cache.seances).sort((a, b) => a.fichier.localeCompare(b.fichier))) {
    for (const v of s.votes) {
      const raisons = [];
      if (v.annonce && (v.pour.length !== v.annonce.pour || v.contre.length !== v.annonce.contre)) {
        raisons.push(`le greffier annonce ${v.annonce.pour} pour / ${v.annonce.contre} contre, on a lu ${v.pour.length} / ${v.contre.length}`);
      }
      const camp = (noms) => noms.map((n) => {
        const d = trouver(n);
        if (!d) raisons.push(`« ${n} » ne se rattache à personne (ou à plusieurs)`);
        return d && { assnatId: d.assnatId, lastName: String(d.officiel).split(',')[0], riding: d.riding ?? null, party: d.party ?? null };
      });
      const pour = camp(v.pour);
      const contre = camp(v.contre);
      const tous = [...pour, ...contre].filter(Boolean).map((p) => p.assnatId);
      if (new Set(tous).size !== tous.length) raisons.push('une même personne apparaît deux fois dans le vote');
      if (!v.pour.length && !v.contre.length) raisons.push('les deux listes sont vides');
      // Le numéro est attribué AVANT le refus : un vote accepté plus tard ne doit pas
      // renuméroter ceux qui le suivent — les adresses des votes resteraient instables.
      numParSession[s.session] = (numParSession[s.session] || 0) + 1;
      const numVote = numParSession[s.session];
      if (raisons.length) { rejetes.push(`${s.fichier} : ${raisons.join(' ; ')}`); continue; }

      // La présidence du vote : on la nomme si on la rattache, et on le dit si on n'y
      // arrive pas. Elle ne compte jamais comme absente pour CE vote.
      const chef = v.presideNom ? trouver(v.presideNom) : null;
      if (v.presideNom && !chef) {
        avertissements.push(`${s.fichier} : la présidence « ${v.presideNom} » ne se rattache à personne — le vote est publié, mais son taux de présence sera faussé`);
      }

      const [stage, stageEn] = ETAPES[v.etape];
      const bill = v.billNum ? billSession(s.session, v.billNum) : null;
      const nom = nommerObjet(v.objet);
      // null quand le Hansard ne nomme rien de plus que l'étape : la carte l'écrit en toutes
      // lettres au lieu d'afficher un titre qui répète le mot « Motion » sans rien apprendre.
      const subject = bill ? `Projet de loi ${bill.num}, ${bill.title || bill.titleEn}` : (nom ? nom.fr : null);
      const subjectEn = bill ? `Bill ${bill.num}, ${bill.titleEn}` : (nom ? nom.en : null);
      votes.push({
        legislature: leg,
        session: s.session,
        num: numVote,
        url: s.url,
        date: s.date,
        // subject vaut null quand le Hansard ne nomme que l'étape : le titre s'arrête là,
        // sinon il sortait « Motion – null » dans les alertes, le RSS et l'export.
        title: subject ? `${stage} – ${subject}` : stage,
        titleEn: subjectEn ? `${stageEn} – ${subjectEn}` : stageEn,
        stage,
        stageEn,
        subject,
        subjectEn,
        extrait: v.objet,
        billNum: bill ? bill.num : v.billNum,
        // L'issue annoncée par la présidence fait foi ; à défaut, le compte.
        resultat: v.issue ? v.issue.resultat : (pour.length > contre.length ? 'adopte' : 'rejete'),
        totals: { pour: pour.length, contre: contre.length, abstentions: null },
        // Qui présidait : exclu·e du calcul de présence pour ce vote-là.
        presidence: chef ? chef.assnatId : null,
        pour,
        contre,
        // Le Hansard ne consigne aucune abstention : qui ne se lève pas n'est pas nommé.
        abstentions: [],
      });
    }
  }

  // Chaque vote nominatif est annoncé dans le Hansard (« Division has been called »).
  // Si on en a lu moins que d'annonces, on le DIT : un vote manquant ne doit pas
  // disparaître sans trace. C'est ce contrôle qui a révélé le 27 mai 2026, où c'est le
  // greffier et non l'officier de table qui lisait la liste.
  for (const s of Object.values(cache.seances)) {
    const ecart = (s.annonces ?? 0) - s.votes.length;
    if (ecart > 0) rejetes.push(`${s.fichier} : ${ecart} vote(s) annoncé(s) que la lecture n'a pas trouvé(s)`);
    if (ecart < 0) rejetes.push(`${s.fichier} : ${-ecart} vote(s) lu(s) de plus que les ${s.annonces} annoncé(s) — à vérifier au Hansard`);
  }

  writeFileSync(OUT_PATH, JSON.stringify({
    legislature: leg,
    source: `${HOTE}${SESSION(leg, Math.max(...sessions))}`,
    scrapedAt: new Date().toISOString(),
    note: "Votes nominatifs lus dans le Hansard de la Chambre d'assemblée de Terre-Neuve-et-Labrador, le seul compte rendu publié pour la législature en cours. Bien des projets de loi y sont adoptés de vive voix : l'absence de vote nominatif ne veut pas dire l'absence de vote.",
    seancesLues: Object.keys(cache.seances).length,
    votesNonPublies: rejetes,
    avertissements,
    count: votes.length,
    votes,
  }, null, 1) + '\n');

  console.log(`${votes.length} votes nominatifs écrits dans ${OUT_PATH} — ${votes.filter((v) => v.billNum).length} sur un projet de loi`);
  if (rejetes.length) { console.log(`  ⚠ ${rejetes.length} vote(s) NON publié(s) :`); for (const r of rejetes) console.log(`    ${r}`); }
  if (avertissements.length) { console.log(`  ⚠ ${avertissements.length} avertissement(s) :`); for (const a of avertissements) console.log(`    ${a}`); }
}

// Essai sur un texte déjà lu : node scrapers/votes.js --essai fichier.txt
if (process.argv[2] === '--essai') {
  const brut = readFileSync(process.argv[3], 'utf-8');
  const t = /<\w/.test(brut.slice(0, 400)) ? texteSeance(brut) : brut.replace(/\s+/g, ' ').trim();
  const lu = lireVotes(t);
  console.log(`${lu.votes.length} vote(s) lu(s) sur ${lu.annonces} annonce(s)`);
  for (const v of lu.votes) {
    console.log(`\n--- objet : ${v.objet ?? '(aucun)'}  [${v.preside}]  étape : ${v.etape}  bill : ${v.billNum ?? '—'}`);
    console.log(`    pour   (${v.pour.length}) : ${v.pour.join(' | ')}`);
    console.log(`    contre (${v.contre.length}) : ${v.contre.join(' | ')}`);
    console.log(`    annonce : ${v.annonce ? `${v.annonce.pour}/${v.annonce.contre}` : '(aucune)'}   issue : ${v.issue ? `${v.issue.quoi} ${v.issue.resultat}` : '(aucune)'}`);

  }
} else {
  main().catch((err) => {
    console.error('Échec du scraper votes.js :', err.message);
    process.exitCode = 1;
  });
}
