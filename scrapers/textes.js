// Le texte officiel de chaque projet de loi de la Nouvelle-Écosse : titre long, parrain tel
// qu'imprimé, note explicative, longueur.
//
// Source : la page du texte, dont l'adresse vient de data/bills.json (lue dans la colonne
// « Bill No. » de la liste officielle, jamais construite) :
// https://nslegislature.ca/legc/bills/65th_1st/1st_read/b269.htm. C'est du HTML propre (nœud
// .node-bill-text .field-name-body), pas un export Word.
//
// ⚠ Le texte des lois est le droit exclusif de la Province (conditions de nslegislature.ca).
// Le texte entier reste en cache local, dans data/textes/, qui est hors de git. Seuls le
// parrain, le titre long, la note explicative et la longueur entrent dans data/bills.json.
//
// Ce que la page donne (vérifié sur le projet 269, 21 déc. 2026) :
//   BILL NO. 269 (as introduced) 1st Session, 65th General Assembly Nova Scotia … Government Bill
//   An Act Respecting Public Safety
//   The Honourable Scott Armstrong          ← le parrain
//   Minister of Justice                     ← son titre LE JOUR DU DÉPÔT, gardé tel qu'imprimé
//   First Reading: September 19, 2026 (Explanatory Notes) …
//   Explanatory Notes  Clauses 1 and 2 amend …   ← la note explicative officielle
//
// Un 403 ou un 404 est une réponse : le projet est marqué sans texte et on continue. Un projet
// déjà en cache n'est pas relu : le texte « as introduced » ne change pas. Il n'y a pas de
// plafond de longueur : ns-resumes.js décide seul de ce qu'il envoie.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { load } from 'cheerio';
import { lire, texte, cleNom, sansTitres } from './ns-commun.js';

const BILLS = 'data/bills.json';
const CACHE = 'data/textes';

/** Le corps du texte, sans menus ni pied de page, et l'en-tête lu dans ses balises. */
function lirePage(html) {
  const $ = load(html);
  // Dans l'ordre : le corps du texte, le nœud, la page. (#main-content est un ancrage vide qui
  // précède tout : un sélecteur groupé le prenait en premier et ne lisait rien.)
  let zone = $('body');
  for (const sel of ['.node-bill-text .field-name-body', '.node-bill-text', 'main']) { const n = $(sel).first(); if (n.length && texte(n.html()).length > 200) { zone = n; break; } }
  // L'en-tête centré : <h2>titre long</h2> puis <p>Parrain<br>Titre</p>.
  const centre = zone.find('center').first();
  const h2 = centre.find('h2').filter((i, e) => !/as introduced|as passed|as amended/i.test($(e).text())).first();
  const titreLong = h2.length ? texte(h2.html()) : null;
  let parrain = null, titre = null;
  const p = h2.length ? h2.nextAll('p').filter((i, e) => texte($(e).html())).first() : null;
  if (p && p.length) {
    const lignes = String(p.html()).split(/<br\s*\/?>/i).map((x) => texte(x)).filter(Boolean);
    parrain = lignes[0] ? sansTitres(lignes[0]) : null;
    titre = lignes[1] ?? null;   // ministre : son titre ; député·e : sa circonscription
  }
  // La note explicative : ce qui suit <a name="notes"> jusqu'au texte de loi (<a name="text"> ou le h2 suivant).
  let note = null;
  const notes = zone.find('a[name="notes"]').first();
  if (notes.length) {
    const morceaux = [];
    let cur = notes.parent().is('center') ? notes.parent()[0].nextSibling : notes[0].nextSibling;
    while (cur) {
      if (cur.type === 'tag') {
        const $c = $(cur);
        if ($c.is('a[name="text"]') || $c.find('a[name="text"]').length || $c.is('h2') || /An Act\b/.test($c.find('h2').text())) break;
        if ($c.is('center') && /An Act\b/i.test($c.text())) break;
        const t = texte($c.html());
        if (t) morceaux.push(t);
      }
      cur = cur.nextSibling;
    }
    note = morceaux.join('\n').trim() || null;
    if (note && note.length < 20) note = null;
  }
  return { texte: texte(zone.html() || ''), titreLong, parrain, titre, note };
}

