# Sujet : application « Patrimoine autour de moi »

À la fin de chaque étape, l'application fonctionne et peut être montrée. Chaque étape fait l'objet d'une
demande de fusion relue (voir [README.md](README.md)). Les adresses du serveur sont décrites dans
[API.md](API.md), les modules dans [OUTILS.md](OUTILS.md).

## Étape 0 — Mise en place

- Projet Expo en TypeScript dans le dépôt `taladz-mobile`, avec `expo-router`.
- Fichier `.env` avec `EXPO_PUBLIC_API_URL=https://taladz.com/api/v1`.
- Un seul module `api.ts` pour parler au serveur : adresse de base, en-têtes `X-Client` et
  `Accept-Language`, lecture de `{ success, data, error }`, et erreurs transformées en messages lisibles.
- `npm test`, `npx tsc --noEmit` et `npx eslint .` passent ; une vérification GitHub Actions les lance.

**Attendu** : l'application démarre dans Expo Go et affiche les types de patrimoine
(`GET /patrimoine/types`).

## Étape 1 — Ma position et ce qui est proche

- Bouton « Autour de moi » : demande l'autorisation de position **à ce moment-là**, avec une phrase qui
  explique pourquoi.
- Si la personne refuse : choisir une wilaya dans une liste, sans bloquer l'application.
- Appel de `GET /patrimoine/mobile/nearby` avec un rayon réglable (10, 20, 50, 100 km).
- Quatre listes, toutes dans la même réponse : **Villes et villages** (`communes`), **Monuments et
  sites** (`sites`), **Services** (`services` : restaurant, hôtel, guide, transport…, avec un bouton
  appeler / WhatsApp) et **Événements à venir** (`evenements`, avec la date). Distance et photo partout.
- Une liste vide n'est pas affichée (aujourd'hui, aucun service n'est encore validé sur le site).
- Chargement, liste vide (« rien dans ce rayon : élargissez ») et absence de réseau, chacun avec un message.

**Attendu** : à Ghassira, le canyon du Ghoufi apparaît en tête des sites, avec sa distance, et le
Chantier-école de Ghoufi dans les événements (jusqu'au 2 janvier 2027).

## Étape 2 — Fiche d'un site

- Écran fiche : nom, photos (avec le crédit sous chaque photo), description, histoire, horaires, commune
  et wilaya, points de visite.
- Bouton « Y aller » : ouvre Google Maps vers le site (`Linking`).
- Bouton « Ajouter à mon parcours ».

## Étape 3 — Carte

- Carte centrée sur la personne, avec les sites proches, et une couleur par type de patrimoine.
- Toucher un point ouvre un résumé, puis la fiche.

## Étape 4 — Mon parcours (dans le téléphone)

- Ajouter, retirer et réordonner les étapes (glisser-déposer).
- Distance totale approximative et tracé sur la carte.
- Le parcours est gardé dans le téléphone (AsyncStorage) : il reste après fermeture, et sans réseau.
- « Démarrer » ouvre Google Maps avec toutes les étapes dans l'ordre.
- Bouton « Me proposer un parcours » : `POST /parcours/personnalise`.

## Étape 5 — Connexion et parcours enregistrés sur Tala DZ

- Écran de connexion (`POST /users/login`) ; clés gardées dans `expo-secure-store`.
- Renouvellement automatique de la clé sur une réponse 401 (une seule demande à la fois).
- Envoi du parcours du téléphone vers le compte (`POST /parcours`, puis une étape par site, puis l'ordre).
- Liste « Mes parcours » (`GET /parcours/my/list`), modification et suppression.
- Déconnexion : clés effacées du téléphone.

**Attendu** : un parcours créé dans l'application apparaît dans le compte de la personne sur le site.

## Étape 6 — Sans réseau

- Télécharger une wilaya (`GET /patrimoine/mobile/offline/{id}`) pour la visiter sans réseau.
- Les fiches déjà vues restent lisibles sans réseau.

## Étape 7 — Langues et accessibilité

- Français, arabe (affichage de droite à gauche) et tamazight.
- Boutons nommés pour les lecteurs d'écran, textes lisibles en grand, contrastes suffisants.

## Étape 8 — Publication en test

- Version Android de test fabriquée avec **EAS Build**, partagée à quelques personnes (test fermé).
- Page de confidentialité : ce que fait l'application de la position (demandée à Tala DZ).
- Suivi des plantages avec **Sentry**.

## Évaluation à chaque étape

- L'application fonctionne sur un vrai téléphone Android (et iPhone si possible).
- Le code est lisible et découpé (écrans, composants, appels au serveur, stockage).
- Les cas difficiles sont gérés : refus de la position, pas de réseau, liste vide, serveur indisponible.
- Les tests de l'étape existent et passent.
