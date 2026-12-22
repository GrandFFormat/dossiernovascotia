// LES ADRESSES ANGLAISES (21 déc. 2026, demande de Martin) : /en/new-laws et non /en/nouvelles-lois.
// Seul le premier mot de l'adresse change ; le reste (numéro du projet, nom de la personne) est le même.
// La même table vit dans commun/dq.js (SEGMENTS_EN), que le navigateur lit : scripts/build-en.js
// arrête le build si les deux ne disent pas la même chose. Toute adresse retirée d'ici doit garder
// sa redirection dans vercel.json.
export const SEGMENTS_EN = {
  'nouvelles-lois': 'new-laws',
  'projets-de-loi': 'bills',
  ministres: 'ministers',
  deputes: 'mlas',
  lexique: 'glossary',
  regles: 'rules',
  benevoles: 'volunteers',
  'represente-ta-ville': 'represent-your-city',
};

// « /projets-de-loi/3-65-1 » → « /en/bills/3-65-1 » ; « / » → « /en/ ».
export function enAnglais(chemin) {
  if (chemin === '/') return '/en/';
  return '/en' + chemin.replace(/^\/([^/?#]+)/, (tout, s) => (SEGMENTS_EN[s] ? `/${SEGMENTS_EN[s]}` : tout));
}

// Les scripts de pages écrivent leurs liens anglais sous la forme /en/projets-de-loi/… : corrigés
// ici, une seule fois, dans le HTML fini.
const MOTIF = new RegExp(`/en/(${Object.keys(SEGMENTS_EN).join('|')})(?![\\w-])`, 'g');
export const corrigerAdresses = (texte) => texte.replace(MOTIF, (_, s) => `/en/${SEGMENTS_EN[s]}`);
