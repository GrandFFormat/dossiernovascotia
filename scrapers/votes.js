// Les votes nominatifs (« recorded votes ») de la House of Assembly de la Nouvelle-Écosse.
//
// LA SOURCE EST LE HANSARD, EN HTML (21 déc. 2026). La Chambre ne publie pas de registre des
// votes ; le compte rendu mot à mot de chaque séance, à
// /legislative-business/hansard-debates/assembly-65-session-1/house_26sep18, porte chaque vote
// nominatif dans un tableau <table class="vote"> à deux colonnes, YEAS et NAYS, un nom par ligne,
// puis le décompte du greffier : « THE CLERK « » : For, 12. Against, 40. » (variantes relevées :
// « For, 45. Against, zero », « For, 36 Against, zero »). Juste après, la présidence dit l'issue :
// « The amendment is defeated. », « The resolution is carried. », « The motion is carried. »
//
// Ce qu'il faut savoir, et qui a dicté le code :
//   • Les noms portent parfois un titre : « Hon. Brian Comer ». On le retire avant de joindre.
//   • Le 26 février 2025, le Hansard nomme 39 personnes là où le greffier compte 40 (Marco
//     MacLeod manque). Quand le compte lu et le compte annoncé divergent, le vote est publié
//     avec le DÉCOMPTE DU GREFFIER en totaux et un avertissement sur la carte, jamais caché.
//   • « [The Clerk called the roll.] » précède chaque vote nominatif : on compte ces appels et
//     on les compare aux tableaux lus. Un écart est dit, pas passé sous silence.
//   • La présidence ne vote pas. Le Hansard l'écrit « THE SPEAKER » sans la nommer : on prend la
//     personne que deputes.js marque role:'speaker', ou rien.
//   • La liste des séances est paginée (?page=0, ?page=1…) et sert souvent en HTTP 500 : les
//     pages lues restent en cache, et une séance déjà lue n'est pas relue (sauf les récentes,
//     dont la version révisée du Hansard arrive des semaines après).
//
// Le fichier de sortie garde exactement la forme attendue par scrapers/build-votes-data.js.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { load } from 'cheerio';
import { lire, texte, dateNS, sansTitres, HOTE, LEGISLATURE } from './ns-commun.js';

const OUT_PATH = 'data/votes.json';
const CACHE_PATH = 'data/votes-hansard.json';
const LISTE = (leg, ses) => `/legislative-business/hansard-debates/assembly-${leg}-session-${ses}`;

/* ------------------------------------------------------------------ lecture */

/** Les séances d'une session, toutes pages confondues : { fichier, date, url, numero }. */
async function seances(leg, ses, cacheListe) {
  const vues = new Map();
  for (let page = 0; page < 20; page++) {
    const chemin = `${LISTE(leg, ses)}?page=${page}`;
    let html;
    try { html = await lire(chemin); cacheListe[chemin] = { html: null, luLe: new Date().toISOString(), lignes: null }; }
    catch (e) {
      console.log(`  ${chemin} : ${e.message.slice(0, 90)}`);
      if (cacheListe[chemin]?.lignes) { for (const l of cacheListe[chemin].lignes) vues.set(l.fichier, l); continue; }
      break;
    }
    const $ = load(html);
    const lignes = [];
    $('a[href*="/hansard-debates/assembly-"]').each((_, a) => {
      const href = String($(a).attr('href') || '');
      const m = href.match(/\/(house_(\d\d)([a-z]{3})(\d\d))$/i);
      if (!m) return;
      const date = dateNS(`20${m[2]}-${m[3][0].toUpperCase()}${m[3].slice(1)}-${m[4]}`);
      if (!date || vues.has(m[1])) return;
      const l = { fichier: m[1], session: ses, date, url: HOTE + href.split('#')[0] };
      vues.set(m[1], l); lignes.push(l);
    });
    cacheListe[chemin].lignes = lignes;
    const suivante = $('.pager a[href*="page=' + (page + 1) + '"]').length > 0;
    if (!lignes.length || !suivante) break;
  }
  return [...vues.values()].sort((a, b) => a.date.localeCompare(b.date) || a.fichier.localeCompare(b.fichier));
}

/* ------------------------------------------------------------- les votes */

