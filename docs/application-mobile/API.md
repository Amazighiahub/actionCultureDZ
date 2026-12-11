# Adresses du serveur Tala DZ pour l'application

**Adresse de base : `https://taladz.com/api/v1`**

`/api/v1` est l'adresse réservée à l'application. Elle répond aujourd'hui comme `/api`. Si le site
change un jour une réponse, `/api/v1` pourra garder l'ancienne forme pour ne pas casser les téléphones
qui n'ont pas mis l'application à jour.

## En-têtes à envoyer avec chaque demande

| En-tête | Valeur | Pourquoi |
|---|---|---|
| `X-Client` | `taladz-mobile` | Le serveur reconnaît l'application. **Obligatoire pour toute demande qui écrit** (POST, PUT, DELETE). |
| `Accept-Language` | `fr`, `ar`, `tz-ltn` (tamazight en lettres latines) ou `tz-tfng` (tifinagh) | Langue des noms et des textes renvoyés. Un autre code donne le français. |
| `Authorization` | `Bearer <accessToken>` | Seulement quand la personne est connectée (voir « Connexion »). |
| `Content-Type` | `application/json` | Pour les demandes qui envoient des données. |

L'application **n'envoie jamais de cookies** : chaque demande se fait avec `credentials: 'omit'`
(avec `fetch`). Sinon, un cookie reçu une fois serait renvoyé ensuite, et le serveur refuserait les
écritures de l'application. Les clés de connexion sont gardées dans le coffre du téléphone
(`expo-secure-store`), jamais dans AsyncStorage.

Certaines actions se font **sur le site, pas dans l'application** : créer un compte, « mot de passe
oublié », formulaire de contact et newsletter. Elles sont protégées contre les robots par une
vérification qui ne marche que dans un navigateur. L'application ouvre alors la page du site
(`https://taladz.com/…`).

## Forme des réponses

Toutes les réponses ont la même forme :

```json
{ "success": true, "data": { … } }
```

En cas d'erreur :

```json
{ "success": false, "error": "Message lisible par la personne", "code": "CODE_TECHNIQUE" }
```

| Code HTTP | Signification | Que faire |
|---|---|---|
| 400 | Demande incorrecte (position manquante…) | Corriger la demande ; le message dit quoi |
| 401 | Pas connecté, ou clé d'accès expirée | Renouveler la clé (voir « Connexion »), sinon reconnecter |
| 403 | Pas le droit | Afficher le message |
| 404 | Introuvable | Afficher « introuvable » |
| 429 | Trop de demandes | Attendre puis réessayer ; ne jamais réessayer en boucle |
| 5xx | Serveur indisponible | Garder les données déjà affichées, réessayer plus tard |

---

## 1. Sites et villages proches

`GET /patrimoine/mobile/nearby?latitude=35.0971&longitude=6.2228&rayon=40&limite=20`

| Paramètre | Obligatoire | Valeurs |
|---|---|---|
| `latitude`, `longitude` | oui | Position du téléphone |
| `rayon` | non | Kilomètres, de 0,1 à 200 (20 par défaut) |
| `limite` | non | Nombre de sites et de communes renvoyés, de 1 à 50 (20 par défaut) |

Le serveur arrondit la position à environ 100 m et garde la réponse 60 secondes. Inutile de rappeler cette adresse à chaque petit mouvement : une fois par minute, ou quand la personne s'est déplacée de plusieurs centaines de mètres, suffit.

Réponse :

```json
{
  "success": true,
  "data": {
    "sites": [
      {
        "id_lieu": 719,
        "nom": "Canyon du Ghoufi",
        "type": "site_archeologique",
        "latitude": 35.049153,
        "longitude": 6.16725,
        "distance_km": 7.2,
        "commune": "Ghassira",
        "wilaya": "Batna",
        "photo": "https://res.cloudinary.com/…/lieu-719.jpg"
      }
    ],
    "communes": [
      { "id_commune": 157, "nom": "Ghassira", "wilaya": "Batna", "distance_km": 7.2, "nb_sites": 3 }
    ],
    "rayon_km": 40,
    "parcours_suggeres": []
  }
}
```

La réponse contient aussi (depuis le 7 décembre 2026) `services` et `evenements`, eux aussi triés du plus
proche au plus loin, dans le même rayon et avec la même limite :

