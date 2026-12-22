// Les 56 député·e·s de la House of Assembly de la Nouvelle-Écosse, et le Conseil exécutif.
//
// Source : /members/profiles-table, le tableau officiel (nom avec lien vers le profil, parti,
// circonscription, crochet « Cabinet »), puis LE PROFIL de chaque personne, pour ce que le tableau
// n'a pas : le courriel et le téléphone du bureau de circonscription, la liste « Current cabinet
// responsibilities » (le cabinet, titres officiels, en anglais seulement). 56 profils à 10 s font
// un peu plus de 9 minutes par passage.
//
// Trois pièges de cette source, vérifiés le 21 déc. 2026 :
//   1. Les noms s'écrivent « Adams, Hon. Barbara » : le titre est AU MILIEU. nomCourant() le
//      retire ; la jonction passe par cleNom() et, pour les parrains, par le slug du profil.
//   2. Le profil d'un·e ministre donne deux adresses : le bureau de circonscription (« E-mail: … »
//      sous « Constituency office ») et l'adresse d'affaires du ministère. On garde la première.
//   3. Le profil de la présidence ne dit PAS qu'elle préside. On la lit sur /members/speaker, « The
//      current Speaker … is the Honourable X. ». La page tombe souvent en HTTP 500 : la dernière
//      lecture réussie reste en cache. Jamais lue : la présidence reste vide, jamais devinée.
//
// Le nombre de sièges est lu sur la page d'accueil française (« Représentation des partis (56
// sièges) »), une source distincte du tableau : c'est le contrôle de l'étape 4.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { lire, lirePage, texte, absolue, nomCourant, cleNom, PARTIS, HOTE } from './ns-commun.js';

const SOURCE = '/members/profiles-table';
const ACCUEIL_FR = '/fr';
const SORTIE = 'data/deputes.json';
const CONTACTS = 'data/deputes-contacts.json';
const MINISTRES = 'data/ministers.json';
const IDS_PATH = 'data/deputes-ids.json';
const PROFILS = 'data/deputes-profils.json';   // cache des profils : relus quand --profils, ou s'ils manquent

/** Les lignes du tableau officiel. */
function lireTableau($) {
  const entetes = $('table thead th').map((i, e) => texte($(e).html())).get();
  if (!/^Name/.test(entetes[0] || '') || entetes[1] !== 'Party' || !/^Electoral District/.test(entetes[2] || '')) {
    throw new Error(`${SOURCE} : colonnes inattendues (${entetes.join(' | ')}) — la page a changé de forme`);
  }
  const lignes = [];
  $('table tbody tr').each((i, tr) => {
    const td = $(tr).find('td');
    if (td.length < 3) return;
    const a = td.eq(0).find('a[href*="/members/profiles/"]').first();
    if (!a.length) return;
    lignes.push({
      officiel: texte(a.html()),
      fiche: absolue(a.attr('href')),
      slug: String(a.attr('href')).split('/').filter(Boolean).pop(),
      partiBrut: texte(td.eq(1).html()),
      district: texte(td.eq(2).html()),
      cabinet: /✓/.test(td.eq(3).text()),
    });
  });
  return lignes;
}

/** Ce qu'un profil ajoute : courriel, téléphone, responsabilités au cabinet, photo officielle. */
function lireProfil($) {
  const contact = $('.mla-current-profile-contact');
  const bloc = contact.find('h4').filter((i, h) => /Constituency office/i.test($(h).text())).first();
  // Les <p> qui suivent le titre « Constituency office », jusqu'au prochain <h4>.
  let courriel = null, telephone = null;
  let n = bloc[0]?.nextSibling;
  while (n) {
    if (n.type === 'tag' && n.name === 'h4') break;
    if (n.type === 'tag') {
      const $n = $(n);
      const m = $n.find('a[href^="mailto:"]').first();
      if (m.length && !courriel) courriel = texte(m.html());
      const t = $n.find('a[href^="tel:"]').first();
      if (t.length && !telephone) telephone = texte(t.html());
    }
    n = n.nextSibling;
  }
  const postes = $('.pane-cabinet .field-content').map((i, e) => texte($(e).html())).get().filter(Boolean);
  const photo = $('a[href*="/files/mlas/images/"]').first().attr('href') || null;
  const h1 = texte($('h1').first().html());
  return { courriel, telephone, postes, photo: photo ? absolue(photo) : null, h1 };
}

