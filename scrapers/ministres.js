// Le Conseil exécutif de la Nouvelle-Écosse : écrit par scrapers/deputes.js, qui lit les
// responsabilités au cabinet dans le profil officiel de chaque député·e. Ce fichier ne lit rien :
// il vérifie seulement que data/ministers.json est là et dit ce qu'il contient.
import { existsSync, readFileSync } from 'node:fs';
const SORTIE = 'data/ministers.json';
if (!existsSync(SORTIE)) { console.error(`ministres.js : ${SORTIE} manquant — lance d'abord deputes.js`); process.exit(1); }
const m = JSON.parse(readFileSync(SORTIE, 'utf-8'));
console.log(`${m.count} membres du Conseil exécutif dans ${SORTIE} (écrit par deputes.js le ${m.scrapedAt})`);
