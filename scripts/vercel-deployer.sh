#!/bin/sh
# Étape « Ignored Build Step » de Vercel (vercel.json → ignoreCommand, qui refuse plus de 256
# caractères : la commande vit donc ici). Code 0 : pas de déploiement. Code 1 : déploiement.
#
# Un commit qui ne change que des README, des scripts, des scrapers, des tests ou les workflows
# ne change rien au site servi : on ne redéploie pas (chaque déploiement garde ~45 Mo dans les
# 10 Go du forfait gratuit). Comparé au dernier déploiement réussi ; si git ne le trouve pas
# (clone partiel), git échoue et on déploie par prudence.

# PREMIER DEPLOIEMENT DU PROJET (corrige au Manitoba le 5 dec. 2026, repris ici le 17 dec. 2026).
# Vercel ne donne pas de SHA precedent tant qu'aucun deploiement n'a reussi. L'ancienne solution de
# rechange comparait HEAD^ a HEAD : si le dernier commit ne touchait que des scripts ou un workflow,
# le tout premier deploiement etait saute et le projet neuf restait sans une seule page servie, sans
# rien qui l'explique dans l'interface. Rien en ligne, donc rien a comparer : on deploie.
# Ce garde-fou doit exister AVANT la premiere poussee : un commit qui ne corrigerait que ce script
# est lui-meme dans un chemin exclu, donc sa propre poussee serait sautee.
[ -z "$VERCEL_GIT_PREVIOUS_SHA" ] && exit 1

git diff --quiet "$VERCEL_GIT_PREVIOUS_SHA" HEAD -- . \
  ':(exclude,glob)**/*.md' \
  ':(exclude,glob)**/scripts/**' \
  ':(exclude,glob)**/scrapers/**' \
  ':(exclude,glob)*/lib/**' \
  ':(exclude,glob)**/test/**' \
  ':(exclude,glob).github/**' \
  ':(exclude,glob)*/package.json' \
  ':(exclude,glob)*/package-lock.json' \
  ':(exclude,glob)**/*.cmd' || exit 1