const TOTAUX = /For,?\s*(\d+|zero|none)\s*[.;,]?\s*Against,?\s*(\d+|zero|none)/i;
const ISSUE = /\bThe (amendment|sub-?amendment|motion|resolution|bill|question|closure motion)\s+(?:is|has been|was)\s+(carried|defeated|lost|passed|agreed to|negatived)\b/i;
const APPEL = /\[The Clerk call(?:ed|s) the roll\.?\]/gi;
const nombre = (s) => (/^(zero|none)$/i.test(s) ? 0 : Number(s));

const ETAPES = {
  deuxieme: ['Deuxième lecture', 'Second Reading'],
  troisieme: ['Troisième lecture', 'Third Reading'],
  amendement: ['Amendement', 'Amendment'],
  'sous-amendement': ['Sous-amendement', 'Subamendment'],
  cloture: ['Clôture du débat', 'Closure of debate'],
  resolution: ['Résolution', 'Resolution'],
  motion: ['Motion', 'Motion'],
};

/** L'étape, déduite de l'issue annoncée puis du texte qui précède le vote. */
function etapeDe(issue, avant, apres = '') {
  const q = String(avant || '').slice(-2500);
  const quoi = (issue?.quoi || '').toLowerCase();
  if (/sub-?amendment/.test(quoi)) return 'sous-amendement';
  if (/amendment/.test(quoi)) return 'amendement';
  // Ce que la présidence ordonne juste après est la preuve la plus nette de l'étape : « Ordered that
  // the bill do pass » suit la troisième lecture, le renvoi en comité suit la deuxième.
  const suite = String(apres).slice(0, 700);
  if (/Ordered that (?:this|the) bill do pass/i.test(suite)) return 'troisieme';
  if (/Ordered that (?:this|the) bill be referred to/i.test(suite)) return 'deuxieme';
  if (/closure/.test(quoi) || /\bclosure\b/i.test(q.slice(-800))) return 'cloture';
  if (/\bread a third time\b/i.test(q) || /\bthird reading\b/i.test(q.slice(-1200))) return 'troisieme';
  if (/\bread a second time\b/i.test(q) || /\bsecond reading\b/i.test(q.slice(-1200))) return 'deuxieme';
  if (/resolution/.test(quoi)) return 'resolution';
  return 'motion';
}

/** Le numéro de projet de loi le plus proche AVANT le vote, seulement pour une étape de projet. */
function billDe(avant, etape) {
  if (!['deuxieme', 'troisieme', 'cloture', 'amendement', 'sous-amendement'].includes(etape)) return null;
  const proches = [...String(avant).slice(-3000).matchAll(/\bBill\s+(?:No\.\s*)?(\d{1,3})\b/gi)];
  return proches.length ? Number(proches[proches.length - 1][1]) : null;
}

/** Le texte lisible d'un bout de HTML du Hansard. */
const plat = (html) => texte(String(html).replace(/<\/(p|div|tr|li|h\d)>/gi, ' $& '));

/**
 * Les votes nominatifs d'une séance, lus dans son HTML, plus le nombre d'appels nominaux
 * (« The Clerk called the roll »), pour savoir si on en a manqué un.
 */
