// Les projets de loi de la House of Assembly de la Nouvelle-Écosse.
//
// Deux sources, les deux sur nslegislature.ca :
//   1. LA LISTE d'une session : /legislative-business/bills-statutes/bills/assembly-65-session-1.
//      Un tableau de 309 lignes (21 déc. 2026) : nom du projet (lien vers sa fiche), numéro (lien
//      vers le texte), code d'état (1, 2, PB, WH, 3, RA), dernière activité, parti. La session
//      courante est LUE dans le menu déroulant de la page /legislative-business/bills-statutes/bills,
//      jamais construite à partir d'un numéro.
//   2. LA FICHE de chaque projet : /…/assembly-65-session-1/bill-269. Elle donne ce que la liste n'a
//      pas : le titre long, le parrain (nom, lien vers son profil, titre le jour du dépôt), le type
//      (Government Bill, Private Member's Bill, Private and Local Bill), chaque étape datée avec
//      son lien Hansard, les mémoires du comité des projets de loi publics, les amendements du
//      comité plénier, l'entrée en vigueur et le chapitre.
//
// LE RYTHME. Le robots.txt impose 10 secondes par page : 309 fiches font 52 minutes. On ne relit
// donc une fiche que si sa ligne a changé dans la liste (code d'état ou dernière activité), ou si
// elle n'a jamais été lue. Les fiches vivent dans data/bills-fiches.json, un cache qui reste dans
// le dépôt : le robot du matin ne lit que ce qui a bougé.
//
// Trois pièges de cette source, vérifiés le 21 déc. 2026 :
//   1. Le nom est inversé à la façon d'une bibliothèque : « Public Safety, An Act Respecting ».
//      Le titre long de la fiche (« An Act Respecting Public Safety ») est la forme lisible.
//   2. « (amended) » en fin de nom veut dire amendé en comité ; un astérisque en fin de nom
//      renvoie à une note de la page. Ni l'un ni l'autre ne fait partie du titre.
//   3. Il existe un projet de loi n° 0 (le projet pro forma de l'ouverture de session). Les
//      numéros vont donc de 0 à N.
//
// Garde-fou : si les numéros ont un trou ou un doublon, on n'écrit rien. Mieux vaut les données
// d'hier qu'un tableau amputé.
//
// ⚠ NE JAMAIS LANCER CE FICHIER SEUL quand data/textes/ manque : passer par `npm run refresh`, qui
// enchaîne textes.js et les résumés dans le bon ordre.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { lire, lirePage, texte, absolue, dateNS, cleNom, sansTitres, apostropheFr, HOTE, LEGISLATURE } from './ns-commun.js';

const INDEX = '/legislative-business/bills-statutes/bills';
const SORTIE = 'data/bills.json';
const FICHES = 'data/bills-fiches.json';

// Les colonnes de la liste, dans l'ordre, telles que l'Assemblée les titre.
const COLONNES = ['Name of Bill', 'Bill No.', 'Status', 'Last Activity', 'Party'];
// Les codes d'état de la colonne « Status » et l'étape qu'ils veulent dire (légende de la page).
const CODES = { '1': 1, '2': 2, 'PB': 3, 'WH': 3, '3': 5, 'RA': 5 };

const TYPES = {
  'Government Bill':         { type: 'Public du gouvernement',  typeEn: 'Government Bill' },
  "Private Member's Bill":   { type: 'Public de député·e',      typeEn: "Private Member's Bill" },
  'Private and Local Bill':  { type: 'Privé et local',          typeEn: 'Private and Local Bill' },
};

