// Les projets de loi de la Chambre d’assemblée de Terre-Neuve-et-Labrador.
//
// Source : le tableau « Progress of Bills » d'une session, à /HouseBusiness/Bills/ga{LEG}session{SES}/.
// La liste des sessions est LUE sur /HouseBusiness/Bills/ — jamais construite à partir d'un numéro.
//
// Trois pièges de cette source, vérifiés le 16 déc. 2026 :
//   1. Le tableau est mal formé : 45 balises </tr> pour 21 <tr>. On découpe donc sur </tr> et on
//      ne garde que les blocs de 9 cellules. Un parseur qui cherche <tr>...</tr> ne voit que 19
//      lignes sur 44.
//   2. Le lien du texte est RELATIF (« bill2601.htm ») et son nombre est l'ANNÉE suivie du numéro,
//      pas la session. On prend le href de la ligne, on ne le construit jamais.
//   3. Une cellule de date peut porter autre chose qu'une date (RSC, RRSC, RFOP, Adj., Dist.) ou
//      être vide. Elle vaut alors null, et le texte brut est gardé dans datesBrutes.
//
// Garde-fou : si les numéros ne vont pas de 1 à N sans trou, on n'écrit rien. Mieux vaut les
// données d'hier qu'un tableau amputé.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { lire, lirePage, texte, absolue, dateNL, apostropheFr } from './nl-commun.js';

const INDEX = '/HouseBusiness/Bills/';
const SORTIE = 'data/bills.json';

// Les colonnes du tableau, dans l'ordre, telles que l'Assemblée les titre.
const COLONNES = ['No.', 'Bill', 'First Reading', 'Second Reading', 'Committee*', 'Amendments', 'Third Reading', 'Royal Assent', 'Act'];
const ETAPES = [
  { col: 2, cle: 'premiere', step: 1 },
  { col: 3, cle: 'deuxieme', step: 2 },
  { col: 4, cle: 'comite', step: 3 },
  { col: 6, cle: 'troisieme', step: 5 },
  { col: 7, cle: 'sanction', step: 5 },
];

/** Les sessions publiées, lues sur la page d'index. La première est la plus récente. */
async function sessions() {
  const $ = await lirePage(INDEX);
  const vues = new Map();
  $('a[href]').each((i, e) => {
    const href = $(e).attr('href') || '';
    const m = href.match(/ga(\d+)session(\d+)\/?$/i);
    if (!m) return;
    const url = absolue(href, 'https://www.assembly.nl.ca/HouseBusiness/Bills');
    if (!vues.has(url)) {
      vues.set(url, { legislature: +m[1], session: +m[2], libelle: texte($(e).html()), url });
    }
  });
  const liste = [...vues.values()];
  if (!liste.length) throw new Error(`${INDEX} : aucune session trouvée — la page a changé de forme`);
  return liste;
}

/**
 * Le chapitre de la loi, colonne « Act », remis d'aplomb.
 *
 * Le greffe ecrit cette colonne a la main et elle arrive de trois facons : « c.D-24.1 » (la
 * bonne), « r-10.001 » (sans prefixe, en minuscules) et « c.17.2 » (la LETTRE MANQUE). Le
 * dernier cas est le piege : un chapitre annuel est un entier simple (c.1, c.18), alors un
 * numero a decimale sans lettre est forcement un chapitre alphanumerique ampute.
 *
 * La lettre se retrouve : c'est l'initiale du titre anglais de la loi. Verifie le 18 dec. 2026
 * sur les 7 chapitres alphanumeriques de la 51e ou la source donne la lettre, 7 fois juste. Les
 * 2 lettres ainsi deduites (C-17.2 pour Civil Forfeiture Act, C-14.01 pour Cities Act) sont
 * celles que le tableau officiel Progress of Bills porte par ailleurs.
 *
 * Rend { loi, loiBrut } : loiBrut n'est rempli que si la valeur a ete touchee, pour qu'on voie
 * toujours ce que la source disait vraiment.
 */
