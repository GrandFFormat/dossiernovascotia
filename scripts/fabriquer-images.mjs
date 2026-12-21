// Fabrique l'icône et l'image de partage de DossierNewfoundland, avec Chromium (Playwright).
//
//   commun/nl.svg                     l'icône vectorielle (onglet du navigateur)
//   commun/nl-48.png, nl-512.png      les deux tailles que gabarit.html appelle
//   commun/nl-180.png                 plus appelé par aucune page ; refait pour qu'il ne reste
//                                     pas albertain sur le disque
//   favicon.ico                       un .ico qui contient le PNG de 48 px
//   dossiernewfoundland-partage.png   l'image de partage, 1200 × 630 (format exact de Facebook,
//                                     LinkedIn, Reddit, X)
//
// 17 déc. 2026 — ce fichier était encore la copie de l'Alberta : il écrivait « DOSSIERALBERTA »,
// lisait commun/lys-franco-albertain.png (absent d'ici) et plantait. Les icônes en ligne étaient
// bit pour bit celles de DossierAlberta.
//
// L'ICÔNE EST LE MONOGRAMME « NL », PAS UN EMBLÈME. Les deux candidats du dépôt ont été essayés
// à 16 px, la taille réelle d'un onglet. Le trident s'efface : ses tracés sont longs et fins, et
// réduits ils ne donnent plus que trois rayures horizontales. La voile, elle, tient à 16 px,
// mais c'est l'emblème franco-terreneuvien, donc celui d'une seule des deux communautés que le
// site sert. Le monogramme se lit dès 16 px, il se lit dans les deux langues, et le cramoisi
// avec l'or dit la province entière. C'est aussi le choix de DossierQuébec (commun/dq.svg,
// monogramme « DQ ») et la tuile reprend le bandeau de couleur en pied du Nouveau-Brunswick.
// Les deux emblèmes, eux, vivent côte à côte dans l'image de partage ci-dessous.
// Si on veut malgré tout un emblème, le repli est la voile sur le bleu franco : c'est la seule
// des deux formes qui survit à la réduction.
//
// Les lettres sont DESSINÉES, pas composées : un favicon ne peut pas dépendre d'une police
// chargée. Hauteur de capitale 34, largeur totale 48, posées à 8,9 dans les 52 unités que le
// bandeau laisse libres. Le bandeau commence à 52 sur 64, soit 13/16 : la frontière tombe pile
// sur un pixel à 16, 32 et 64 px, sans liseré gris d'anticrénelage.
//
// Usage : node scripts/fabriquer-images.mjs   (depuis la racine du dépôt)

import { writeFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

// La charte, telle qu'elle est écrite dans commun/nl.css.
const CRAMOISI = '#ba0c2f';      // Terre-Neuve-et-Labrador : le champ de l'affiche anglaise
const OR = '#ffa400';            // Terre-Neuve-et-Labrador : le trident
const BLEU_FRANCO = '#001689';   // franco-terreneuvien : le champ de l'affiche française
const ENCRE = '#131313', PAPIER = '#f2f0ea';

// Les deux emblèmes officiels, déjà dans le dépôt (Wikimedia Commons, crédités au lexique).
const svg = (f) => `data:image/svg+xml;base64,${readFileSync(f).toString('base64')}`;
const VOILE = svg('commun/voile-franco.svg');
const TRIDENT = svg('commun/trident-nl.svg');

// Aucun double trait d'union dans le commentaire XML ci-dessous : il casserait le parseur, et un
// SVG qui ne se parse pas ne s'affiche pas du tout.
const ICONE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="DossierNewfoundland">
  <!--
    Monogramme NL, la marque de DossierNewfoundland (17 décembre 2026).
      tuile   ${CRAMOISI}  le cramoisi terreneuvien : tient sur barre d'onglets claire ET sombre
      lettres ${PAPIER}  le crème du papier : 5,8:1 sur le cramoisi
      bandeau ${OR}  l'or du trident : 3,3:1 sur le cramoisi
    Refait par scripts/fabriquer-images.mjs, pas à la main.
  -->
  <rect width="64" height="64" fill="${CRAMOISI}"/>
  <g fill="${PAPIER}" transform="translate(8,9)">
    <!-- N : hampe gauche, diagonale, hampe droite. -->
    <path d="M0,0 H8 L19,20 V0 H26 V34 H18 L7,14 V34 H0 Z"/>
    <!-- L : hampe et pied. -->
    <path d="M31,0 H38 V27 H48 V34 H31 Z"/>
  </g>
  <rect y="52" width="64" height="12" fill="${OR}"/>
</svg>
`;

const police = (f) => pathToFileURL(`commun/polices/${f}`).href;
const COUVERTURE = `<!doctype html><html><head><meta charset="utf-8"><style>
  @font-face{font-family:'Barlow';font-weight:600;src:url(${police('barlow-600.woff2')})}
  @font-face{font-family:'Barlow';font-weight:700;src:url(${police('barlow-700.woff2')})}
  @font-face{font-family:'Barlow Condensed';font-weight:700;src:url(${police('barlow-condensed-700.woff2')})}
  *{box-sizing:border-box;margin:0}
  body{width:1200px;height:630px;background:${ENCRE};padding:16px;font-family:Barlow,sans-serif}
  .carte{position:relative;width:100%;height:100%;background:${PAPIER};padding:54px 60px;overflow:hidden}
  .drapeau{position:absolute;left:0;right:0;top:0;height:10px;
    background:linear-gradient(90deg,${BLEU_FRANCO} 0 46%,${OR} 46% 54%,${CRAMOISI} 54%)}
  h1{font-family:'Barlow Condensed',sans-serif;font-weight:700;font-size:106px;line-height:.9;
     letter-spacing:-.012em;color:${ENCRE};white-space:nowrap}
  h1 b{color:${CRAMOISI};font-weight:700}
  .filet{width:360px;height:7px;background:${ENCRE};margin:30px 0 0}
  /* LE DIPTYQUE REMPLACE LA DEVISE DE LA FAMILLE. Une seule image sert les deux langues : une
     phrase française pleine largeur tombait mal sur un lectorat surtout anglophone, et
     « DOSSIERNEWFOUNDLAND » est deux lettres plus long que « DOSSIERNBRUNSWICK », qui remplissait
     déjà la ligne. Les deux affiches d'accueil du site prennent la place. */
  .diptyque{display:flex;margin:26px 0 0;border:5px solid ${ENCRE};height:214px}
  .champ{position:relative;flex:1;background-repeat:no-repeat}
  .champ.fr{background-color:${BLEU_FRANCO};background-image:url('${VOILE}');
            background-size:auto 122%;background-position:42% 46%}
  .champ.en{background-color:${CRAMOISI};background-image:url('${TRIDENT}');
            background-size:auto 86%;background-position:50% 50%;border-left:5px solid ${ENCRE}}
  .mention{position:absolute;left:60px;bottom:54px;font-weight:700;font-size:30px;line-height:1.38;
           letter-spacing:.055em;color:#55565a;text-transform:uppercase}
  .adresse{position:absolute;right:60px;bottom:50px;background:${OR};border:5px solid ${ENCRE};
           box-shadow:11px 11px 0 ${ENCRE};padding:13px 24px;font-weight:700;font-size:31px;
           letter-spacing:.045em;color:${ENCRE}}
</style></head><body><div class="carte">
  <div class="drapeau"></div>
  <h1>DOSSIER<b>NEWFOUNDLAND</b></h1>
  <div class="filet"></div>
  <div class="diptyque">
    <div class="champ fr"></div>
    <div class="champ en"></div>
  </div>
  <p class="mention">Site citoyen indépendant<br>Independent citizen site</p>
  <p class="adresse">DOSSIERNEWFOUNDLAND.CA</p>
</div></body></html>`;

// Un .ico n'est qu'un petit en-tête devant une image PNG.
function ico(png, taille) {
  const tete = Buffer.alloc(22);
  tete.writeUInt16LE(0, 0); tete.writeUInt16LE(1, 2); tete.writeUInt16LE(1, 4);
  tete.writeUInt8(taille, 6); tete.writeUInt8(taille, 7); tete.writeUInt8(0, 8); tete.writeUInt8(0, 9);
  tete.writeUInt16LE(1, 10); tete.writeUInt16LE(32, 12);
  tete.writeUInt32LE(png.length, 14); tete.writeUInt32LE(22, 18);
  return Buffer.concat([tete, png]);
}

const navigateur = await chromium.launch();
try {
  writeFileSync('commun/nl.svg', ICONE);
  const page = await navigateur.newPage();
  for (const taille of [48, 180, 512]) {
    await page.setViewportSize({ width: taille, height: taille });
    await page.setContent(`<html><body style="margin:0">${ICONE.replace('<svg ', `<svg width="${taille}" height="${taille}" `)}</body></html>`);
    await page.screenshot({ path: `commun/nl-${taille}.png` });
  }
  writeFileSync('favicon.ico', ico(readFileSync('commun/nl-48.png'), 48));

  await page.setViewportSize({ width: 1200, height: 630 });
  await page.goto(pathToFileURL('scripts/').href);   // les polices locales se chargent depuis file://
  await page.setContent(COUVERTURE, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);

  // Une police absente se remplace en silence par de l'Arial : la capture serait fausse.
  const polices = await page.evaluate(() => ({
    condensed: document.fonts.check('700 100px "Barlow Condensed"'),
    barlow: document.fonts.check('700 30px "Barlow"'),
    titre: Math.round(document.querySelector('h1 b').getBoundingClientRect().right),
  }));
  if (!polices.condensed || !polices.barlow) throw new Error('polices absentes : capture annulée');
  if (polices.titre > 1124) throw new Error(`le titre déborde (${polices.titre} > 1124)`);

  await page.screenshot({ path: 'dossiernewfoundland-partage.png' });
  console.log('images faites : commun/nl.svg, nl-48/180/512.png, favicon.ico, dossiernewfoundland-partage.png');
  console.log(`titre : le mot se termine à ${polices.titre} px sur 1124 de bord utile`);
} finally {
  await navigateur.close();
}
