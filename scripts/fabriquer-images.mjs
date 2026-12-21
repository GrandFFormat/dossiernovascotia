// Fabrique l'icône et l'image de partage de DossierNovaScotia, avec Chromium (Playwright).
//
//   commun/ns.svg                     l'icône vectorielle (onglet du navigateur)
//   commun/ns-48.png, ns-512.png      les deux tailles que gabarit.html appelle
//   commun/ns-180.png                 plus appelé par aucune page ; refait pour qu'il ne reste
//                                     pas albertain sur le disque
//   favicon.ico                       un .ico qui contient le PNG de 48 px
//   dossiernovascotia-partage.png   l'image de partage, 1200 × 630 (format exact de Facebook,
//                                     LinkedIn, Reddit, X)
//
// L'ICÔNE EST LE MONOGRAMME « NS », PAS UN EMBLÈME (21 déc. 2026). Aucun design n'a été livré pour
// la Nouvelle-Écosse : la tuile prend le bleu du sautoir (#1B449C), le bandeau le bleu pâle de la
// charte (#d8e4f9). C'est le choix de DossierQuébec (monogramme « DQ ») et de Terre-Neuve (« NL »).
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

// La charte, telle qu'elle est écrite dans commun/ns.css.

// Aucun double trait d'union dans le commentaire XML ci-dessous : il casserait le parseur, et un
// SVG qui ne se parse pas ne s'affiche pas du tout.
const ICONE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="DossierNovaScotia">
  <!--
    Monogramme NS, la marque de DossierNovaScotia (21 décembre 2026).
      tuile   ${BLEU}  le bleu du sautoir du drapeau de la Nouvelle-Écosse
      lettres ${PAPIER}  le crème du papier : 7,2:1 sur le bleu
      bandeau ${PALE}  le bleu pâle de la charte
    Refait par scripts/fabriquer-images.mjs, pas à la main.
  -->
  <rect width="64" height="64" fill="${BLEU}"/>
  <g fill="${PAPIER}" transform="translate(7,9)">
    <!-- N : hampe gauche, diagonale, hampe droite. -->
    <path d="M0,0 H8 L19,20 V0 H26 V34 H18 L7,14 V34 H0 Z"/>
    <!-- S : deux arcs, tracé en polygone pour tenir à 16 px. -->
    <path d="M50,9 Q50,0 40,0 Q31,0 31,9 Q31,15 39,18 L43,19.5 Q44,20 44,22 Q44,27 40,27 Q36,27 36,24 H30 Q30,34 40,34 Q50,34 50,24 Q50,17 42,14 L38,12.5 Q37,12 37,10 Q37,7 40,7 Q43,7 44,9 Z"/>
  </g>
  <rect y="52" width="64" height="12" fill="${PALE}"/>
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
    background:${BLEU}}
  h1{font-family:'Barlow Condensed',sans-serif;font-weight:700;font-size:106px;line-height:.9;
     letter-spacing:-.012em;color:${ENCRE};white-space:nowrap}
  h1 b{color:${BLEU};font-weight:700}
  .filet{width:360px;height:7px;background:${ENCRE};margin:30px 0 0}
  /* Une seule bande d'accent, sans emblème : aucun design livré pour la Nouvelle-Écosse. */
  .bande{margin:26px 0 0;border:5px solid ${ENCRE};height:214px;background:${BLEU};
         display:flex;align-items:center;justify-content:center;color:${PAPIER};
         font-family:'Barlow Condensed',sans-serif;font-weight:700;font-size:64px;letter-spacing:.02em}
  .mention{position:absolute;left:60px;bottom:54px;font-weight:700;font-size:30px;line-height:1.38;
           letter-spacing:.055em;color:#55565a;text-transform:uppercase}
  .adresse{position:absolute;right:60px;bottom:50px;background:${PALE};border:5px solid ${ENCRE};
           box-shadow:11px 11px 0 ${ENCRE};padding:13px 24px;font-weight:700;font-size:31px;
           letter-spacing:.045em;color:${ENCRE}}
</style></head><body><div class="carte">
  <div class="drapeau"></div>
  <h1>DOSSIER<b>NOVASCOTIA</b></h1>
  <div class="filet"></div>
  <div class="bande">NOVA SCOTIA · NOUVELLE-ÉCOSSE</div>
  <p class="mention">Site citoyen indépendant<br>Independent citizen site</p>
  <p class="adresse">DOSSIERNOVASCOTIA.CA</p>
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
  writeFileSync('commun/ns.svg', ICONE);
  const page = await navigateur.newPage();
  for (const taille of [48, 180, 512]) {
    await page.setViewportSize({ width: taille, height: taille });
    await page.setContent(`<html><body style="margin:0">${ICONE.replace('<svg ', `<svg width="${taille}" height="${taille}" `)}</body></html>`);
    await page.screenshot({ path: `commun/ns-${taille}.png` });
  }
  writeFileSync('favicon.ico', ico(readFileSync('commun/ns-48.png'), 48));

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

  await page.screenshot({ path: 'dossiernovascotia-partage.png' });
  console.log('images faites : commun/ns.svg, nl-48/180/512.png, favicon.ico, dossiernovascotia-partage.png');
  console.log(`titre : le mot se termine à ${polices.titre} px sur 1124 de bord utile`);
} finally {
  await navigateur.close();
}
