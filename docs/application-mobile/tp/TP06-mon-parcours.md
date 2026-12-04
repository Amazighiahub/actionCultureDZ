# TP 6 — Mon parcours, gardé dans le téléphone

**Objectif** : la personne compose son parcours (ajouter, retirer, réordonner), le retrouve après avoir
fermé l'application, et le démarre dans Google Maps.

## Ce que l'on va apprendre

- **Garder des données dans le téléphone** avec AsyncStorage : elles restent après fermeture, même sans
  réseau.
- **Un état partagé** pour le parcours (contexte, comme au TP 5).
- **Glisser-déposer** pour réordonner une liste.
- Calculer une **distance** entre deux points (formule de haversine).
- Demander au serveur un **parcours proposé**.

## 1. Installer les modules

```bash
npx expo install @react-native-async-storage/async-storage react-native-reanimated react-native-gesture-handler
npm install react-native-draggable-flatlist
```

Dans `app/_layout.tsx`, tout entourer de `<GestureHandlerRootView style={{ flex: 1 }}>`
(`import { GestureHandlerRootView } from 'react-native-gesture-handler'`). Sans lui, le glisser-déposer
ne marche pas.

## 2. Le parcours dans le téléphone

`src/stockage/parcours.tsx` :

```tsx
import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type Etape = { id_lieu: number; nom: string; latitude: number; longitude: number };
const CLE = 'mon-parcours-v1';

type Valeur = {
  etapes: Etape[];
  ajouter: (e: Etape) => void;
  retirer: (id_lieu: number) => void;
  remplacer: (etapes: Etape[]) => void;
  contient: (id_lieu: number) => boolean;
};
const Contexte = createContext<Valeur | null>(null);

export function ParcoursProvider({ children }: { children: ReactNode }) {
  const [etapes, setEtapes] = useState<Etape[]>([]);
  const [charge, setCharge] = useState(false);

  // Au démarrage : relire le parcours gardé
  useEffect(() => {
    AsyncStorage.getItem(CLE)
      .then((texte) => { if (texte) setEtapes(JSON.parse(texte)); })
      .catch(() => {})
      .finally(() => setCharge(true));
  }, []);

  // À chaque changement : le garder (seulement après la première lecture)
  useEffect(() => {
    if (charge) AsyncStorage.setItem(CLE, JSON.stringify(etapes)).catch(() => {});
  }, [etapes, charge]);

  const valeur: Valeur = {
    etapes,
    ajouter: (e) => setEtapes((avant) => (avant.some((x) => x.id_lieu === e.id_lieu) ? avant : [...avant, e])),
    retirer: (id) => setEtapes((avant) => avant.filter((x) => x.id_lieu !== id)),
    remplacer: setEtapes,
    contient: (id) => etapes.some((x) => x.id_lieu === id),
  };
  return <Contexte.Provider value={valeur}>{children}</Contexte.Provider>;
}

export function useParcours() {
  const v = useContext(Contexte);
  if (!v) throw new Error('ParcoursProvider manquant dans app/_layout.tsx');
  return v;
}
```

Ajouter `<ParcoursProvider>` dans `app/_layout.tsx`.

À comprendre :
- AsyncStorage ne garde que du **texte** : `JSON.stringify` pour écrire, `JSON.parse` pour relire.
- La clé contient `v1` : si la forme des étapes change un jour, on passera à `v2` sans relire de vieilles
  données incompatibles.
- `setEtapes((avant) => …)` : on part toujours de la valeur la plus récente.

## 3. « Ajouter à mon parcours » sur la fiche

Dans `app/site/[id].tsx` :

```tsx
import { useParcours } from '@/src/stockage/parcours';

const parcours = useParcours();
const dedans = parcours.contient(s.id_lieu);

<Pressable
  style={[styles.bouton, dedans && { backgroundColor: '#6b6a63' }]}
  onPress={() => dedans
    ? parcours.retirer(s.id_lieu)
    : parcours.ajouter({ id_lieu: s.id_lieu, nom: s.nom, latitude: Number(s.latitude), longitude: Number(s.longitude) })}
>
  <Text style={styles.boutonTexte}>{dedans ? 'Retirer de mon parcours' : 'Ajouter à mon parcours'}</Text>
</Pressable>
```

## 4. Distance entre deux points

`src/outils/distance.ts` :

```ts
/** Distance à vol d'oiseau, en km (formule de haversine) */
export function distanceKm(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const R = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function distanceTotale(etapes: { latitude: number; longitude: number }[]) {
  let total = 0;
  for (let i = 1; i < etapes.length; i++) total += distanceKm(etapes[i - 1], etapes[i]);
  return Math.round(total * 10) / 10;
}
```

C'est une distance **à vol d'oiseau** : la route est plus longue. L'afficher comme « environ ».