function chapitreDe(brut, titreEn) {
  const v = String(brut ?? '').trim();
  if (!v) return { loi: null, loiBrut: null };
  // Le « c » de chapitre ne se retire que s'il est suivi d'un point ou d'une espace, sinon
  // « C-17.2 » perdrait sa propre lettre, prise pour le prefixe.
  const corps = v.replace(/^c[.\s]\s*/i, '');
  let net = null;
  if (/^[A-Za-z]-[0-9.]+$/.test(corps)) {
    net = `c.${corps[0].toUpperCase()}${corps.slice(1)}`;      // casse seulement
  } else if (/^\d+$/.test(corps)) {
    net = `c.${corps}`;                                        // chapitre annuel, entier simple
  } else if (/^\d+\.\d+$/.test(corps)) {
    const nom = String(titreEn ?? '').trim();
    const lettre = nom[0];
    // Sans titre lisible, ou si la colonne donne une formule du genre « An Act To Amend... »,
    // on ne devine rien : mieux vaut aucun chapitre qu'un faux. La colonne « Bill » donne bien
    // le nom court aujourd'hui (« Cities Act »), mais le jour ou elle changerait de forme on
    // s'arrete plutot que d'inventer une lettre.
    if (!lettre || !/[A-Za-z]/.test(lettre) || /^an act\b/i.test(nom)) return { loi: null, loiBrut: v };
    net = `c.${lettre.toUpperCase()}-${corps}`;
  }
  if (!net) return { loi: null, loiBrut: v };                  // forme inconnue : on ne garde rien
  return { loi: net, loiBrut: net === v ? null : v };
}

/** Les cellules d'une ligne, en HTML, ou null si le bloc n'est pas une ligne de projet. */
function cellulesDe(bloc) {
  const cells = [...bloc.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => c[1]);
  if (cells.length !== COLONNES.length) return null;
  if (!/^\d+\.$/.test(texte(cells[0]))) return null;
  return cells;
}

function statutEtNote(dates, sessionCourante, libelle) {
  if (dates.sanction) {
    return ['sanctionne', `Sanctionné le ${dates.sanction}`, `Received Royal Assent on ${dates.sanction}`, false];
  }
  if (!sessionCourante) {
    const derniere = Object.values(dates).filter(Boolean).sort().pop() ?? null;
    return ['laisse_de_cote',
      `Mort au Feuilleton à la fin de la session (${libelle})${derniere ? `, dernière étape le ${derniere}` : ''}`,
      `Died on the Order Paper at the end of the session (${libelle})${derniere ? `, last stage on ${derniere}` : ''}`, true];
  }
  if (dates.troisieme) return ['encours', `Adopté en troisième lecture le ${dates.troisieme}, en attente de la sanction royale`, `Passed third reading on ${dates.troisieme}, awaiting Royal Assent`, true];
  if (dates.comite) return ['encours', `Étude en comité terminée le ${dates.comite}`, `Committee stage completed on ${dates.comite}`, true];
  if (dates.deuxieme) return ['encours', `Adopté en deuxième lecture le ${dates.deuxieme}`, `Passed second reading on ${dates.deuxieme}`, true];
  if (dates.premiere) return ['encours', `Déposé en première lecture le ${dates.premiere}`, `Introduced at first reading on ${dates.premiere}`, true];
  return ['encours', 'Inscrit au tableau de l’Assemblée, aucune étape datée', 'Listed by the House, no stage dated yet', false];
}

