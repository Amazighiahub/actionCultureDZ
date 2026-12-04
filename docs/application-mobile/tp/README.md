# Travaux pratiques — Application mobile « Patrimoine autour de moi »

Ces TP sont faits pour **une personne qui débute** en application mobile. Chaque TP explique les notions
nouvelles, donne le code complet à écrire, puis un exercice à faire seul. À la fin de chaque TP,
l'application fonctionne et peut être montrée.

| TP | Sujet | Durée indicative |
|---|---|---|
| [TP 0](TP00-installation.md) | Installer les outils, créer le projet, premier envoi sur GitHub | 2 h |
| [TP 1](TP01-premiers-ecrans.md) | Comprendre React Native : composants, styles, écrans, navigation | 3 h |
| [TP 2](TP02-appeler-le-serveur.md) | Parler au serveur Tala DZ : `api.ts`, TanStack Query, types de patrimoine | 3 h |
| [TP 3](TP03-position-et-lieux-proches.md) | La position du téléphone et les sites / villages proches | 4 h |
| [TP 4](TP04-fiche-site.md) | La fiche d'un site : photos, textes, « Y aller » | 3 h |
| [TP 5](TP05-carte.md) | La carte des sites proches | 3 h |
| [TP 6](TP06-mon-parcours.md) | Mon parcours dans le téléphone : ajouter, retirer, réordonner, démarrer | 5 h |
| [TP 7](TP07-connexion-et-parcours-en-ligne.md) | Se connecter et enregistrer son parcours sur Tala DZ | 5 h |
| [TP 8](TP08-sans-reseau-et-langues.md) | Sans réseau, et en trois langues (dont l'arabe de droite à gauche) | 4 h |
| [TP 9](TP09-tests-et-publication.md) | Tests, vérification automatique, version de test Android | 4 h |

## Avant de commencer

- Lire [../README.md](../README.md) (les règles de travail) et [../API.md](../API.md) (les adresses du
  serveur). Garder `API.md` ouvert pendant les TP.
- Un téléphone Android ou iPhone avec l'application **Expo Go**, et un ordinateur avec **Node.js 20 ou
  plus récent** et **Git**.

## Comment rendre chaque TP

1. Travailler sur une branche : `git checkout -b tp3-lieux-proches`.
2. Envoyer souvent (`git add`, `git commit`, `git push`).
3. À la fin du TP, ouvrir une **demande de fusion (pull request)** vers `main`, avec :
   - ce qui a été fait ;
   - une ou deux captures d'écran du téléphone ;
   - ce qui ne marche pas encore, s'il y en a.
4. Attendre la relecture et corriger ce qui est demandé avant de passer au TP suivant.

## Quand on est bloqué

1. Lire le message d'erreur **en entier** : la première ligne dit souvent tout.
2. Vérifier l'adresse et les en-têtes envoyés, et comparer avec `API.md`.
3. Tester l'adresse du serveur dans le navigateur de l'ordinateur (pour les demandes `GET`).
4. Poser la question dans le dépôt (onglet « Issues »), avec le message d'erreur et le code concerné.
   **Jamais** de mot de passe ni de clé de connexion dans une question.
