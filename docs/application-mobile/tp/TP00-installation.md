# TP 0 — Installer les outils et créer le projet

**Objectif** : avoir l'application de départ qui s'affiche sur son téléphone, et le code sur GitHub.

## Ce que l'on va apprendre

- **Node.js** : fait tourner les outils JavaScript sur l'ordinateur. `npm` installe les modules.
- **Expo** : un ensemble d'outils pour faire une application Android et iPhone avec un seul code, en
  JavaScript (ici en **TypeScript**, du JavaScript avec des types qui évitent beaucoup d'erreurs).
- **Expo Go** : une application à installer sur son téléphone pour voir son travail en direct.
- **Git et GitHub** : garder l'historique du code et le partager.

## 1. Installer les outils

1. Installer **Node.js** (version « LTS ») depuis https://nodejs.org.
2. Installer **Git** depuis https://git-scm.com.
3. Installer **Visual Studio Code** depuis https://code.visualstudio.com.
4. Sur le téléphone, installer **Expo Go** (Play Store ou App Store).

Vérifier dans un terminal :

```bash
node --version   # doit afficher v20 ou plus
git --version
```

## 2. Récupérer le dépôt

Le dépôt `taladz-mobile` a été créé par Tala DZ, qui vous y a invité (vérifiez vos e-mails GitHub).

```bash
git clone https://github.com/Amazighiahub/taladz-mobile.git
cd taladz-mobile
```

Si le dépôt est encore vide (GitHub affiche « Quick setup »), créer d'abord la branche `main`, sinon
aucune pull request ne sera possible :

```bash
git checkout -b main
git commit --allow-empty -m "Départ du dépôt"
git push -u origin main
```

Copier ensuite le dossier `docs/application-mobile` du site (README, SUJET, API, OUTILS, tp/) dans un
dossier `docs/` du dépôt : c'est la référence de travail.

## 3. Créer le projet Expo

Dans le dossier du dépôt :

```bash
npx create-expo-app@latest . --template tabs
```

Le `.` veut dire « ici, dans ce dossier ». Le modèle `tabs` crée une application avec des onglets en
bas de l'écran, déjà en TypeScript.

Si l'outil dit que le dossier n'est pas vide (à cause des fichiers du dossier de départ), déplacer ces
fichiers dans un dossier `docs/` provisoire, relancer la commande, puis les remettre.

## 4. Lancer l'application sur le téléphone

```bash
npx expo start
```

Un code QR s'affiche. Le scanner :
- **Android** : avec l'application Expo Go ;
- **iPhone** : avec l'appareil photo.

L'ordinateur et le téléphone doivent être **sur le même réseau Wi-Fi**. Sinon : `npx expo start --tunnel`.

Ouvrir `app/(tabs)/index.tsx`, changer un texte et enregistrer : le téléphone se met à jour tout seul.

## 5. Le fichier `.env`

Créer à la racine un fichier `.env` :

```
EXPO_PUBLIC_API_URL=https://taladz.com/api/v1
```

Cette adresse est publique : ce n'est pas un secret. Toute variable qui commence par `EXPO_PUBLIC_` peut
être lue dans le code (`process.env.EXPO_PUBLIC_API_URL`).

**Règle** : ne jamais mettre de mot de passe ni de clé secrète dans `.env` ni dans le code. Tout ce qui
est dans une application peut être lu par quelqu'un qui la télécharge.

## 6. Premier envoi sur GitHub

```bash
git checkout -b tp0-installation
git add .
git commit -m "TP0 : projet Expo de départ"
git push -u origin tp0-installation
```

Sur GitHub, ouvrir une **pull request** de `tp0-installation` vers `main`.

## Vérification

- [ ] L'application de départ s'affiche sur le téléphone.
- [ ] Un texte modifié dans le code apparaît tout de suite sur le téléphone.
- [ ] Le fichier `.env` existe et contient l'adresse du serveur.
- [ ] La pull request est ouverte.

## Exercice

Dans `app/(tabs)/index.tsx`, remplacer le titre par « Patrimoine autour de moi » et ajouter une phrase
d'accueil en dessous.