/** La session courante, lue dans le menu déroulant de la page d'index : « 65-1 (2024 - 2026) ». */
async function sessionCourante() {
  const $ = await lirePage(INDEX);
  const options = $('select option').map((i, e) => ({ libelle: texte($(e).html()), valeur: $(e).attr('value'), choisie: $(e).attr('selected') != null })).get();
  const m = options.map((o) => ({ ...o, m: o.libelle.match(/^(\d+)-(\d+)\s*\(([^)]*)\)/) })).filter((o) => o.m);
  if (!m.length) throw new Error(`${INDEX} : aucune session dans le menu — la page a changé de forme`);
  const courante = m.find((o) => o.choisie) ?? m[0];
  const ses = { legislature: +courante.m[1], session: +courante.m[2], libelle: courante.m[3], sessionId: courante.valeur };
  ses.url = `${HOTE}/legislative-business/bills-statutes/bills/assembly-${ses.legislature}-session-${ses.session}`;
  if (ses.legislature !== LEGISLATURE) {
    console.log(`  ⚠ la session courante est la ${ses.legislature}e législature, LEGISLATURE vaut ${LEGISLATURE} dans ns-commun.js`);
  }
  return { ses, html: $.html() };
}

/** « Public Safety, An Act Respecting » → « An Act Respecting Public Safety ». */
function titreLisible(nom) {
  const net = nom.replace(/\s*\(amended\)\s*$/i, '').replace(/\*+\s*$/, '').trim();
  const m = net.match(/^(.+?),\s+(An Act[^,]*?)(?:\s+(The|A|An))?$/i);
  if (m) return `${m[2]}${m[3] ? ` ${m[3]}` : ''} ${m[1]}`.replace(/\s+/g, ' ').trim();
  return net;
}

/** Les lignes de la liste d'une session. */
function lignesDe($) {
  const lignes = [];
  const entetes = $('table thead th').map((i, e) => texte($(e).html())).get();
  if (!COLONNES.every((c, i) => (entetes[i] || '').startsWith(c))) {
    throw new Error(`la liste n'a plus les colonnes attendues : ${entetes.join(' | ')}`);
  }
  $('table tbody tr').each((i, tr) => {
    const td = $(tr).find('td');
    if (td.length !== COLONNES.length) return;
    // La cellule porte DEUX lignes : le nom (le lien), puis le type du projet (« Government Bill »).
    const nom = texte(td.eq(0).find('a[href]').first().html() ?? '');
    const typeListe = texte(td.eq(0).html()).slice(nom.length).trim() || null;
    if (typeListe && !TYPES[typeListe]) throw new Error(`type de projet inconnu dans la liste : « ${typeListe} » (n° ${texte(td.eq(1).html())})`);
    const fiche = td.eq(0).find('a[href]').attr('href') || null;
    const num = texte(td.eq(1).html());
    const urlTexte = td.eq(1).find('a[href]').attr('href') || null;
    if (!/^\d+$/.test(num) || !fiche) return;
    lignes.push({
      num: +num,
      nom,
      typeListe,
      amende: /\(amended\)\s*$/i.test(nom),
      fiche: absolue(fiche),
      urlTexte: urlTexte ? absolue(urlTexte) : null,
      code: texte(td.eq(2).html()),
      derniereActivite: dateNS(texte(td.eq(3).html())),
      derniereActiviteBrut: texte(td.eq(3).html()),
      parti: texte(td.eq(4).html()) || null,
    });
  });
  return lignes;
}

/** La fiche d'un projet : ce que la liste n'a pas. */
async function lireFiche(url) {
  const $ = await lirePage(url);
  const zone = $('.pane-ns-leg-bill-metadata');
  if (!zone.length) throw new Error(`${url} : pas de bloc de fiche — la page a changé de forme`);
  const h1 = texte(zone.find('h1').first().html());
  // Le titre long est le texte nu qui suit le h1, avant le paragraphe « Introduced by ».
  const titreLong = texte(zone.find('h1').first()[0].nextSibling?.nodeValue ?? '') || null;
  const intro = zone.find('p').filter((i, p) => /Introduced by/i.test($(p).text())).first();
  const parrainLien = intro.find('a[href*="/members/profiles/"]').first();
  const parrainTexte = texte(intro.html()).replace(/^Introduced by\s+/i, '');
  const parrainNom = parrainLien.length ? texte(parrainLien.html()) : null;
  const parrainTitre = parrainNom ? (parrainTexte.split(parrainNom)[1] || '').replace(/^\s*,\s*/, '').trim() || null : null;
  const meta = {};
  zone.find('table.views-table').first().find('thead th').each((i, th) => {
    meta[texte($(th).html())] = texte(zone.find('table.views-table').first().find('tbody td').eq(i).html());
  });
  const etapes = [];
  zone.find('table.bill-metadata-table tbody tr').each((i, tr) => {
    const td = $(tr).find('td');
    const etape = texte(td.eq(0).html()).replace(/^\s*-+\s*/, '');
    const cellule = td.eq(1);
    const liens = cellule.find('a[href]').map((j, a) => ({ texte: texte($(a).html()), href: absolue($(a).attr('href')) })).get();
    etapes.push({ etape, texte: texte(cellule.html()), date: dateNS(texte(cellule.html())), liens });
  });
  return { h1, titreLong, parrainNom, parrainSlug: parrainLien.attr('href')?.split('/').pop() ?? null, parrainTitre, meta, etapes };
}

