# TP 5 — La carte des sites proches

**Objectif** : l'onglet « Carte » montre la personne et les sites autour d'elle. Toucher un site ouvre sa
fiche.

## Ce que l'on va apprendre

- Afficher une carte avec **react-native-maps** : `MapView`, `Marker` (un point), `Callout` (la bulle).
- **Partager des données entre deux écrans** : la carte réutilise la même demande que la liste, grâce à
  la mémoire de TanStack Query (même `queryKey`).
- Choisir une **couleur par type** de patrimoine.

## 1. Installer react-native-maps

```bash
npx expo install react-native-maps
```

Dans Expo Go, la carte fonctionne sans clé. Pour la version publiée (TP 9), Tala DZ fournira une clé
Google Maps.

## 2. Partager la position entre les écrans

Pour l'instant, la position est gardée dans l'écran « Autour de moi ». La carte en a besoin aussi. On
la met dans un **contexte** : un endroit commun que tous les écrans peuvent lire.

`src/position/PositionContext.tsx` :

```tsx
import { createContext, ReactNode, useContext, useState } from 'react';
import { usePosition } from './usePosition';

type Valeur = ReturnType<typeof usePosition> & { rayon: number; setRayon: (km: number) => void };
const Contexte = createContext<Valeur | null>(null);

export function PositionProvider({ children }: { children: ReactNode }) {
  const position = usePosition();
  const [rayon, setRayon] = useState(20); // le rayon est partagé aussi : la carte montre le même que la liste
  return <Contexte.Provider value={{ ...position, rayon, setRayon }}>{children}</Contexte.Provider>;
}

export function usePositionPartagee() {
  const valeur = useContext(Contexte);
  if (!valeur) throw new Error('PositionProvider manquant dans app/_layout.tsx');
  return valeur;
}
```

Dans `app/_layout.tsx`, entourer l'application avec `<PositionProvider>` (à l'intérieur de
`QueryClientProvider`). Dans `index.tsx` :
- remplacer `const { etat, demander } = usePosition();` par
  `const { etat, demander, rayon, setRayon } = usePositionPartagee();` ;
- supprimer la ligne `const [rayon, setRayon] = useState(20);` (le rayon vient maintenant du contexte).

## 3. Les couleurs par type

`src/outils/couleurs.ts` :

```ts
const COULEURS: Record<string, string> = {
  monument: '#b5651d',
  site_archeologique: '#8b5a2b',
  edifice_religieux: '#2f5f9e',
  palais_forteresse: '#6d4c8f',
  site_naturel: '#2e7d32',
  musee: '#c62828',
  ville_village: '#3A4224',
};
export const couleurType = (type: string) => COULEURS[type] ?? '#555555';
```

## 4. L'écran de la carte

`app/(tabs)/carte.tsx` :

```tsx
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Callout, Marker } from 'react-native-maps';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { lireProches } from '@/src/api/patrimoine';
import { usePositionPartagee } from '@/src/position/PositionContext';
import { couleurType } from '@/src/outils/couleurs';

export default function Carte() {
  const { etat, rayon } = usePositionPartagee();
  const position = etat.statut === 'ok' ? etat : null;

  const proches = useQuery({
    queryKey: ['proches', position?.lat.toFixed(3), position?.lng.toFixed(3), rayon], // même clé que la liste
    queryFn: () => lireProches(position!.lat, position!.lng, rayon),
    enabled: !!position,
  });

  if (!position) {
    return <Text style={styles.texte}>Touchez d'abord « Autour de moi » pour afficher la carte.</Text>;
  }

  // Zone visible : environ le rayon choisi autour de la personne (1 degré ≈ 111 km)
  const delta = (rayon * 2.2) / 111;

  return (
    <View style={{ flex: 1 }}>
      <MapView
        style={StyleSheet.absoluteFill}
        initialRegion={{ latitude: position.lat, longitude: position.lng, latitudeDelta: delta, longitudeDelta: delta }}
        showsUserLocation
      >
        {(proches.data?.sites ?? []).map((s) => (
          <Marker key={s.id_lieu} coordinate={{ latitude: s.latitude, longitude: s.longitude }} pinColor={couleurType(s.type)}>
            <Callout onPress={() => router.push(`/site/${s.id_lieu}`)}>
              <View style={{ maxWidth: 220 }}>
                <Text style={{ fontWeight: '700' }}>{s.nom}</Text>
                <Text>{s.distance_km} km — toucher pour voir la fiche</Text>
              </View>
            </Callout>
          </Marker>
        ))}
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  texte: { fontSize: 16, textAlign: 'center', margin: 32 },
});
```

À comprendre :
- `showsUserLocation` affiche le point bleu de la personne.
- Les sites ont `latitude` et `longitude` en **nombres** dans la réponse « proches » (contrairement à la
  fiche, où ce sont des textes).
- Grâce au même `queryKey`, passer de la liste à la carte **n'envoie pas de nouvelle demande**.

## Vérification

- [ ] Après « Autour de moi », la carte montre le point bleu et les sites proches, en couleurs.
- [ ] Toucher un site affiche une bulle ; toucher la bulle ouvre la fiche.
- [ ] Sans position, un message explique quoi faire.

## Exercice

1. Ajouter une **légende** en bas de la carte : une pastille de couleur et le nom de chaque type présent.
2. Ajouter un bouton « Recentrer » qui ramène la carte sur la personne
   (`useRef` sur `MapView`, puis `carte.current?.animateToRegion(…)`).