```json
"services": [
  { "id": 4, "nom": "Gîte de Ghoufi", "type": "hotel", "disponible": true, "latitude": 35.05,
    "longitude": 6.17, "distance_km": 6.8, "photo": null, "telephone": "+213555…", "whatsapp": null }
],
"evenements": [
  { "id_evenement": 2, "nom": "Chantier-école Ghoufi", "date_debut": "2026-12-22T00:00:00.000Z",
    "date_fin": "2027-01-02T00:00:00.000Z", "en_cours": false, "id_lieu": 719, "lieu": "Ghoufi",
    "latitude": 35.049, "longitude": 6.167, "distance_km": 7.2, "image": "https://res.cloudinary.com/…" }
]
```

- `services` : seulement les services validés par l'équipe (restaurant, hôtel, guide, transport,
  artisanat, location, autre). `disponible: false` = fermé pour le moment : l'afficher grisé.
  Fiche complète : `GET /services/{id}`.
- `evenements` : seulement les événements publiés et **pas encore terminés** (à venir ou en cours) qui
  ont lieu dans un lieu ; les événements uniquement en ligne n'y sont pas. Fiche : `GET /evenements/{id_evenement}`.
- Une date sans heure (`…T00:00:00.000Z`) veut dire « toute la journée » : afficher seulement le jour.

- `sites` est **trié du plus proche au plus loin**.
- `communes` = les villes et villages proches qui ont au moins un site à visiter, à la distance de leur
  site le plus proche. En arabe (`Accept-Language: ar`), le nom de la commune est en arabe.
- `photo` peut valoir `null` : afficher alors une image par défaut.

## 2. Fiche d'un site

`GET /patrimoine/{id_lieu}`

Champs utiles de `data` :

| Champ | Contenu |
|---|---|
| `id_lieu`, `nom`, `typePatrimoine` | Identité du site |
| `latitude`, `longitude`, `adresse` | Position |
| `DetailLieu.description`, `DetailLieu.histoire`, `DetailLieu.horaires`… | Textes, déjà dans la langue demandée ; peuvent être vides |
| `medias` | Photos, vidéos et sons : `{ type, url, credit, licence }`. Afficher le `credit` sous la photo. |
| `commune`, `daira`, `wilaya` | `nom` (arabe) et `…_name_ascii` (latin) |
| `SousLieux` | Points de visite à l'intérieur du site |

## 3. Types de patrimoine (filtres)

`GET /patrimoine/types` → `[{ "value": "monument", "label": "monument", "count": 365 }, …]`

## 4. Données d'une wilaya pour une utilisation sans réseau

`GET /patrimoine/mobile/offline/{id_wilaya}` → tous les sites de la wilaya (exemple : `5` = Batna).
À télécharger quand la personne a du réseau, puis à garder dans le téléphone.

## 5. Parcours proposé automatiquement