const premiere = (etapes, nom) => etapes.find((e) => e.etape === nom) ?? null;
const dateDe = (etapes, nom) => premiere(etapes, nom)?.date ?? null;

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
  if (dates.comite) return ['encours', `Étude en comité le ${dates.comite}`, `Committee stage on ${dates.comite}`, true];
  if (dates.deuxieme) return ['encours', `Adopté en deuxième lecture le ${dates.deuxieme}`, `Passed second reading on ${dates.deuxieme}`, true];
  if (dates.premiere) return ['encours', `Déposé en première lecture le ${dates.premiere}`, `Introduced at first reading on ${dates.premiere}`, true];
  return ['encours', 'Inscrit à la liste de l’Assemblée, aucune étape datée', 'Listed by the House, no stage dated yet', false];
}

/** « 2026 Statutes, Chapter 15 (Bill No. 269) » → « SNS 2026, c. 15 ». */
function chapitreDe(etapes) {
  const e = premiere(etapes, 'Statute');
  if (!e) return { loi: null, loiBrut: null, loiUrl: null };
  const m = e.texte.match(/(\d{4}) Statutes, Chapter (\d+)/i);
  return { loi: m ? `SNS ${m[1]}, c. ${m[2]}` : null, loiBrut: m ? null : e.texte, loiUrl: e.liens[0]?.href ?? null };
}