export function lireVotes(html, trouver = null) {
  const $ = load(html);
  const corps = $('#main-content').parent().length ? $('#main-content').parent() : $('body');
  const brut = corps.html() || '';
  const votes = [];
  const ajouter = (debut, fin, pour, contre) => {
    const avant = plat(brut.slice(Math.max(0, debut - 12000), debut));
    const apres = plat(brut.slice(fin, fin + 1500));
    const tot = apres.match(TOTAUX);
    const iss = apres.match(ISSUE);
    const issue = iss ? { quoi: iss[1].toLowerCase(), resultat: /carried|passed|agreed/i.test(iss[2]) ? 'adopte' : 'rejete' } : null;
    const etape = etapeDe(issue, avant, tot ? apres.slice(tot.index) : apres);
    const enComite = /THE CHAIR\b[^]{0,400}$/i.test(avant.slice(-600));
    // L'ancre de page la plus proche avant le tableau, pour un lien qui tombe sur le vote.
    const ancre = [...brut.slice(Math.max(0, debut - 6000), debut).matchAll(/name="?(HPage\d+)/g)].pop()?.[1] ?? null;
    votes.push({
      debut, pour, contre,
      annonce: tot ? { pour: nombre(tot[1]), contre: nombre(tot[2]) } : null,
      issue, etape,
      billNum: billDe(avant, etape),
      preside: enComite ? 'comite' : 'chambre',
      ancre,
      // Ce que la présidence vient de mettre aux voix, pour la carte : la dernière phrase qui le dit.
      objet: (() => {
        const q = [...avant.matchAll(/(?:The question is[^.?]{0,160}|shall the (?:bill|motion|amendment|resolution)[^.?]{0,120}|Is it agreed[^.?]{0,120})[.?]/gi)].pop();
        return q ? q[0].replace(/\s+/g, ' ').trim() : null;
      })(),
    });
  };
  const tables = [...brut.matchAll(/<table class="vote"[\s\S]*?<\/table>/gi)];
  for (const m of tables) {
    const $t = load(m[0]);
    const entetes = $t('th').map((i, e) => texte($t(e).html())).get();
    if (!/^YEAS/i.test(entetes[0] || '') || !/^NAYS/i.test(entetes[1] || '')) continue;
    const pour = [], contre = [];
    $t('tbody tr').each((i, tr) => {
      const td = $t(tr).find('td');
      const a = sansTitres(texte(td.eq(0).html())), b = sansTitres(texte(td.eq(1).html()));
      if (a) pour.push(a);
      if (b) contre.push(b);
    });
    ajouter(m.index, m.index + m[0].length, pour, contre);
  }

  // LES AUTRES MISES EN PAGE (21 déc. 2026). Quelques séances de 2025 et 2026 n'ont pas le tableau
  // class="vote" : tableau ordinaire, lignes « Hon. A Hon. B » dans des <p>, ou un mélange des deux
  // quand une page tourne. On lit alors le bloc entre l'appel et la ligne du greffier. Une ligne à deux
  // noms se coupe là où les DEUX moitiés sont des personnes connues ; un nom seul va dans la colonne
  // que le greffier dit la plus longue. Et le vote n'est gardé que si les deux comptes tombent
  // EXACTEMENT sur ceux du greffier : sinon il reste compté comme illisible, et c'est dit.
  if (trouver) {
    for (const a of brut.matchAll(/The\s+Clerk\s+call(?:ed|s)\s+the\s+roll/gi)) {
      const reste = brut.slice(a.index, a.index + 15000);
      const g = reste.search(/>THE CLERK</i);
      if (g < 0) continue;
      const bloc = reste.slice(0, g).replace(/<[^>]*$/, '');   // la balise du greffier, coupée en deux
      if (votes.some((v) => v.debut >= a.index && v.debut < a.index + g)) continue;   // déjà lu
      const tot = plat(reste.slice(g, g + 900)).match(TOTAUX);
      if (!tot) continue;
      const fini = { pour: nombre(tot[1]), contre: nombre(tot[2]) };
      const colonnes = { pour: [], contre: [] };
      const longue = fini.pour >= fini.contre ? 'pour' : 'contre';
      const lignes = bloc.split(/<tr[^>]*>|<\/tr>|<p[^>]*>|<\/p>/i).slice(1);
      let propre = true;
      for (const l of lignes) {
        const cellules = l.split(/<td[^>]*>/i).slice(1).map((c) => sansTitres(texte(c)));
        if (cellules.length > 1) {
          if (/^YEAS/i.test(cellules[0])) continue;
          if (cellules[0]) colonnes.pour.push(cellules[0]);
          if (cellules[1]) colonnes.contre.push(cellules[1]);
          continue;
        }
        const t = texte(l).replace(/\[[^\]]*\]?/g, ' ').replace(/\s+/g, ' ').trim();
        if (!t || /^\]?$/.test(t) || /^YEAS/i.test(t)) continue;
        if (trouver(t, true)) { colonnes[longue].push(sansTitres(t)); continue; }
        const mots = t.split(' ');
        const coupes = [];
        for (let k = 1; k < mots.length; k++) {
          const g1 = mots.slice(0, k).join(' '), d1 = mots.slice(k).join(' ');
          if (trouver(g1, true) && trouver(d1, true)) coupes.push([g1, d1]);
        }
        if (!coupes.length) { propre = false; console.log(`    ligne de vote non comprise : « ${t} »`); continue; }
        colonnes.pour.push(sansTitres(coupes[0][0])); colonnes.contre.push(sansTitres(coupes[0][1]));
      }
      if (!propre || colonnes.pour.length !== fini.pour || colonnes.contre.length !== fini.contre) {
        console.log(`    vote écarté : ${colonnes.pour.length}/${colonnes.contre.length} noms lus, greffier ${fini.pour}/${fini.contre}`);
        continue;
      }
      ajouter(a.index, a.index + g, colonnes.pour, colonnes.contre);
    }
    votes.sort((x, y) => x.debut - y.debut);
  }
  for (const v of votes) delete v.debut;
  return { votes, annonces: (plat(brut).match(APPEL) || []).length };
}

