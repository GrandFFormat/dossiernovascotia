/**
 * LA VEILLE DES PROCLAMATIONS (19 déc. 2026)
 *
 * À Terre-Neuve-et-Labrador, une loi sanctionnée n'est pas une loi en vigueur. Onze des
 * trente-neuf lois de la session disent « on a day to be proclaimed » et attendent un décret
 * qui peut tomber n'importe quand, des mois ou des années plus tard. Rien ne nous prévient.
 * Sans cette veille, la page « Loi + » annonce « Date à venir » pour une loi appliquée depuis
 * des mois. C'est exactement ce qui est arrivé au projet de loi 20 : proclamé le 22 juillet
 * 2026, encore annoncé « à venir » chez nous le 18 décembre.
 *
 * CE QU'IL LIT
 * Le registre annuel des règlements de la Chambre d'assemblée, une page HTML sur l'hôte que le
 * robot lit déjà. Une proclamation de mise en vigueur y est un règlement numéroté, écrit :
 *
 *   35/26  An Act to Amend the Liquor Control Act
 *          Proclamation bringing the Act into Force (SNL2026 c18) [In force July 22/26]
 *
 * Pas de PDF, pas la Gazette. Le registre la suit de quelques jours (62 entrées nommées quand
 * la Gazette était rendue à 65, le 17 déc. 2026), donc une proclamation toute fraîche peut
 * manquer un passage ou deux. Elle ne se perd pas : le passage suivant la verra.
 *
 * CE QU'IL N'ÉCRIT PAS
 * Jamais data/nouvelles-lois.json. Les cartes sont écrites à la main, au futur. Plusieurs
 * lois peuvent aussi être proclamées PAR MORCEAUX (« a day or days to be proclaimed ») : une
 * détection ne dit pas que la carte doit passer au vert. Ce robot constate, un humain tranche.
 *
 * LE PIÈGE DU SITE
 * assembly.nl.ca sert ses pages d'erreur avec un HTTP 200. Une lecture cassée ressemble donc à
 * « rien de neuf ». D'où le canari : le registre 2026 DOIT toujours rendre la proclamation du
 * 22 juillet. S'il ne la rend pas, la lecture est déclarée aveugle et le fichier le dit, au
 * lieu de laisser croire que personne n'a été proclamé.
 */
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { lire, texte } from './nl-commun.js';

const SORTIE = 'data/veille-proclamations.json';
const CARTES = 'data/nouvelles-lois.json';
const registre = (an) => `https://www.assembly.nl.ca/legislation/sr/annualregs/${an}/regs_${an}.htm`;

/** Le canari : cette proclamation-là est publiée et ne bougera plus. */
const CANARI = { an: 2026, citation: 'SNL2026C18', date: '2026-07-22' };

const MOIS = ['january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december'];

/**
 * « SNL 2026, c. D-24.1 » (nos cartes) et « SNL2026 cD-24.1 » (le registre) doivent se
 * reconnaître : on serre tout, puis on retire LE point du « c. » de chapitre, celui qui suit
 * l'année. Les autres points restent, ils font partie du numéro (S-13.0003, R-10.001).
 */
const cle = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9.-]/g, '')
  .replace(/(\d)C\.(?=[0-9A-Z])/g, '$1C');