async function main() {
  const { ses } = await sessionCourante();
  console.log(`Session courante : ${ses.legislature}-${ses.session} (${ses.libelle})`);
  const $ = await lirePage(ses.url);
  const lignes = lignesDe($);
  if (!lignes.length) throw new Error(`${ses.url} : aucune ligne lue — la forme du tableau a changé`);

  // --- Le contrôle de l'étape 4 : de 0 à N sans trou ni doublon ---------------------------------
  const nums = lignes.map((l) => l.num).sort((a, b) => a - b);
  const trous = []; for (let i = nums[0]; i <= nums[nums.length - 1]; i++) if (!nums.includes(i)) trous.push(i);
  const doubles = nums.filter((n, i) => nums.indexOf(n) !== i);
  console.log(`  ${lignes.length} projets, du n° ${nums[0]} au n° ${nums[nums.length - 1]}${trous.length ? ` ⚠ manquants : ${trous.join(', ')}` : ''}${doubles.length ? ` ⚠ doublons : ${doubles.join(', ')}` : ''}`);
  if (trous.length || doubles.length) throw new Error('la numérotation a un trou ou un doublon — on n’écrit rien, les données d’hier restent');

  // --- Les fiches : seulement celles qui ont bougé -----------------------------------------------
  const fiches = existsSync(FICHES) ? JSON.parse(readFileSync(FICHES, 'utf-8')) : { fiches: {} };
  const cle = (l) => `${ses.legislature}-${ses.session}-${l.num}`;
  const aLire = lignes.filter((l) => {
    const f = fiches.fiches[cle(l)];
    return !f || f.code !== l.code || f.derniereActivite !== l.derniereActivite || f.erreur;
  });
  const max = Number((process.argv.find((a) => a.startsWith('--max=')) || '').split('=')[1]) || Infinity;
  console.log(`  ${aLire.length} fiches à lire (${lignes.length - aLire.length} inchangées en cache)${aLire.length > max ? `, plafonné à ${max} ce passage` : ''}`);
  let lues = 0, ratees = [];
  for (const l of aLire.slice(0, max)) {
    try {
      const f = await lireFiche(l.fiche);
      fiches.fiches[cle(l)] = { code: l.code, derniereActivite: l.derniereActivite, luLe: new Date().toISOString(), ...f };
      lues++;
    } catch (e) {
      ratees.push(l.num);
      fiches.fiches[cle(l)] = { ...(fiches.fiches[cle(l)] || {}), code: l.code, derniereActivite: l.derniereActivite, erreur: e.message.slice(0, 160) };
      console.log(`  n° ${l.num} : ${e.message.slice(0, 120)}`);
    }
    if ((lues + ratees.length) % 20 === 0) writeFileSync(FICHES, JSON.stringify(fiches, null, 1) + '\n');   // une coupure ne perd rien
  }
  fiches.source = ses.url;
  fiches.scrapedAt = new Date().toISOString();
  if (!existsSync('data')) mkdirSync('data');
  writeFileSync(FICHES, JSON.stringify(fiches, null, 1) + '\n');
  console.log(`  ${lues} fiches lues${ratees.length ? `, ${ratees.length} refusées par la source : n° ${ratees.join(', n° ')}` : ''}`);

  // --- Les député·e·s, pour joindre le parrain par son profil ------------------------------------
  const deputes = existsSync('data/deputes.json') ? JSON.parse(readFileSync('data/deputes.json', 'utf-8')).deputes : [];
  const parSlug = new Map(deputes.map((d) => [d.slug, d]));
  const parCle = new Map(deputes.map((d) => [d.cle, d]));

  const bills = [];
  for (const l of lignes) {
    const f = fiches.fiches[cle(l)] || {};
    const etapes = f.etapes || [];
    const dates = {};
    const d1 = dateDe(etapes, 'First Reading'); if (d1) dates.premiere = d1;
    const d2 = dateDe(etapes, 'Second Reading Passed'); if (d2) dates.deuxieme = d2;
    const dc = dateDe(etapes, 'Committee of the Whole House') ?? dateDe(etapes, 'Reported to the House'); if (dc) dates.comite = dc;
    const d3 = dateDe(etapes, 'Third Reading Passed'); if (d3) dates.troisieme = d3;
    const ds = dateDe(etapes, 'Royal Assent'); if (ds) dates.sanction = ds;
    let [status, note, noteEn, statusDeduit] = statutEtNote(dates, true, ses.libelle);
    // La liste officielle dit « RA » (sanction royale), mais la fiche n'a pas encore pu être lue :
    // le projet est sanctionné, sa date de sanction reste inconnue et on ne la devine pas.
    if (l.code === 'RA' && !dates.sanction) {
      [status, note, noteEn, statusDeduit] = ['sanctionne', 'Sanctionné selon la liste de l’Assemblée', 'Royal Assent, according to the House’s list', false];
    }
    const stepListe = CODES[l.code] ?? null;
    const step = Math.max(stepListe ?? 0, dates.sanction || dates.troisieme ? 5 : dates.comite ? 3 : dates.deuxieme ? 2 : dates.premiere ? 1 : 0) || null;
    const datees = Object.values(dates).filter(Boolean).sort();
    const typeInfo = TYPES[f.meta?.['Bill Type'] ?? l.typeListe] ?? { type: null, typeEn: f.meta?.['Bill Type'] ?? null };
    const parrain = f.parrainSlug ? (parSlug.get(f.parrainSlug) ?? parCle.get(cleNom(f.parrainNom)) ?? null) : null;
    // L'astérisque final est un renvoi de la liste officielle, pas une partie du titre.
    const titleEn = (f.titreLong || titreLisible(l.nom)).replace(/\s*\*+\s*$/, '');
    const titreFr = TITRES_FR?.titres?.[cle(l)] ?? null;
    const memoires = etapes.find((e) => e.etape === 'Public Bills Committee')?.liens.find((x) => /Submission/i.test(x.texte))?.href ?? null;
    const amendements = etapes.find((e) => e.liens.some((x) => /Changes Recommended/i.test(x.texte)))?.liens.find((x) => /Changes Recommended/i.test(x.texte))?.href ?? null;
    const commencement = premiere(etapes, 'Commencement')?.texte ?? null;
    const hansard = etapes.flatMap((e) => e.liens.filter((x) => /hansard-debates/.test(x.href)).map((x) => ({ etape: e.etape, date: dateNS(x.texte), url: x.href })));

    bills.push({
      id: ses.legislature * 100000 + ses.session * 1000 + l.num,
      num: l.num,
      legislature: ses.legislature,
      introSession: ses.session,
      ...typeInfo,
      title: titreFr,             // aucun titre français officiel : traduction non officielle
      titleEn,
      titleCatalogue: l.nom.replace(/\s*\*+\s*$/, ''),      // la forme inversée de la liste, telle quelle
      titleFrOfficiel: false,
      titleFrTraduit: Boolean(titreFr),
      status,
      statusDeduit,
      step,
      codeEtat: l.code,           // le code de la liste officielle : 1, 2, PB, WH, 3, RA
      note,
      noteEn,
      presentedOn: dates.premiere ?? null,
      lastActivity: l.derniereActivite ?? datees[datees.length - 1] ?? null,
      dates,
      datesBrutes: null,
      ...chapitreDe(etapes),
      amende: l.amende || Boolean(amendements),
      amendeBrut: null,
      amendements,                // la page des amendements du comité plénier (parti, sort)
      memoires,                   // la page des mémoires reçus par le comité des projets de loi publics
      commencement,               // l'entrée en vigueur, mot pour mot
      hansard,                    // les séances où le projet a été débattu
      projetArgent: null,
      url: l.urlTexte,
      urlEn: l.urlTexte,
      urlFiche: l.fiche,
      sansTexte: !l.urlTexte,
      parti: l.parti,             // la colonne « Party » de la liste, telle quelle
      sponsor: parrain?.officiel ?? null,
      sponsorImprime: f.parrainNom ?? null,
      sponsorTitre: f.parrainTitre ?? null,
      sponsorSlug: f.parrainSlug ?? null,
      sponsorCle: f.parrainNom ? cleNom(f.parrainNom) : null,
      sponsorInitiales: null,
      titleLongEn: f.titreLong?.replace(/\s*\*+\s*$/, '') ?? null,
      ficheLueLe: f.luLe ?? null,
      ficheErreur: f.erreur ?? null,
      texteHtmlFr: null,
      texteHtmlEn: null,
      ...champsTexte(l.num),
      ...resumeDe(ses.legislature, ses.session, l.num),
    });
  }

  const ancien = existsSync(SORTIE) ? JSON.parse(readFileSync(SORTIE, 'utf-8')) : null;
  if (ancien?.bills?.length && bills.length < ancien.bills.length) {
    throw new Error(`${bills.length} projets lus contre ${ancien.bills.length} hier — on n'écrase pas, à vérifier à la main`);
  }
  const sansFiche = bills.filter((b) => !b.ficheLueLe);
  const sansParrain = bills.filter((b) => b.sponsorImprime && !b.sponsor);
  writeFileSync(SORTIE, JSON.stringify({
    source: ses.url,
    legislature: ses.legislature,
    session: ses.session,
    sessionLibelle: ses.libelle,
    scrapedAt: new Date().toISOString(),
    avis: 'Liste et fiches des projets de loi de la House of Assembly de la Nouvelle-Écosse (nslegislature.ca). Aucun titre français officiel : les titres français sont des traductions non officielles. L’état est déduit de la dernière étape datée quand statusDeduit vaut true.',
    count: bills.length,
    sansTexte: bills.filter((b) => b.sansTexte).length,
    sansFiche: sansFiche.length,
    textesLuLe: ancien?.textesLuLe ?? null,
    bills,
  }, null, 1) + '\n');

  console.log(`\n${bills.length} projets écrits dans ${SORTIE}`);
  console.log(`  sanctionnés : ${bills.filter((b) => b.status === 'sanctionne').length}` +
    ` · en cours : ${bills.filter((b) => b.status === 'encours').length}` +
    ` · gouvernement : ${bills.filter((b) => b.typeEn === 'Government Bill').length}` +
    ` · député·e·s : ${bills.filter((b) => b.typeEn === "Private Member's Bill").length}` +
    ` · privés et locaux : ${bills.filter((b) => b.typeEn === 'Private and Local Bill').length}`);
  console.log(`  parrain joint à un·e député·e : ${bills.filter((b) => b.sponsor).length}/${bills.filter((b) => b.sponsorImprime).length}` +
    `${sansParrain.length ? ` ⚠ sans jonction : ${[...new Set(sansParrain.map((b) => b.sponsorImprime))].join(', ')}` : ''}`);
  if (sansFiche.length) console.log(`  ⚠ ${sansFiche.length} fiches jamais lues : n° ${sansFiche.map((b) => b.num).join(', ')}`);
}