async function recolte(ses, sessionCourante) {
  const html = await lire(ses.url);
  const bills = [];
  for (const bloc of html.split(/<\/tr>/i)) {
    const cells = cellulesDe(bloc);
    if (!cells) continue;
    const num = +texte(cells[0]).replace('.', '');
    const titleEn = texte(cells[1]);
    const href = (cells[1].match(/href="([^"]+)"/i) || [])[1] || null;

    const dates = {};
    const datesBrutes = {};
    for (const { col, cle } of ETAPES) {
      const brut = texte(cells[col]);
      const d = dateNL(brut);
      if (d) dates[cle] = d;
      else if (brut) datesBrutes[cle] = brut;       // RSC, RRSC, Adj., Dist. — gardé tel quel
    }

    const amendeBrut = texte(cells[5]);
    const amende = /^yes\.?$/i.test(amendeBrut) ? true : /^no\.?$/i.test(amendeBrut) ? false : null;
    const [status, note, noteEn, statusDeduit] = statutEtNote(dates, sessionCourante, ses.libelle);
    const step = Math.max(0, ...ETAPES.filter((e) => dates[e.cle]).map((e) => e.step)) || null;
    const datees = Object.values(dates).filter(Boolean).sort();
    const titreFr = TITRES_FR?.titres?.[`${ses.legislature}-${ses.session}-${num}`] ?? null;

    bills.push({
      id: ses.legislature * 100000 + ses.session * 1000 + num,
      num,
      legislature: ses.legislature,
      introSession: ses.session,
      type: null,                 // gouvernement / député·e : seulement dans le texte, pas au tableau
      typeEn: null,
      title: titreFr,             // aucun titre français officiel à T.-N.-L. : traduction non officielle
      titleEn,
      titleFrOfficiel: false,
      titleFrTraduit: Boolean(titreFr),
      status,
      statusDeduit,               // vrai = déduit de la dernière étape datée, pas d'un libellé de la source
      step,
      note,
      noteEn,
      presentedOn: dates.premiere ?? null,
      lastActivity: datees[datees.length - 1] ?? null,
      dates,
      datesBrutes: Object.keys(datesBrutes).length ? datesBrutes : null,
      ...chapitreDe(texte(cells[8]), titleEn),
      amende,
      amendeBrut: amende === null && amendeBrut ? amendeBrut : null,
      projetArgent: null,
      url: href ? absolue(href, ses.url.replace(/\/$/, '')) : null,
      urlEn: href ? absolue(href, ses.url.replace(/\/$/, '')) : null,
      sansTexte: !href,           // le texte n'est pas publié : la page le dira, on n'invente rien
      sponsor: null,              // dans le texte du projet, pas au tableau
      texteHtmlFr: null,
      texteHtmlEn: null,
      ...resumeDe(ses.legislature, ses.session, num),
    });
  }
  return bills;
}

/* ─── Les résumés et les titres français ──────────────────────────────────
   Écrits à part par scrapers/nl-resumes.js, qui tourne APRÈS ce fichier : un résumé fabriqué
   aujourd'hui entre donc dans les fiches au passage suivant du robot. C'est le fonctionnement de
   DossierAlberta, d'où vient ce code. Ce pont manquait ici (18 déc. 2026) : nl-resumes.js écrivait
   dans data/resumes.json, personne ne le lisait. Les 44 fiches affichaient « No plain-language
   summary for this bill yet ». */
const lireJson = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf-8')) : null);
const TITRES_FR = lireJson('data/titres-fr.json');
const RESUMES = lireJson('data/resumes.json');

function resumeDe(leg, ses, num) {
  const vide = { summary: null, summaryEn: null };
  if (!RESUMES?.resumes) return vide;
  const entree = (langue) => RESUMES.resumes[`${leg}-${ses}-${num}-${langue}`] ?? null;
  const lire = (langue) => {
    const r = entree(langue);
    if (!r || r.sansContenu || !r.puces?.length) return null;
    const tronque = r.tronque ? [langue === 'en'
      ? '(Summary based on the start of the official text only: the bill is too long to be read in full.)'
      : '(Résumé tiré du début du texte officiel seulement : le projet est trop long pour être lu en entier.)'] : [];
    // Filet : l’apostrophe française, même si data/resumes.json venait d’un passage antérieur
    // du robot, écrit avant que scrapers/nl-resumes.js la normalise lui-même.
    const net = (p) => (langue === 'fr' ? apostropheFr(p) : p);
    return [...r.puces, ...tronque].map((p) => `- ${net(p)}`).join('\n');
  };
  const summary = lire('fr');
  const summaryEn = lire('en');
  if (!summary && !summaryEn) return vide;
  return {
    summary, summaryEn,
    summaryAiGenerated: true,
    summarySource: 'texte officiel publié par la Chambre d’assemblée (anglais) ; résumé français écrit depuis le texte anglais',
    summaryGeneratedAt: entree('en')?.faitLe ?? entree('fr')?.faitLe ?? null,
  };
}