/** Le nombre de sièges, lu sur la page d'accueil française : « Représentation des partis (56 sièges) ». */
async function siegesOfficiels() {
  try {
    const t = texte(await lire(ACCUEIL_FR));
    const m = t.match(/Représentation des partis\s*\((\d+)\s*sièges\)/i);
    return m ? +m[1] : null;
  } catch (e) {
    console.log(`  ⚠ sièges non lus sur ${ACCUEIL_FR} (${e.message.slice(0, 70)})`);
    return null;
  }
}

/* LES IDENTIFIANTS STABLES : une table slug → numéro, APPEND-ONLY. Un slug vu une fois garde son
   numéro pour toujours. Ne JAMAIS réordonner ni renuméroter ce fichier : les votes y sont liés. */
function attribuerIds(deputes) {
  const table = existsSync(IDS_PATH) ? JSON.parse(readFileSync(IDS_PATH, 'utf-8')) : {};
  let max = Math.max(0, ...Object.values(table).filter((n) => Number.isFinite(n)));
  let ajoutes = 0;
  for (const d of deputes) {
    if (!d.slug) throw new Error(`${d.officiel} : aucun profil, impossible de lui donner un identifiant stable`);
    if (table[d.slug] == null) { table[d.slug] = ++max; ajoutes++; }
    d.assnatId = table[d.slug];
  }
  const ids = deputes.map((d) => d.assnatId);
  if (new Set(ids).size !== ids.length) throw new Error('deux député·e·s partagent un identifiant — la table est corrompue');
  writeFileSync(IDS_PATH, JSON.stringify(table, null, 1) + '\n');
  if (ajoutes) console.log(`  ${ajoutes} nouvel(s) identifiant(s) dans ${IDS_PATH} (total ${Object.keys(table).length})`);
}