/* ─── Ce que textes.js a lu : gardé d'un passage à l'autre ─────────────────────────────────────
   textes.js écrit texteSignes, texteTropLong, texteErreur et noteExplicativeEn dans bills.json. Comme
   ce fichier réécrit bills.json en entier, il les REPREND de la version précédente : sans cela, un
   passage de bills.js seul effaçait dix champs sur tous les projets (le piège de Terre-Neuve). */
const lireJson = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf-8')) : null);
const ANCIEN = lireJson(SORTIE);
const ANCIENS_PAR_NUM = new Map((ANCIEN?.bills || []).map((b) => [b.num, b]));
function champsTexte(num) {
  const a = ANCIENS_PAR_NUM.get(num) || {};
  return {
    noteExplicativeEn: a.noteExplicativeEn ?? null,
    texteSignes: a.texteSignes ?? null,
    texteTropLong: a.texteTropLong ?? null,
    texteErreur: a.texteErreur ?? null,
    texteLuLe: a.texteLuLe ?? null,
  };
}

/* ─── Les résumés et les titres français ──────────────────────────────────
   Écrits à part par scrapers/ns-resumes.js, qui tourne APRÈS ce fichier : un résumé fabriqué
   aujourd'hui entre donc dans les fiches au passage suivant du robot. */