// Les coquilles du Hansard, relevées une à une (21 déc. 2026) : même prénom, une seule personne
// possible à la Chambre, et le total du vote égale le décompte du greffier. Jamais de rapprochement
// approximatif automatique : un nom inconnu qui n'est pas ici fait écarter le vote.
const COQUILLES = {
  'twila gross': 'twila grosse',
  'danny macgillivary': 'danny macgillivray',
  'ryan robichaud': 'ryan robicheau',
  'tom taggar': 'tom taggart',
  'colton leblancohon': 'colton leblanc',
};

/** Le rattacheur : un nom du Hansard → une personne, exact d'abord, puis par nom de famille sans ambiguïté. */
function rattacheur(personnes) {
  const plier = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[-–—'’.]/g, ' ').replace(/\s+/g, ' ').trim();
  const parComplet = new Map();
  const parFamille = new Map();
  for (const p of personnes) {
    parComplet.set(plier(p.name), p);
    const fam = plier(String(p.officiel || '').split(',')[0]);
    if (!parFamille.has(fam)) parFamille.set(fam, []);
    parFamille.get(fam).push(p);
  }
  // exact : le nom complet seulement, sans repli sur le nom de famille (sert à couper une ligne).
  return (nom, exact = false) => {
    const lu = plier(sansTitres(nom));
    const n = COQUILLES[lu] ?? lu;
    if (parComplet.has(n)) return parComplet.get(n);
    if (exact) return null;
    const mots = n.split(' ');
    // « John A. MacDonald » → prénom + nom de famille, sans l'initiale.
    if (mots.length > 2) { const court = `${mots[0]} ${mots[mots.length - 1]}`; if (parComplet.has(court)) return parComplet.get(court); }
    for (let k = 1; k < mots.length; k++) {
      const liste = parFamille.get(mots.slice(k).join(' '));
      if (liste && liste.length === 1) return liste[0];
    }
    return null;
  };
}

/* ----------------------------------------------------------------------- main */

async function main() {
  const lus = JSON.parse(readFileSync('data/deputes.json', 'utf-8'));
  const personnes = [...(lus.deputes || []), ...(lus.anciens || [])];
  if (!personnes.length) throw new Error('data/deputes.json est vide — lance scrapers/deputes.js avant');
  if (personnes.some((p) => p.assnatId == null)) throw new Error('des député·e·s n’ont pas d’identifiant : relance scrapers/deputes.js');
  const trouver = rattacheur(personnes);
  const speaker = personnes.find((p) => p.role === 'speaker') ?? null;

  const { bills, legislature: leg, session: sesCourante } = JSON.parse(readFileSync('data/bills.json', 'utf-8'));
  const sessions = [...new Set(bills.map((b) => b.introSession))].sort();
  const billSession = (ses, num) => bills.find((b) => b.introSession === ses && Number(b.num) === Number(num)) || null;

  // Le cache garde les votes DÉJÀ LUS, pas le texte des séances. Une correction de la grammaire
  // fait tout relire : on l'estampille.
  const PARSEUR = 1;
  // Une amélioration de la grammaire ne relit que les séances qui ont un vote ou un appel nominal :
  // l'ancienne lecture reste en place si la source refuse la page.
  const LECTURE = 2;
  const cache = existsSync(CACHE_PATH) ? JSON.parse(readFileSync(CACHE_PATH, 'utf-8')) : {};
  if (cache.province !== 'NS' || cache.parseur !== PARSEUR || !cache.seances) {
    if (cache.seances) console.log('  la grammaire a changé : toutes les séances sont relues');
    cache.province = 'NS'; cache.parseur = PARSEUR; cache.seances = {}; cache.listes = {};
  }
  cache.listes ??= {};

  const liste = [];
  for (const ses of sessions) liste.push(...await seances(leg, ses, cache.listes));
  if (!liste.length) throw new Error(`aucune séance de Hansard pour la ${leg}e Assemblée générale`);

  const JOURS_REVISION = 70;
  const limite = new Date(Date.now() - JOURS_REVISION * 86400e3).toISOString().slice(0, 10);
  const max = Number((process.argv.find((a) => a.startsWith('--max=')) || '').split('=')[1]) || Infinity;
  const aLire = liste.filter((s) => !cache.seances[s.fichier] || cache.seances[s.fichier].illisible || s.date >= limite
    || ((cache.seances[s.fichier].annonces || cache.seances[s.fichier].votes.length) && cache.seances[s.fichier].lecture !== LECTURE)).slice(0, max);
  console.log(`${liste.length} séances de la ${leg}e Assemblée générale (${aLire.length} à lire, une toutes les dix secondes)`);

  const illisibles = [];
  for (const s of aLire) {
    let html;
    try { html = await lire(s.url); }
    catch (e) {
      console.error(`  ${s.fichier} ILLISIBLE : ${e.message.slice(0, 80)}`);
      illisibles.push(s.fichier);
      if (!cache.seances[s.fichier]) cache.seances[s.fichier] = { ...s, votes: [], annonces: 0, illisible: true };
      continue;
    }
    const v = lireVotes(html, trouver);
    cache.seances[s.fichier] = { ...s, votes: v.votes, annonces: v.annonces, illisible: false, lecture: LECTURE, luLe: new Date().toISOString() };
    if (v.annonces || v.votes.length) console.log(`  ${s.fichier}  ${v.votes.length} vote(s) lu(s) sur ${v.annonces} appel(s) nominal(aux)`);
    writeFileSync(CACHE_PATH, JSON.stringify(cache) + '\n');   // une coupure ne perd rien
  }
  writeFileSync(CACHE_PATH, JSON.stringify(cache) + '\n');

  const votes = [];
  const rejetes = [];
  const avertissements = [];
  const numParSession = {};
  for (const s of Object.values(cache.seances).sort((a, b) => a.date.localeCompare(b.date) || a.fichier.localeCompare(b.fichier))) {
    if (s.illisible) { rejetes.push(`${s.fichier} : séance jamais lue (la source a refusé ou échoué)`); continue; }
    for (const v of s.votes) {
      const raisons = [];
      const notes = [], notesEn = [];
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
      if (v.annonce && (v.pour.length !== v.annonce.pour || v.contre.length !== v.annonce.contre)) {
        // Publié quand même, avec le décompte du greffier : c'est lui qui fait foi. La carte le dit.
        notes.push(`Le Hansard nomme ${v.pour.length} pour et ${v.contre.length} contre, mais le greffier a compté ${v.annonce.pour} pour et ${v.annonce.contre} contre : un ou des noms manquent au compte rendu.`);
        notesEn.push(`The Hansard names ${v.pour.length} yeas and ${v.contre.length} nays, but the Clerk counted ${v.annonce.pour} yeas and ${v.annonce.contre} nays: one or more names are missing from the record.`);
        avertissements.push(`${s.fichier} : noms ${v.pour.length}/${v.contre.length}, greffier ${v.annonce.pour}/${v.annonce.contre} — publié avec le décompte du greffier`);
      }
      numParSession[s.session] = (numParSession[s.session] || 0) + 1;
      const numVote = numParSession[s.session];
      if (raisons.length) { rejetes.push(`${s.fichier} : ${raisons.join(' ; ')}`); continue; }

      const [stage, stageEn] = ETAPES[v.etape];
      // Le numéro vient du texte qui précède : un discours peut citer un projet d'une autre époque. Un
      // projet déposé APRÈS le vote ne peut pas en être l'objet, et une lecture datée d'un autre jour
      // non plus (26 février 2025 : « Bill No. 72 » cité, le nôtre a été déposé le 5 mars).
      const candidat = v.billNum ? billSession(s.session, v.billNum) : null;
      const jour = { deuxieme: candidat?.dates?.deuxieme, troisieme: candidat?.dates?.troisieme }[v.etape];
      const bill = candidat && candidat.presentedOn && candidat.presentedOn <= s.date
        && (!jour || jour === s.date || v.issue?.resultat === 'rejete') ? candidat : null;
      if (v.billNum && !bill) avertissements.push(`${s.fichier} : projet n° ${v.billNum} cité, mais ses dates ne collent pas au vote — vote publié sans projet`);
      const subject = bill ? `Projet de loi ${bill.num}, ${bill.title || bill.titleEn}` : null;
      const subjectEn = bill ? `Bill ${bill.num}, ${bill.titleEn}` : null;
      const totals = v.annonce ? { pour: v.annonce.pour, contre: v.annonce.contre, abstentions: null } : { pour: pour.length, contre: contre.length, abstentions: null };
      votes.push({
        legislature: leg,
        session: s.session,
        num: numVote,
        url: s.url + (v.ancre ? `#${v.ancre}` : ''),
        date: s.date,
        title: subject ? `${stage} – ${subject}` : stage,
        titleEn: subjectEn ? `${stageEn} – ${subjectEn}` : stageEn,
        stage,
        stageEn,
        subject,
        subjectEn,
        extrait: v.objet,
        billNum: bill ? bill.num : null,
        resultat: v.issue ? v.issue.resultat : (totals.pour > totals.contre ? 'adopte' : 'rejete'),
        totals,
        presidence: v.preside === 'chambre' && speaker ? speaker.assnatId : null,
        pour,
        contre,
        abstentions: [],
        ...(notes.length ? { avertissement: notes.join(' '), avertissementEn: notesEn.join(' ') } : {}),
      });
    }
  }

  for (const s of Object.values(cache.seances)) {
    if (s.illisible) continue;
    const ecart = (s.annonces ?? 0) - s.votes.length;
    if (ecart > 0) rejetes.push(`${s.fichier} : ${ecart} appel(s) nominal(aux) sans tableau de vote lisible`);
    if (ecart < 0) rejetes.push(`${s.fichier} : ${-ecart} tableau(x) de plus que les ${s.annonces} appel(s) — à vérifier au Hansard`);
  }

  writeFileSync(OUT_PATH, JSON.stringify({
    legislature: leg,
    source: `${HOTE}${LISTE(leg, sesCourante ?? Math.max(...sessions))}`,
    scrapedAt: new Date().toISOString(),
    note: "Votes nominatifs lus dans le Hansard de la House of Assembly de la Nouvelle-Écosse, séance par séance. La plupart des projets de loi y sont adoptés de vive voix : l’absence de vote nominatif ne veut pas dire l’absence de vote. Quand le Hansard nomme moins de personnes que le greffier n’en a comptées, les totaux sont ceux du greffier et la carte le dit.",
    seancesLues: Object.values(cache.seances).filter((s) => !s.illisible).length,
    seancesIllisibles: illisibles,
    votesNonPublies: rejetes,
    avertissements,
    count: votes.length,
    votes,
  }, null, 1) + '\n');

  console.log(`${votes.length} votes nominatifs écrits dans ${OUT_PATH} — ${votes.filter((v) => v.billNum).length} sur un projet de loi`);
  if (rejetes.length) { console.log(`  ⚠ ${rejetes.length} vote(s) ou séance(s) NON publié(s) :`); for (const r of rejetes) console.log(`    ${r}`); }
  if (avertissements.length) { console.log(`  ⚠ ${avertissements.length} avertissement(s) :`); for (const a of avertissements) console.log(`    ${a}`); }
}

// Essai sur une séance déjà téléchargée : node scrapers/votes.js --essai fichier.html
if (process.argv[2] === '--essai') {
  const d = JSON.parse(readFileSync('data/deputes.json', 'utf-8'));
  const lu = lireVotes(readFileSync(process.argv[3], 'utf-8'), rattacheur([...d.deputes, ...(d.anciens || [])]));
  console.log(`${lu.votes.length} vote(s) lu(s) sur ${lu.annonces} appel(s) nominal(aux)`);
  for (const v of lu.votes) {
    console.log(`\n--- étape : ${v.etape}  [${v.preside}]  bill : ${v.billNum ?? '—'}  ancre : ${v.ancre}`);
    console.log(`    objet : ${v.objet ?? '(aucun)'}`);
    console.log(`    pour   (${v.pour.length}) : ${v.pour.slice(0, 4).join(' | ')}…`);
    console.log(`    contre (${v.contre.length}) : ${v.contre.slice(0, 4).join(' | ')}…`);
    console.log(`    annonce : ${v.annonce ? `${v.annonce.pour}/${v.annonce.contre}` : '(aucune)'}   issue : ${v.issue ? `${v.issue.quoi} ${v.issue.resultat}` : '(aucune)'}`);
  }
} else {
  main().catch((err) => { console.error('Échec du scraper votes.js :', err.message); process.exitCode = 1; });
}