/** Le contrôle de l'étape 4 : les numéros vont de 1 à N sans trou ni doublon. */
function controle(bills) {
  const nums = bills.map((b) => b.num).sort((a, b) => a - b);
  const ecarts = [];
  for (let i = 1; i <= (nums[nums.length - 1] ?? 0); i++) if (!nums.includes(i)) ecarts.push(i);
  const doubles = nums.filter((n, i) => nums.indexOf(n) !== i);
  return { total: bills.length, attendu: nums[nums.length - 1] ?? 0, ecarts, doubles };
}

async function main() {
  const toutes = process.argv.includes('--toutes');
  const liste = await sessions();
  const courante = liste[0];
  const aLire = toutes ? liste : [courante];
  console.log(`${liste.length} sessions publiées. On lit ${aLire.length} : ${aLire.map((s) => `ga${s.legislature}session${s.session}`).join(', ')}`);

  let bills = [];
  for (const ses of aLire) {
    const lot = await recolte(ses, ses.url === courante.url);
    const c = controle(lot);
    console.log(`  ga${ses.legislature}session${ses.session} (${ses.libelle}) : ${c.total} projets, dernier n° ${c.attendu}` +
      `${c.ecarts.length ? ` ⚠ numéros manquants : ${c.ecarts.join(', ')}` : ''}` +
      `${c.doubles.length ? ` ⚠ doublons : ${c.doubles.join(', ')}` : ''}`);
    if (c.ecarts.length || c.doubles.length) {
      throw new Error(`ga${ses.legislature}session${ses.session} : la numérotation a un trou — on n'écrit rien, les données d'hier restent`);
    }
    bills = bills.concat(lot);
  }

  if (!bills.length) throw new Error('aucun projet de loi lu — on n’écrit rien');
  const ancien = existsSync(SORTIE) ? JSON.parse(readFileSync(SORTIE, 'utf-8')) : null;
  if (ancien?.bills?.length && bills.length < ancien.bills.length && !toutes) {
    throw new Error(`${bills.length} projets lus contre ${ancien.bills.length} hier — on n'écrase pas, à vérifier à la main`);
  }

  const sansTexte = bills.filter((b) => b.sansTexte);
  if (!existsSync('data')) mkdirSync('data');
  writeFileSync(SORTIE, JSON.stringify({
    source: 'https://www.assembly.nl.ca' + INDEX,
    legislature: courante.legislature,
    session: courante.session,
    sessionLibelle: courante.libelle,
    scrapedAt: new Date().toISOString(),
    avis: 'Tableau « Progress of Bills » de la Chambre d’assemblée de T.-N.-L. Aucun titre français officiel : les titres français sont des traductions non officielles. L’état est déduit de la dernière étape datée quand statusDeduit vaut true.',
    count: bills.length,
    sansTexte: sansTexte.length,
    bills,
  }, null, 1) + '\n');

  console.log(`\n${bills.length} projets écrits dans ${SORTIE}`);
  console.log(`  sanctionnés : ${bills.filter((b) => b.status === 'sanctionne').length}` +
    ` · en cours : ${bills.filter((b) => b.status === 'encours').length}` +
    ` · laissés de côté : ${bills.filter((b) => b.status === 'laisse_de_cote').length}`);
  if (sansTexte.length) {
    console.log(`  ⚠ ${sansTexte.length} sans texte publié : ${sansTexte.map((b) => `n° ${b.num} (${b.titleEn})`).join(', ')}`);
  }
}

main().catch((e) => { console.error('bills.js :', e.message); process.exit(1); });