async function main() {
  if (!existsSync(BILLS)) throw new Error(`${BILLS} manquant — lance d'abord bills.js`);
  const data = JSON.parse(readFileSync(BILLS, 'utf-8'));
  if (!existsSync(CACHE)) mkdirSync(CACHE, { recursive: true });
  const max = Number((process.argv.find((a) => a.startsWith('--max=')) || '').split('=')[1]) || Infinity;

  let lus = 0, enCache = 0, refuses = 0, sansParrain = [];
  for (const b of data.bills) {
    if (!b.url) continue;
    const fichier = `${CACHE}/${b.id}.html`;
    let html;
    if (existsSync(fichier)) { html = readFileSync(fichier, 'utf-8'); enCache++; }
    else {
      if (lus + refuses >= max) continue;
      try { html = await lire(b.url); writeFileSync(fichier, html); lus++; }
      catch (e) {
        console.log(`  n° ${b.num} : ${e.message.slice(0, 90)}`);
        b.texteErreur = e.message.slice(0, 160); refuses++; continue;
      }
    }
    const p = lirePage(html);
    const t = p.texte;
    // Le parrain de la FICHE (bills.js) fait foi ; le texte ne sert qu'à défaut.
    b.sponsorImprime = b.sponsorImprime ?? p.parrain;
    b.sponsorTitre = b.sponsorTitre ?? p.titre;
    b.sponsorCle = b.sponsorCle ?? (p.parrain ? cleNom(p.parrain) : null);
    b.titleLongEn = b.titleLongEn ?? p.titreLong;
    b.noteExplicativeEn = p.note;
    b.texteSignes = t.length;
    b.texteTropLong = false;
    b.texteErreur = null;
    b.texteLuLe = new Date().toISOString().slice(0, 10);
    if (!b.sponsorImprime) sansParrain.push(b.num);
  }

  // Jonction des parrains aux député·e·s, pour ceux que bills.js n'a pas joints.
  const deputes = existsSync('data/deputes.json') ? JSON.parse(readFileSync('data/deputes.json', 'utf-8')).deputes : [];
  const parCle = new Map(deputes.map((d) => [d.cle, d]));
  const parSlug = new Map(deputes.map((d) => [d.slug, d]));
  for (const b of data.bills) {
    if (b.sponsor) continue;
    const d = (b.sponsorSlug && parSlug.get(b.sponsorSlug)) || (b.sponsorCle && parCle.get(b.sponsorCle)) || null;
    b.sponsor = d?.officiel ?? null;
  }
  const inconnus = [...new Set(data.bills.filter((b) => b.sponsorImprime && !b.sponsor).map((b) => b.sponsorImprime))];

  data.textesLuLe = new Date().toISOString();
  writeFileSync(BILLS, JSON.stringify(data, null, 1) + '\n');

  const avecTexte = data.bills.filter((b) => b.texteSignes);
  console.log(`\n${lus} textes lus, ${enCache} déjà en cache, ${refuses} refusés par la source`);
  console.log(`  note explicative : ${avecTexte.filter((b) => b.noteExplicativeEn).length}/${avecTexte.length}`);
  console.log(`  titre long : ${avecTexte.filter((b) => b.titleLongEn).length}/${avecTexte.length}`);
  console.log(`  parrain joint à un·e député·e : ${data.bills.filter((b) => b.sponsor).length}/${data.bills.filter((b) => b.sponsorImprime).length}` +
    `${sansParrain.length ? ` ⚠ sans parrain : n° ${sansParrain.join(', n° ')}` : ''}`);
  if (inconnus.length) console.log(`  ⚠ parrains sans jonction : ${inconnus.join(', ')}`);
  if (avecTexte.length) {
    const signes = avecTexte.reduce((n, b) => n + b.texteSignes, 0);
    console.log(`  ${signes.toLocaleString('fr-CA')} signes en tout, ${Math.round(signes / avecTexte.length).toLocaleString('fr-CA')} en moyenne`);
  }
}

main().catch((e) => { console.error('textes.js :', e.message); process.exit(1); });
