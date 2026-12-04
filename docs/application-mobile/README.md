# Application mobile Tala DZ — Patrimoine

Dossier de travail pour le développement de l'application mobile du module patrimoine de
[Tala DZ](https://taladz.com). À copier dans le dépôt de l'application (`taladz-mobile`), qui est
**séparé** du dépôt du site.

| Fichier | Contenu |
|---|---|
| [SUJET.md](SUJET.md) | Ce que fait l'application, étape par étape, avec ce qui est attendu à chaque étape |
| [API.md](API.md) | Les adresses du serveur Tala DZ utilisées par l'application, avec des réponses réelles |
| [OUTILS.md](OUTILS.md) | Les technologies et modules à utiliser, et comment démarrer |
| [tp/](tp/README.md) | **10 travaux pratiques pas à pas** (débutant), du premier écran à la version de test |

## L'application en une phrase

La personne ouvre l'application, qui détecte sa position. Elle propose les villes, les villages et
les monuments les plus proches. La personne crée ensuite son parcours de visite.

## Comment l'application parle avec Tala DZ

```
  Dépôt du site (privé)                          Dépôt de l'application (celui-ci)
 ┌─────────────────────────────┐                ┌──────────────────────────┐
 │ Site taladz.com + serveur   │                │  Application mobile      │
 │            │                │                │  (Android / iPhone)      │
 │            ▼                │                └────────────┬─────────────┘
 │     Base de données         │                             │
 └────────────▲────────────────┘                             │
              │          https://taladz.com/api/v1            │
              └───────────────────────────────────────────────┘
```

- L'application **ne se connecte jamais directement à la base de données**. Elle passe toujours par
  le serveur, à l'adresse `https://taladz.com/api/v1`, exactement comme le site.
- Les données sont les mêmes que sur le site : un monument ajouté sur le site apparaît dans l'application.
- Le serveur ne donne que les données publiques et vérifie qui écrit quoi.

## Règles de travail

1. **Le dépôt, les comptes des stores et les clés appartiennent à Tala DZ**, jamais à la personne qui
   développe.
2. **Aucun secret dans le code ni dans le dépôt** : pas de mot de passe, pas de clé privée. La seule
   adresse nécessaire est `https://taladz.com/api/v1`, qui est publique.
3. **Chaque étape est proposée par une demande de fusion (pull request)**, relue avant d'être acceptée.
   Une demande = une étape ou une partie d'étape, avec une description de ce qui a été fait et testé.
4. **Les tests passent avant chaque demande de fusion** (`npm test`), et le code est vérifié
   (`npx tsc --noEmit`, `npx eslint .`).
5. **Respect de la personne** :
   - la position n'est demandée qu'au moment où elle sert, avec une explication ;
   - elle n'est jamais envoyée ailleurs qu'au serveur Tala DZ, et jamais enregistrée par l'application.
6. **Trois langues** : français, arabe (de droite à gauche) et tamazight, comme le site.
7. **Comptes** : la création de compte se fait sur le site (taladz.com). L'application permet seulement
   de se connecter avec un compte existant.

## Contact

Toute question sur le serveur ou une adresse qui ne répond pas comme décrit : la poser dans le dépôt
(Issues), avec la demande envoyée et la réponse reçue. Ne jamais y coller un mot de passe ou une clé de
connexion.
