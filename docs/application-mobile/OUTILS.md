# Technologies et modules

## Le cadre

- **Expo** (React Native) en **TypeScript** : une seule application pour Android et iPhone.
- **expo-router** : écrans et navigation.

## Les modules et leur rôle

| Besoin | Module |
|---|---|
| Position du téléphone, avec demande d'autorisation | `expo-location` |
| Carte, sites et tracé du parcours | `react-native-maps` |
| Chargement et cache des données du serveur | `@tanstack/react-query` |
| Photos rapides, avec cache | `expo-image` |
| Parcours gardé dans le téléphone (aussi sans réseau) | `@react-native-async-storage/async-storage` |
| Clés de connexion gardées en sécurité | `expo-secure-store` |
| Réordonner les étapes en les faisant glisser | `react-native-draggable-flatlist` (avec `react-native-reanimated` et `react-native-gesture-handler`) |
| Guidage vers l'étape suivante | `Linking` (inclus dans React Native) : ouvre Google Maps avec l'itinéraire |
| Langues : français, arabe (de droite à gauche), tamazight | `i18next`, `react-i18next`, `expo-localization` |
| Tests | `jest-expo`, `@testing-library/react-native` |

## Démarrer

```bash
npx create-expo-app@latest taladz-mobile --template tabs
cd taladz-mobile
npx expo install expo-location react-native-maps expo-image expo-localization expo-secure-store @react-native-async-storage/async-storage react-native-reanimated react-native-gesture-handler
npm install @tanstack/react-query i18next react-i18next react-native-draggable-flatlist
npm install --save-dev jest-expo @testing-library/react-native
```

Toujours installer les modules d'Expo avec **`npx expo install`** : il choisit des versions compatibles
entre elles.

Adresse du serveur, dans un fichier `.env` (sans secret, il peut être partagé) :

```
EXPO_PUBLIC_API_URL=https://taladz.com/api/v1
```

## Tester sur son téléphone

Installer **Expo Go** sur le téléphone, puis lancer `npx expo start` et scanner le code affiché.

## Pour la version publiée (à la fin)

| Besoin | Outil |
|---|---|
| Fabriquer l'application et la publier sur Google Play et l'App Store | **EAS Build** et **EAS Submit** |
| Corriger un problème sans repasser par les stores | **EAS Update** |
| Être prévenu quand l'application plante chez quelqu'un | **Sentry** |
| Carte en production | Clé **Google Maps** (fournie par Tala DZ), ou **MapLibre** |
| Vérifier le code à chaque envoi | **GitHub Actions** : `tsc`, `eslint`, tests |

Les comptes Google Play, Apple, Expo et Sentry sont ouverts **au nom de Tala DZ**.