/** « July 22/26 » → « 2026-07-22 ». Rend null sur toute autre forme : on ne devine pas. */
function dateDe(brut) {
  const m = String(brut ?? '').trim()
    .match(/^([A-Za-z]+)\s+(\d{1,2})\s*[/,]\s*(\d{2}|\d{4})$/);
  if (!m) return null;
  const mois = MOIS.indexOf(m[1].toLowerCase());
  if (mois < 0) return null;
  const jour = +m[2];
  if (jour < 1 || jour > 31) return null;
  const an = m[3].length === 2 ? 2000 + +m[3] : +m[3];
  if (an < 2000 || an > 2100) return null;
  return `${an}-${String(mois + 1).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;
}

/**
 * Les proclamations de mise en vigueur d'une page de registre.
 *
 * On ne retient que « bringing the Act into Force », suivi d'une citation entre parenthèses :
 * le registre contient d'autres « Proclamation » qui n'ont rien à voir (« Fire Ban
 * Proclamation »). Le numéro NLR précède l'entrée dans le texte, d'où la lecture en arrière.
 */
function proclamationsDe(html) {
  const t = texte(html);
  const trouvees = [];
  const re = /bringing\s+the\s+act\s+into\s+force\s*\(([^)]+)\)\s*(?:\[\s*in\s+force\s*([^\]]+?)\s*\])?/gi;
  for (const m of t.matchAll(re)) {
    const avant = t.slice(Math.max(0, m.index - 220), m.index);
    const nlr = [...avant.matchAll(/(\d+\/\d{2})/g)].pop()?.[1] ?? null;
    trouvees.push({
      citation: m[1].trim(),
      cle: cle(m[1]),
      enVigueurLe: dateDe(m[2]),
      dateBrute: m[2]?.trim() ?? null,
      nlr,
      // Le nom de la loi, juste avant son numéro : utile quand la citation ne nous dit rien.
      intitule: avant.replace(/.*?\d+\/\d{2}\s*/s, '').trim().slice(0, 140) || null,
    });
  }
  return trouvees;
}

/** Les lois qu'on attend : celles dont AUCUNE étape n'a de date, plus le cas du n° 39. */
function aSurveiller() {
  const { lois } = JSON.parse(readFileSync(CARTES, 'utf-8'));
  return lois
    .filter((l) => l.etapes?.some((e) => !e.date))
    .map((l) => ({
      num: l.num,
      titre: l.fr?.titre ?? null,
      // Le n° 39 modifie une loi de 2007 jamais proclamée : c'est CELLE-LÀ qu'il faut guetter,
      // pas son propre chapitre. La carte le dit dans attendProclamationDe.
      citation: l.attendProclamationDe ?? l.chapitre ?? null,
      pourUneAutreLoi: Boolean(l.attendProclamationDe),
      partielle: l.etapes.some((e) => e.date),   // déjà en vigueur en partie
    }))
    .filter((l) => l.citation)
    .map((l) => ({ ...l, cle: cle(l.citation) }));
}

async function main() {
  const jour = new Date().toISOString().slice(0, 10);
  const ans = [...new Set([CANARI.an, new Date().getFullYear()])];

  const pages = [];
  for (const an of ans) {
    try {
      pages.push({ an, html: await lire(registre(an)), erreur: null });
    } catch (e) {
      // Le registre de l'année qui commence n'existe pas encore : ce n'est pas une panne.
      pages.push({ an, html: null, erreur: e.message });
    }
  }

  const toutes = pages.flatMap((p) => (p.html ? proclamationsDe(p.html).map((x) => ({ ...x, an: p.an })) : []));

  // LE CANARI. Sans lui, une page d'erreur servie en 200 se lirait « aucune proclamation ».
  const canari = toutes.find((p) => p.cle === CANARI.citation && p.enVigueurLe === CANARI.date);
  const aveugle = !canari;

  const guettees = aSurveiller();
  const vues = guettees.map((l) => {
    const p = toutes.find((x) => x.cle === l.cle);
    return p ? { ...l, proclamee: true, enVigueurLe: p.enVigueurLe, dateBrute: p.dateBrute, nlr: p.nlr, an: p.an } : { ...l, proclamee: false };
  });

  const trouvees = vues.filter((l) => l.proclamee);
  // Une proclamation qu'on n'attendait pas : vieille loi, ou citation écrite autrement. On la
  // montre au lieu de la jeter, parce qu'aucune citation alphanumérique de 2026 n'a encore été
  // imprimée ici et que sa forme reste à voir.
  const connues = new Set(guettees.map((l) => l.cle));
  const aRegarder = toutes.filter((p) => !connues.has(p.cle) && p.cle !== CANARI.citation);

  const sortie = {
    luLe: jour,
    derniereLectureSure: aveugle ? (existsSync(SORTIE) ? JSON.parse(readFileSync(SORTIE, 'utf-8')).derniereLectureSure ?? null : null) : jour,
    aveugle,
    registres: pages.map((p) => ({ an: p.an, url: registre(p.an), lu: Boolean(p.html), erreur: p.erreur })),
    guettees: vues.length,
    proclamees: trouvees,
    enAttente: vues.filter((l) => !l.proclamee).map(({ num, titre, citation, pourUneAutreLoi, partielle }) => ({ num, titre, citation, pourUneAutreLoi, partielle })),
    aRegarder,
  };

  mkdirSync('data', { recursive: true });
  writeFileSync(SORTIE, `${JSON.stringify(sortie, null, 1)}\n`);

  if (aveugle) {
    console.log('⚠ LECTURE AVEUGLE : le canari du registre 2026 est introuvable.');
    console.log('  La page a changé de forme, ou le site a servi une erreur en HTTP 200.');
    console.log('  Aucune conclusion tirée : « aucune proclamation » ne veut rien dire aujourd’hui.');
    pages.filter((p) => p.erreur).forEach((p) => console.log(`  ${p.an} : ${p.erreur}`));
    return;
  }

  console.log(`${vues.length} lois guettées · ${trouvees.length} proclamées · ${vues.length - trouvees.length} en attente`);
  for (const t of trouvees) {
    console.log(`  ★ n° ${t.num} PROCLAMÉE le ${t.enVigueurLe ?? t.dateBrute ?? '?'} (NLR ${t.nlr ?? '?'})${t.pourUneAutreLoi ? ' — par la loi qu’elle modifie' : ''}`);
    console.log(`     ${t.titre ?? ''}`);
  }
  if (trouvees.length) {
    console.log('  → data/nouvelles-lois.json est écrit à la main : à reprendre à la main.');
    console.log('     Une loi peut être proclamée PAR MORCEAUX : lire le décret avant de dire « en vigueur ».');
  }
  if (aRegarder.length) {
    console.log(`  ${aRegarder.length} proclamation(s) hors de la liste guettée :`);
    aRegarder.slice(0, 5).forEach((p) => console.log(`     ${p.citation} — ${p.intitule ?? ''} (NLR ${p.nlr ?? '?'})`));
  }
}

await main();