## 5. L'écran « Mon parcours »

`app/(tabs)/parcours.tsx` :

```tsx
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import DraggableFlatList, { ScaleDecorator } from 'react-native-draggable-flatlist';
import { router } from 'expo-router';
import { useParcours } from '@/src/stockage/parcours';
import { distanceTotale } from '@/src/outils/distance';

export default function MonParcours() {
  const { etapes, retirer, remplacer } = useParcours();

  function demarrer() {
    if (etapes.length === 0) return;
    const pt = (e: { latitude: number; longitude: number }) => `${e.latitude},${e.longitude}`;
    const arrivee = etapes[etapes.length - 1];
    const passages = etapes.slice(0, -1).map(pt).join('|');
    let url = `https://www.google.com/maps/dir/?api=1&destination=${pt(arrivee)}`;
    if (passages) url += `&waypoints=${encodeURIComponent(passages)}`;
    Linking.openURL(url);
  }

  if (etapes.length === 0) {
    return <Text style={styles.vide}>Votre parcours est vide. Ajoutez des sites depuis leur fiche.</Text>;
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#f6f4ec' }}>
      <Text style={styles.resume}>{etapes.length} étape(s) — environ {distanceTotale(etapes)} km à vol d'oiseau</Text>
      <DraggableFlatList
        data={etapes}
        keyExtractor={(e) => String(e.id_lieu)}
        onDragEnd={({ data }) => remplacer(data)}
        renderItem={({ item, drag, isActive, getIndex }) => (
          <ScaleDecorator>
            <Pressable onLongPress={drag} onPress={() => router.push(`/site/${item.id_lieu}`)} style={[styles.ligne, isActive && { opacity: 0.8 }]}>
              <Text style={styles.numero}>{(getIndex() ?? 0) + 1}</Text>
              <Text style={{ flex: 1 }}>{item.nom}</Text>
              <Pressable onPress={() => retirer(item.id_lieu)} accessibilityLabel={`Retirer ${item.nom}`}>
                <Text style={styles.retirer}>✕</Text>
              </Pressable>
            </Pressable>
          </ScaleDecorator>
        )}
      />
      <Text style={styles.aide}>Appui long sur une étape pour la déplacer.</Text>
      <Pressable style={styles.bouton} onPress={demarrer}><Text style={styles.boutonTexte}>Démarrer dans Google Maps</Text></Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  vide: { fontSize: 16, textAlign: 'center', margin: 32 },
  resume: { fontWeight: '600', margin: 16 },
  ligne: { flexDirection: 'row', alignItems: 'center', padding: 14, marginHorizontal: 16, marginVertical: 4, backgroundColor: '#fff', borderRadius: 10 },
  numero: { width: 28, fontWeight: '700', color: '#3A4224' },
  retirer: { fontSize: 18, color: '#b3261e', paddingHorizontal: 8 },
  aide: { textAlign: 'center', color: '#6b6a63', margin: 8 },
  bouton: { backgroundColor: '#3A4224', padding: 16, margin: 16, borderRadius: 10, alignItems: 'center' },
  boutonTexte: { color: '#fff', fontWeight: '700' },
});
```

Google Maps accepte environ **10 étapes** par itinéraire : au-delà, prévenir la personne.

## 6. « Me proposer un parcours »

Dans `src/api/patrimoine.ts` :

```ts
export type EtapeProposee = { id: number; nom: string; latitude: number; longitude: number };
export const proposerParcours = (lat: number, lng: number, minutes = 240) =>
  api<{ etapes: EtapeProposee[] }>('/parcours/personnalise', { method: 'POST', body: { latitude: lat, longitude: lng, duration: minutes, maxSites: 5 } });
```

Sur l'écran « Mon parcours », un bouton qui (si la position est connue) appelle `proposerParcours`, puis
`remplacer(data.etapes.map((e) => ({ id_lieu: e.id, nom: e.nom, latitude: e.latitude, longitude: e.longitude })))`.
Demander confirmation avant de remplacer un parcours déjà commencé (`Alert.alert`).

## Vérification

- [ ] Ajouter et retirer depuis la fiche ; le bouton change de texte.
- [ ] Fermer complètement l'application puis la rouvrir : le parcours est toujours là.
- [ ] Réordonner par appui long fonctionne, et l'ordre est gardé.
- [ ] « Démarrer » ouvre Google Maps avec les étapes dans l'ordre.
- [ ] « Me proposer un parcours » remplit la liste (après confirmation).

## Exercice

Afficher le parcours sur la carte : un `Marker` numéroté par étape et une ligne entre les étapes
(`Polyline` de react-native-maps, avec `coordinates={etapes.map(e => ({ latitude: e.latitude, longitude: e.longitude }))}`).
