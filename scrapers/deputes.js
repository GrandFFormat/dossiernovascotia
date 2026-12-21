// Les 40 député·e·s de la Chambre d'assemblée de Terre-Neuve-et-Labrador.
//
// Source : /js/members-index.js, le tableau que /Members/members.aspx affiche. La page elle-même
// arrive VIDE : son <table id="table"> est rempli par ce fichier. On lit le tableau JS SANS
// l'exécuter — une regex, jamais un eval : du code d'un site tiers ne tourne pas chez nous.
//
// Deux pièges de cette source, vérifiés le 16 déc. 2026 :
//   1. Les apostrophes sont échappées à la JavaScript : « O\'Driscoll », « L\'Anse aux Meadows ».
//      Sans les déséchapper, les noms en O' et les districts de la côte sont faux.
//   2. Les noms s'écrivent « Nom, Prénom ». La jonction passe par cleNom() : premier prénom +
//      dernier mot du nom, sans titres ni initiales.
//
// ⚠ Contrôle de l'étape 4 INCOMPLET : la Chambre ne publie nulle part sur son site le nombre de
// sièges. On compare donc le nombre de membres au nombre de districts DISTINCTS du même fichier,
// ce qui n'est pas une source indépendante. L'écart est écrit dans le fichier, pas caché.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { lire, texte, absolue, nomCourant, cleNom, PARTIS } from './nl-commun.js';

const SOURCE = '/js/members-index.js';
const SORTIE = 'data/deputes.json';
const CONTACTS = 'data/deputes-contacts.json';