const TITRES_FR = lireJson('data/titres-fr.json');
const RESUMES = lireJson('data/resumes.json');

function resumeDe(leg, ses, num) {
  const vide = { summary: null, summaryEn: null };
  if (!RESUMES?.resumes) return vide;
  const entree = (langue) => RESUMES.resumes[`${leg}-${ses}-${num}-${langue}`] ?? null;
  const lireR = (langue) => {
    const r = entree(langue);
    if (!r || r.sansContenu || !r.puces?.length) return null;
    const tronque = r.tronque ? [langue === 'en'
      ? '(Summary based on the start of the official text only: the bill is too long to be read in full.)'
      : '(Résumé tiré du début du texte officiel seulement : le projet est trop long pour être lu en entier.)'] : [];
    const net = (p) => (langue === 'fr' ? apostropheFr(p) : p);
    return [...r.puces, ...tronque].map((p) => `- ${net(p)}`).join('\n');
  };
  const summary = lireR('fr');
  const summaryEn = lireR('en');
  if (!summary && !summaryEn) return vide;
  return {
    summary, summaryEn,
    summaryAiGenerated: true,
    summarySource: 'texte officiel publié par la House of Assembly (anglais) ; résumé français écrit depuis le texte anglais',
    summaryGeneratedAt: entree('en')?.faitLe ?? entree('fr')?.faitLe ?? null,
  };
}

main().catch((e) => { console.error('bills.js :', e.message); process.exit(1); });
