# TP 8 — Sans réseau, et en trois langues

**Objectif** : l'application reste utile dans les zones sans réseau (sites isolés), et parle français,
arabe et tamazight, avec l'arabe affiché de droite à gauche.

## Partie A — Sans réseau

### Ce que l'on va apprendre

- Garder les **réponses du serveur** dans le téléphone, pour les relire sans réseau.
- **Télécharger une wilaya** avant de partir.

### 1. Garder la mémoire de TanStack Query

```bash
npm install @tanstack/react-query-persist-client @tanstack/query-async-storage-persister
```

Dans `app/_layout.tsx`, remplacer `QueryClientProvider` par `PersistQueryClientProvider` :

```tsx
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 5 * 60 * 1000, gcTime: 7 * 24 * 3600 * 1000, retry: 1 } },
});
const persister = createAsyncStoragePersister({ storage: AsyncStorage });

// <PersistQueryClientProvider client={queryClient} persistOptions={{ persister, maxAge: 7 * 24 * 3600 * 1000 }}>
```

Les fiches déjà vues restent lisibles **7 jours** sans réseau.

### 2. Télécharger une wilaya

Dans `src/api/patrimoine.ts` :

```ts
export const lireWilaya = (idWilaya: number) =>
  api<{ sites: FicheSite[]; wilaya_id: number; last_update: string }>(`/patrimoine/mobile/offline/${idWilaya}`);
```

Écran « Hors ligne » : une liste de wilayas avec un bouton « Télécharger ». Au clic :
1. appeler `lireWilaya` ;
2. garder la réponse avec AsyncStorage (`wilaya-<id>`) ;
3. mettre chaque site dans la mémoire des fiches :
   `queryClient.setQueryData(['fiche', String(s.id_lieu)], s)`.
Afficher la date du dernier téléchargement et un bouton « Supprimer ».

### 3. Montrer qu'on est hors ligne

```bash
npx expo install @react-native-community/netinfo
```

Un bandeau en haut quand il n'y a pas de réseau : « Hors ligne : vous voyez les données gardées ».
(`NetInfo.useNetInfo().isConnected === false`.)

## Partie B — Trois langues

### Ce que l'on va apprendre

- **i18next** : chaque texte de l'écran devient une clé (`t('autour.titre')`) traduite dans un fichier
  par langue.
- Envoyer la langue au serveur (`Accept-Language`) pour recevoir les noms et textes traduits.
- **De droite à gauche** (RTL) pour l'arabe.

### 1. Installer

```bash
npx expo install expo-localization
npm install i18next react-i18next
```

### 2. Les fichiers de traduction

`src/i18n/fr.json` :

```json
{
  "autour": { "titre": "Autour de moi", "bouton": "Autour de moi", "villages": "Villes et villages", "sites": "Monuments et sites", "vide": "Rien dans ce rayon : élargissez la recherche." },
  "fiche": { "yAller": "Y aller", "ajouter": "Ajouter à mon parcours", "retirer": "Retirer de mon parcours" }
}
```

Même chose dans `ar.json` (arabe) et `tz-ltn.json` (tamazight en lettres latines). Le serveur connaît aussi `tz-tfng` (tifinagh), à ajouter plus tard. Tala DZ fournit les traductions arabes et
tamazight à partir du fichier français : ne pas utiliser de traduction automatique pour le tamazight.

`src/i18n/index.ts` :

```ts
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { getLocales } from 'expo-localization';
import fr from './fr.json';
import ar from './ar.json';
import tzLtn from './tz-ltn.json';

const langueTelephone = getLocales()[0]?.languageCode ?? 'fr';

i18n.use(initReactI18next).init({
  resources: { fr: { translation: fr }, ar: { translation: ar }, 'tz-ltn': { translation: tzLtn } },
  // Téléphone en kabyle ou tamazight (kab, ber, tzm, zgh) : tamazight en lettres latines
  lng: langueTelephone.startsWith('ar') ? 'ar' : ['kab', 'ber', 'tzm', 'zgh'].includes(langueTelephone) ? 'tz-ltn' : 'fr',
  fallbackLng: 'fr',
  interpolation: { escapeValue: false },
});

export default i18n;
```

L'importer une fois dans `app/_layout.tsx` (`import '@/src/i18n';`).

### 3. Utiliser les traductions

```tsx
import { useTranslation } from 'react-i18next';

const { t, i18n } = useTranslation();
<Text>{t('autour.titre')}</Text>
```

Passer la langue au serveur (codes `fr`, `ar`, `tz-ltn`, les mêmes que le serveur) : `lireProches(lat, lng, rayon, i18n.language)`, et l'ajouter au `queryKey`
(`['proches', …, i18n.language]`) pour ne pas mélanger les langues en mémoire.

### 4. De droite à gauche

```ts
import { I18nManager } from 'react-native';
import * as Updates from 'expo-updates';

export async function changerLangue(langue: 'fr' | 'ar' | 'tz-ltn') {
  await i18n.changeLanguage(langue);
  const rtl = langue === 'ar';
  if (I18nManager.isRTL !== rtl) {
    I18nManager.allowRTL(rtl);
    I18nManager.forceRTL(rtl);
    await Updates.reloadAsync(); // l'affichage s'inverse au redémarrage
  }
}
```

(`npx expo install expo-updates`.) Garder la langue choisie avec AsyncStorage, et la relire au démarrage.

C'est ici que `marginStart` / `marginEnd` (au lieu de `marginLeft` / `marginRight`), vus au TP 1, sont
utiles : tout s'inverse correctement.

### 5. Accessibilité

- Chaque bouton qui n'a qu'une icône a un `accessibilityLabel` (« Retirer Tkout du parcours »).
- Tester avec **TalkBack** (Android) ou **VoiceOver** (iPhone) : tout doit pouvoir se faire à l'oreille.
- Tester avec la plus grande taille de texte du téléphone : rien ne doit être coupé.

## Vérification

- [ ] En mode avion, les fiches déjà vues et une wilaya téléchargée restent lisibles, avec le bandeau.
- [ ] Les écrans s'affichent en français, arabe et tamazight ; les noms des communes aussi en arabe.
- [ ] En arabe, l'écran est de droite à gauche (listes, boutons, flèches).
- [ ] Les boutons à icône sont lus correctement par TalkBack ou VoiceOver.

## Exercice

Ajouter dans « Profil » un choix de langue (trois boutons), qui utilise `changerLangue`.
