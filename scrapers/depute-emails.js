// Les courriels des député·e·s, au format de DossierQuébec (data/deputes-contacts.json).
//
// À T.-N.-L., les courriels sont publiés dans /js/members-index.js, en même temps que les noms et
// les districts : scrapers/deputes.js les lit déjà et écrit data/deputes-contacts.json lui-même.
// Ce fichier ne lit donc rien — il reste du cadre albertain, où la fiche de chaque député·e
// portait un courriel à part. À retirer ou à réécrire quand Martin aura tranché.


import { readFileSync, writeFileSync } from 'node:fs';

const { deputes, source } = JSON.parse(readFileSync('data/deputes.json', 'utf-8'));
const contacts = deputes.map((d) => ({ name: d.name, email: d.courriel ?? null, fiche: d.fiche }));

writeFileSync('data/deputes-contacts.json', JSON.stringify({
  source,
  scrapedAt: new Date().toISOString(),
  note: 'Courriels de circonscription publiés sur la fiche officielle de chaque député·e (assembly.nl.ca, via /js/members-index.js).',
  count: contacts.length,
  contacts,
}, null, 2) + '\n');
const avec = contacts.filter((c) => c.email).length;
console.log(`${contacts.length} député·e·s écrit·e·s dans data/deputes-contacts.json, ${avec} avec courriel`);