/** Les apostrophes et antislashs que le fichier JS échappe. */
const desechapper = (s) => String(s ?? '').replace(/\\(['"\\])/g, '$1');

/** Le tableau `members` du fichier, lu à la regex. Jamais exécuté. */
function lireMembres(js) {
  const blocs = [...js.matchAll(
    /\{\s*name:\s*'((?:[^'\\]|\\.)*)',\s*district:\s*'((?:[^'\\]|\\.)*)',\s*party:\s*'((?:[^'\\]|\\.)*)',\s*phone:\s*'((?:[^'\\]|\\.)*)',\s*email:\s*'((?:[^'\\]|\\.)*)'\s*\}/g)];
  return blocs.map(([, nom, district, parti, tel, courriel]) => {
    const nomHtml = desechapper(nom);
    return {
      officiel: texte(nomHtml),
      fiche: absolue((nomHtml.match(/href="([^"]+)"/i) || [])[1] || null),
      district: desechapper(texte(district)),
      partiBrut: desechapper(texte(parti)),
      telephone: texte(desechapper(tel)) || null,
      courriel: texte(desechapper(courriel)) || null,   // casse gardée telle que la source l'écrit
    };
  });
}

/* LES IDENTIFIANTS STABLES (16 déc. 2026).
   /js/members-index.js ne donne AUCUN numéro de membre : la seule chose stable qu'il porte
   est l'adresse de la fiche (…/YourMember/BalsomRiley.aspx). Mais tout le site attend un
   NOMBRE : l'émetteur l'écrit sans guillemets, et api/_alertes-assemblee.js et
   api/_rss-abonnes.js font Number(x.assnatId) / Number.isFinite() — une chaîne y ferait
   taire silencieusement les alertes et le flux des abonné·e·s.
   On tient donc une table slug -> numéro, APPEND-ONLY : un slug vu une fois garde son
   numéro pour toujours, même si la personne quitte l'Assemblée. C'est ce qui permet au
   taux de présence par législature et aux fichiers nominatifs de rester rattachables.
   Ne JAMAIS réordonner ni renuméroter ce fichier : les données de votes y sont liées. */
const IDS_PATH = 'data/deputes-ids.json';

function attribuerIds(deputes) {
  const table = existsSync(IDS_PATH) ? JSON.parse(readFileSync(IDS_PATH, 'utf-8')) : {};
  let max = Math.max(0, ...Object.values(table).filter((n) => Number.isFinite(n)));
  let ajoutes = 0;
  for (const d of deputes) {
    const slug = String(d.fiche ?? '').split('/').pop().replace(/\.aspx$/i, '');
    if (!slug) throw new Error(`${d.officiel} : aucune fiche, impossible de lui donner un identifiant stable`);
    if (table[slug] == null) { table[slug] = ++max; ajoutes++; }
    d.assnatId = table[slug];
    d.slug = slug;
  }
  const ids = deputes.map((d) => d.assnatId);
  if (new Set(ids).size !== ids.length) throw new Error('deux député·e·s partagent un identifiant — la table est corrompue');
  writeFileSync(IDS_PATH, JSON.stringify(table, null, 1) + '\n');
  if (ajoutes) console.log(`  ${ajoutes} nouvel(s) identifiant(s) dans ${IDS_PATH} (total ${Object.keys(table).length})`);
  return deputes;
}

/* LA PRÉSIDENCE (16 déc. 2026).
   La présidence ne vote pas : elle préside. Sans ce rôle, son taux de présence tombe à 0 %
   alors qu'elle est en Chambre tous les jours — dq.js affiche « — » quand role vaut 'speaker'.
   On le lit sur /About/Speaker.aspx, la page ANGLAISE. ⚠ NE JAMAIS prendre la page française :
   le 16 déc. 2026 elle nommait encore Derek Bennett, élu en 2021, sous un pied de page « 2026 ».
   Règle : exactement un des noms de nos député·e·s doit apparaître sur la page. Zéro ou
   plusieurs, on n'écrit rien — mieux vaut un taux manquant qu'une présidence inventée. */
const PAGE_PRESIDENCE = '/About/Speaker.aspx';

async function marquerPresidence(deputes) {
  let page;
  try { page = texte(await lire(PAGE_PRESIDENCE)); }
  catch (e) { console.log(`  ⚠ présidence non lue (${e.message.slice(0, 60)}) : aucun rôle inscrit`); return; }
  const plat = page.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2018\u2019']/g, "'").replace(/\s+/g, ' ');
  const vus = deputes.filter((d) => plat.includes(
    d.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2018\u2019']/g, "'")
  ));
  if (vus.length !== 1) {
    console.log(`  ⚠ ${vus.length} nom(s) de député·e sur ${PAGE_PRESIDENCE} : aucun rôle inscrit`);
    return;
  }
  vus[0].role = 'speaker';
  console.log(`  présidence : ${vus[0].name} (lu sur ${PAGE_PRESIDENCE})`);
}

async function main() {
  const js = await lire(SOURCE);
  if (/Error Page/i.test(js) || !/var\s+members\s*=\s*\[/.test(js)) {
    throw new Error(`${SOURCE} : ce n'est pas le fichier des membres — la page a changé de forme`);
  }
  const bruts = lireMembres(js);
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
      ridingEn: m.district,          // T.-N.-L. ne publie pas de nom de district en français
      region: null,
      party: parti.code,
      partyFull: parti.fr,           // traduction non officielle
      partyFullEn: parti.en,
      fiche: m.fiche,
      ficheFr: m.fiche,
      photo: null,                   // la Chambre ne publie pas de photo réutilisable
      courriel: m.courriel,
      telephone: m.telephone,
      postes: [],                    // les postes viennent du cabinet, pas d'ici
    });
  }
  if (inconnus.size) {
    throw new Error(`parti inconnu dans members-index.js : ${[...inconnus].join(', ')} — ` +
      `ajoute-le à PARTIS dans nl-commun.js plutôt que d'étiqueter au hasard`);
  }

  // --- Les contrôles -------------------------------------------------------------------------
  const districts = new Set(deputes.map((d) => d.riding));
  const cles = deputes.map((d) => d.cle);
  const clesDoubles = [...new Set(cles.filter((c, i) => cles.indexOf(c) !== i))];
  const parParti = {};
  for (const d of deputes) parParti[d.party] = (parParti[d.party] || 0) + 1;

  const ancien = existsSync(SORTIE) ? JSON.parse(readFileSync(SORTIE, 'utf-8')) : null;
  if (ancien?.deputes?.length && deputes.length < ancien.deputes.length) {
    throw new Error(`${deputes.length} député·e·s lu·e·s contre ${ancien.deputes.length} hier — on n'écrase pas`);
  }

  if (!existsSync('data')) mkdirSync('data');
  attribuerIds(deputes);
  await marquerPresidence(deputes);
  writeFileSync(SORTIE, JSON.stringify({
    source: 'https://www.assembly.nl.ca' + SOURCE,
    sourceFr: null,
    scrapedAt: new Date().toISOString(),
    sieges: districts.size,
    siegesVerifie: false,
    avis: 'Nombre de sièges DÉRIVÉ du nombre de districts distincts de la même source : la Chambre ' +
      'd’assemblée ne publie pas de total sur son site. Ce n’est donc pas un contrôle indépendant. ' +
      'Les noms de parti en français sont des traductions non officielles.',
    count: deputes.length,
    parParti,
    deputes,
    anciens: [],
  }, null, 1) + '\n');

  // Les coordonnées, pour build-depute-emails-data.js. Même source : pas de seconde lecture.
  writeFileSync(CONTACTS, JSON.stringify({
    source: 'https://www.assembly.nl.ca' + SOURCE,
    scrapedAt: new Date().toISOString(),
    note: 'Courriel et téléphone officiels publiés par assembly.nl.ca, jamais de réseaux sociaux.',
    count: deputes.length,
    contacts: deputes.map((d) => ({ name: d.name, email: d.courriel, telephone: d.telephone, fiche: d.fiche })),
  }, null, 1) + '\n');

  console.log(`${deputes.length} député·e·s écrit·e·s dans ${SORTIE}`);
  console.log(`  ${Object.entries(parParti).map(([p, n]) => `${p} ${n}`).join(' · ')}`);
  console.log(`  districts distincts : ${districts.size}${districts.size === deputes.length ? '' : ' ⚠ ne correspond pas au nombre de membres'}`);
  console.log(`  clés de jonction uniques : ${clesDoubles.length ? `NON — ${clesDoubles.join(', ')} ⚠` : 'oui'}`);
  console.log(`  avec courriel : ${deputes.filter((d) => d.courriel).length} · avec téléphone : ${deputes.filter((d) => d.telephone).length} · avec fiche : ${deputes.filter((d) => d.fiche).length}`);
  console.log('  ⚠ sièges non vérifiés par une source indépendante (la Chambre n’en publie pas)');
}

main().catch((e) => { console.error('deputes.js :', e.message); process.exit(1); });