async function main() {
  const relireProfils = process.argv.includes('--profils');
  const $ = await lirePage(SOURCE);
  const bruts = lireTableau($);
  if (!bruts.length) throw new Error(`${SOURCE} : aucun membre lu — la forme du tableau a changé`);

  const deputes = [];
  const inconnus = new Set();
  for (const m of bruts) {
    const parti = PARTIS[m.partiBrut];
    if (!parti) { inconnus.add(m.partiBrut); continue; }
    deputes.push({
      name: nomCourant(m.officiel),
      officiel: m.officiel,
      cle: cleNom(m.officiel),
      riding: m.district,
      ridingEn: m.district,          // la N.-É. ne publie pas de nom de circonscription en français
      region: null,
      party: parti.code,
      partyFull: parti.fr,           // traduction non officielle
      partyFullEn: parti.en,
      fiche: m.fiche,
      ficheFr: m.fiche,
      slug: m.slug,
      photo: null,                   // la photo officielle existe (photoOfficielle), sa licence n'est pas publiée : on lie, on ne copie pas
      photoOfficielle: null,
      courriel: null,
      telephone: null,
      cabinet: m.cabinet,
      postes: [],
    });
  }
  if (inconnus.size) {
    throw new Error(`parti inconnu dans le tableau : ${[...inconnus].join(', ')} — ajoute-le à PARTIS dans ns-commun.js plutôt que d'étiqueter au hasard`);
  }

  // --- Les profils ---------------------------------------------------------------------------
  const profils = existsSync(PROFILS) ? JSON.parse(readFileSync(PROFILS, 'utf-8')) : { profils: {} };
  let lus = 0, rates = [];
  for (const d of deputes) {
    const connu = profils.profils[d.slug];
    // Un profil est relu si on le demande, s'il manque, ou si le crochet « Cabinet » a changé :
    // c'est le signe d'un remaniement, et les responsabilités sont dans le profil.
    if (!relireProfils && connu && !connu.erreur && connu.cabinet === d.cabinet) continue;
    try {
      const p = lireProfil(await lirePage(d.fiche));
      profils.profils[d.slug] = { ...p, cabinet: d.cabinet, luLe: new Date().toISOString() };
      lus++;
    } catch (e) {
      rates.push(d.name);
      profils.profils[d.slug] = { ...(connu || {}), cabinet: d.cabinet, erreur: e.message.slice(0, 160) };
      console.log(`  ${d.name} : ${e.message.slice(0, 110)}`);
    }
    if ((lus + rates.length) % 10 === 0) writeFileSync(PROFILS, JSON.stringify(profils, null, 1) + '\n');
  }
  try {
    const m = texte(await lire('/members/speaker')).match(/current Speaker of the Nova Scotia House of Assembly is (?:the )?(?:Honourable |Hon\. )?([^.]{4,60})\./i);
    if (m) profils.presidence = { nom: m[1].trim(), luLe: new Date().toISOString() };
    else console.log('  ⚠ /members/speaker : phrase de la présidence introuvable, dernière lecture gardée');
  } catch (e) { console.log(`  présidence : ${e.message.slice(-20)}, dernière lecture gardée`); }
  profils.source = HOTE + SOURCE;
  profils.scrapedAt = new Date().toISOString();
  if (!existsSync('data')) mkdirSync('data');
  writeFileSync(PROFILS, JSON.stringify(profils, null, 1) + '\n');
  for (const d of deputes) {
    const p = profils.profils[d.slug] || {};
    d.courriel = p.courriel ?? null;
    d.telephone = p.telephone ?? null;
    d.postes = p.postes ?? [];
    d.photoOfficielle = p.photo ?? null;
    if (d.postes.some((x) => /^Speaker\b/i.test(x)) || (profils.presidence && cleNom(profils.presidence.nom) === d.cle)) d.role = 'speaker';
  }
  console.log(`  profils : ${lus} lus, ${deputes.length - lus - rates.length} repris du cache${rates.length ? `, ${rates.length} refusés : ${rates.join(', ')}` : ''}`);

  // --- Les contrôles -------------------------------------------------------------------------
  const sieges = await siegesOfficiels();
  const districts = new Set(deputes.map((d) => d.riding));
  const cles = deputes.map((d) => d.cle);
  const clesDoubles = [...new Set(cles.filter((c, i) => cles.indexOf(c) !== i))];
  const parParti = {};
  for (const d of deputes) parParti[d.party] = (parParti[d.party] || 0) + 1;

  const ancien = existsSync(SORTIE) ? JSON.parse(readFileSync(SORTIE, 'utf-8')) : null;
  if (ancien?.deputes?.length && deputes.length < ancien.deputes.length - 4) {
    throw new Error(`${deputes.length} député·e·s lu·e·s contre ${ancien.deputes.length} hier — on n'écrase pas`);
  }

  attribuerIds(deputes);
  writeFileSync(SORTIE, JSON.stringify({
    source: HOTE + SOURCE,
    sourceFr: HOTE + '/fr/members/profiles-table',
    scrapedAt: new Date().toISOString(),
    sieges: sieges ?? districts.size,
    siegesVerifie: sieges != null,
    avis: sieges != null
      ? `Nombre de sièges (${sieges}) lu sur la page d’accueil de nslegislature.ca/fr, une source distincte du tableau des membres. Les noms de parti en français sont des traductions non officielles.`
      : 'Nombre de sièges DÉRIVÉ du nombre de circonscriptions distinctes du tableau : la page d’accueil n’a pas pu être lue. Les noms de parti en français sont des traductions non officielles.',
    count: deputes.length,
    parParti,
    deputes,
    anciens: ancien?.anciens ?? [],
  }, null, 1) + '\n');

  writeFileSync(CONTACTS, JSON.stringify({
    source: HOTE + SOURCE,
    scrapedAt: new Date().toISOString(),
    note: 'Courriel et téléphone du bureau de circonscription, tels que publiés sur le profil officiel de nslegislature.ca. Jamais de réseaux sociaux.',
    count: deputes.length,
    contacts: deputes.map((d) => ({ name: d.name, email: d.courriel, telephone: d.telephone, fiche: d.fiche })),
  }, null, 1) + '\n');

  // --- Le Conseil exécutif : les responsabilités lues dans les profils ------------------------
  const ministers = deputes.filter((d) => d.postes.some((p) => /^(Premier|Minister|Attorney General|Deputy Premier|President of|Provincial Secretary)/i.test(p)))
    .map((d) => ({
      name: d.name,
      cle: d.cle,
      slug: d.slug,
      role: null,                              // aucun titre français officiel ; pas de traduction en passant
      roleEn: d.postes.join(' · '),
      rolesEn: d.postes,
      premier: d.postes.some((p) => /^Premier$/i.test(p)),
      party: d.party,
      riding: d.riding,
      courriel: d.courriel,
      fiche: d.fiche,
      photo: null,
    }));
  const ancienM = existsSync(MINISTRES) ? JSON.parse(readFileSync(MINISTRES, 'utf-8')) : null;
  if (ancienM?.ministers?.length && ministers.length < ancienM.ministers.length - 4) {
    throw new Error(`${ministers.length} ministres lu·e·s contre ${ancienM.ministers.length} hier — on n'écrase pas`);
  }
  const crochets = deputes.filter((d) => d.cabinet).length;
  writeFileSync(MINISTRES, JSON.stringify({
    source: HOTE + SOURCE,
    sourceFr: null,
    scrapedAt: new Date().toISOString(),
    avis: 'Conseil exécutif lu dans « Current cabinet responsibilities » du profil officiel de chaque député·e (nslegislature.ca). Les titres restent en anglais : la N.-É. n’en publie aucun en français sur ces pages.',
    count: ministers.length,
    crochetsCabinet: crochets,
    nonJoints: 0,
    ministers,
  }, null, 1) + '\n');

  console.log(`${deputes.length} député·e·s écrit·e·s dans ${SORTIE}`);
  console.log(`  ${Object.entries(parParti).map(([p, n]) => `${p} ${n}`).join(' · ')} · sièges officiels : ${sieges ?? '⚠ non lus'}${sieges != null && sieges !== deputes.length ? ` ⚠ ${deputes.length} membres pour ${sieges} sièges` : ''}`);
  console.log(`  circonscriptions distinctes : ${districts.size}${districts.size === deputes.length ? '' : ' ⚠ ne correspond pas au nombre de membres'}`);
  console.log(`  clés de jonction uniques : ${clesDoubles.length ? `NON — ${clesDoubles.join(', ')} ⚠` : 'oui'}`);
  console.log(`  avec courriel : ${deputes.filter((d) => d.courriel).length} · avec téléphone : ${deputes.filter((d) => d.telephone).length}`);
  console.log(`  présidence : ${deputes.find((d) => d.role === 'speaker')?.name ?? '⚠ non trouvée'}`);
  console.log(`  Conseil exécutif : ${ministers.length} (crochets « Cabinet » du tableau : ${crochets})${ministers.length !== crochets ? ' ⚠ écart' : ''} · premier ministre : ${ministers.find((m) => m.premier)?.name ?? '⚠ absent'}`);
}

main().catch((e) => { console.error('deputes.js :', e.message); process.exit(1); });