`POST /parcours/personnalise` (pas besoin d'être connecté ; en-tête `X-Client` obligatoire)

```json
{ "latitude": 35.0971, "longitude": 6.2228, "duration": 240, "maxSites": 5, "transport": "voiture", "interests": [] }
```

`duration` : minutes (30 à 1440) ; `maxSites` : 1 à 20.

---

## 6. Connexion

Le compte se crée sur le site. L'application se connecte avec l'e-mail et le mot de passe de ce compte.

`POST /users/login` (en-tête `X-Client: taladz-mobile`)

```json
{ "email": "personne@example.com", "password": "…" }
```

Réponse (seulement pour l'application ; le site, lui, reçoit des cookies) :

```json
{ "success": true, "data": { "user": { … }, "expiresIn": 3600, "accessToken": "…", "refreshToken": "…" } }
```

- `accessToken` : à envoyer dans `Authorization: Bearer …`. Il expire après `expiresIn` secondes (1 h).
- `refreshToken` : sert à obtenir une nouvelle clé d'accès sans redemander le mot de passe.
- Les deux sont gardés dans **expo-secure-store**.

**Renouveler la clé** quand une demande répond 401 :

`POST /users/refresh-token` (en-tête `X-Client`), corps `{ "refreshToken": "…" }`
→ nouveaux `accessToken` **et** `refreshToken`. **Remplacer les deux** : l'ancien `refreshToken` ne sert
plus. Si le renouvellement répond 401, la personne doit se reconnecter.

Ne jamais renouveler deux fois en même temps : une clé de renouvellement réutilisée ferme la connexion
par sécurité.

**Se déconnecter** :

`POST /users/logout` avec `Authorization: Bearer …` et le corps `{ "refreshToken": "…" }`, puis effacer
les clés du téléphone.

Trop d'essais de mot de passe faux bloquent le compte un moment (réponse 429 ou 423) : afficher le
message reçu.

## 7. Mes parcours (connecté)

| Action | Demande | Corps |
|---|---|---|
| Lister mes parcours | `GET /parcours/my/list` | — |
| Créer un parcours (avec ses étapes, en une fois) | `POST /parcours` | `{ "nom": "Week-end dans les Aurès", "description": { "fr": "…" }, "duree_estimee": 240, "difficulte": "facile", "etapes": [{ "id_lieu": 719 }, { "id_lieu": 12 }] }` |
| Voir un parcours | `GET /parcours/{id}` | — |
| Le modifier | `PUT /parcours/{id}` | mêmes champs |
| Le supprimer | `DELETE /parcours/{id}` | — |
| Ajouter une étape | `POST /parcours/{id}/etapes` | `{ "id_lieu": 719 }` |
| Retirer une étape | `DELETE /parcours/{id}/etapes/{id_etape}` | — |
| Changer l'ordre des étapes | `PUT /parcours/{id}/etapes/reorder` | `{ "etapes": [12, 9, 15] }` (identifiants des étapes, dans le nouvel ordre) |
| Carte du parcours | `GET /parcours/{id}/map` | — |

Créer ou modifier un parcours demande un compte dont l'e-mail est vérifié.

Réponse d'un parcours (création, ajout d'étape, lecture) : les noms des champs sont ceux de la base.

```json
{
  "id_parcours": 4,
  "nom_parcours": "Week-end dans les Aurès",
  "duree_estimee": 240,
  "difficulte": "facile",
  "Etapes": [
    { "id_parcours_lieu": 9, "id_lieu": 719, "ordre": 1, "Lieu": { "id_lieu": 719, "nom": "Canyon du Ghoufi", "latitude": "35.04915300", "longitude": "6.16725000" } }
  ]
}
```

Pour changer l'ordre, envoyer les `id_parcours_lieu` des étapes (pas les `id_lieu`). Les étapes d'un
parcours ne peuvent être que des sites publiés : sinon, réponse 400.

## Nouveautés du serveur (7 décembre 2026)

Rien de ce qui précède n'a changé : les adresses ci-dessus marchent comme avant (vérifié en ligne).
Trois ajouts, facultatifs pour l'application :

- **Filtre « protégé » sur la liste et la recherche des sites** : ajouter `protection=unesco` (sites
  inscrits à l'UNESCO) ou `protection=protege` (sites classés au niveau national), par exemple
  `GET /patrimoine?protection=unesco` ou `GET /patrimoine/search?q=ksar&protection=protege`.
- **Patrimoine vivant** (savoir-faire, fêtes, musiques…), en lecture seule :
  `GET /patrimoine-vivant` (liste), `GET /patrimoine-vivant/{id}` (fiche),
  `GET /patrimoine-vivant/cible/lieu/{id_lieu}` (éléments liés à un site, à montrer sur sa fiche).
  La liste est encore vide : prévoir l'écran « aucun élément ».
- **Connexion avec Google ou Facebook** : seulement sur le site pour l'instant, pas dans l'application.
  Une personne qui a créé son compte avec Google se connecte dans l'application avec son e-mail et un
  mot de passe, après l'avoir choisi sur le site avec « Mot de passe oublié ».

## Bonnes pratiques

- Mettre en cache les réponses (TanStack Query) : ne pas redemander la même fiche à chaque écran.
- Arrondir la position envoyée à 3 décimales (environ 100 m) : assez pour « proche de moi », et plus
  respectueux de la personne.
- Ne pas redemander les sites proches à chaque petit déplacement : seulement après 500 m environ, ou sur
  demande de la personne.
- Toujours prévoir le cas sans réseau : garder et afficher les dernières données reçues.
