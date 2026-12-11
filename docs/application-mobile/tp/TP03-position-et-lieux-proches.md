# TP 3 — Ma position et ce qui est proche

**Objectif** : l'écran « Autour de moi » affiche les vrais villages et sites proches de la personne.

## Ce que l'on va apprendre

- Demander **l'autorisation** d'utiliser la position, et faire avec un refus.
- Lire la position du téléphone avec **expo-location**.
- Appeler `GET /patrimoine/mobile/nearby` (voir `API.md`, section 1).
- Gérer les **quatre états** d'un écran : chargement, erreur, liste vide, liste remplie.

## 1. Installer expo-location

```bash
npx expo install expo-location
```

Dans `app.json`, dans `"expo"`, expliquer pourquoi on demande la position (texte montré par le téléphone) :

```json
"plugins": [
  ["expo-location", { "locationWhenInUsePermission": "Pour vous montrer les monuments et villages proches de vous." }]
]
```

## 2. Les types et la fonction d'appel

Dans `src/api/patrimoine.ts` :

```ts
export type SiteProche = {
  id_lieu: number; nom: string; type: string; latitude: number; longitude: number;
  distance_km: number; commune: string | null; wilaya: string | null; photo: string | null;
};
export type CommuneProche = {
  id_commune: number; nom: string | null; wilaya: string | null; distance_km: number; nb_sites: number;
};
export type Proches = { sites: SiteProche[]; communes: CommuneProche[]; rayon_km: number };

export function lireProches(lat: number, lng: number, rayonKm: number, langue = 'fr') {
  // Position arrondie à 3 décimales (environ 100 m) : assez précis, et plus respectueux
  const p = (n: number) => n.toFixed(3);
  return api<Proches>(`/patrimoine/mobile/nearby?latitude=${p(lat)}&longitude=${p(lng)}&rayon=${rayonKm}&limite=30`, { langue });
}
```

## 3. Un « hook » pour la position

Un **hook** est une fonction qui commence par `use` et qui peut utiliser l'état React. Celle-ci cache
tout ce qui concerne la position.

`src/position/usePosition.ts` :

```ts
import { useState } from 'react';
import * as Location from 'expo-location';

type Etat =
  | { statut: 'attente' }
  | { statut: 'recherche' }
  | { statut: 'refus' }
  | { statut: 'erreur'; message: string }
  | { statut: 'ok'; lat: number; lng: number };

export function usePosition() {
  const [etat, setEtat] = useState<Etat>({ statut: 'attente' });

  async function demander() {
    setEtat({ statut: 'recherche' });
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setEtat({ statut: 'refus' });
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setEtat({ statut: 'ok', lat: pos.coords.latitude, lng: pos.coords.longitude });
    } catch {
      setEtat({ statut: 'erreur', message: 'Position introuvable : vérifiez que la localisation est activée.' });
    }
  }

  return { etat, demander };
}
```

La position n'est **jamais demandée au démarrage** : seulement quand la personne touche « Autour de
moi ». C'est une règle du projet (voir `README.md`).

## 4. L'écran « Autour de moi »

`app/(tabs)/index.tsx` (remplacer les données d'essai) :

```tsx
import { useState } from 'react';
import { ActivityIndicator, Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { lireProches } from '@/src/api/patrimoine';
import { usePosition } from '@/src/position/usePosition';
import CarteSite from '@/src/composants/CarteSite';

const RAYONS = [10, 20, 50, 100];

export default function AutourDeMoi() {
  const { etat, demander } = usePosition();
  const [rayon, setRayon] = useState(20);
  const position = etat.statut === 'ok' ? etat : null;

  const proches = useQuery({
    queryKey: ['proches', position?.lat.toFixed(3), position?.lng.toFixed(3), rayon],
    queryFn: () => lireProches(position!.lat, position!.lng, rayon),
    enabled: !!position, // pas d'appel tant qu'on n'a pas la position
  });

  if (etat.statut === 'attente') {
    return (
      <View style={styles.centre}>
        <Text style={styles.texte}>Découvrez les monuments et villages autour de vous.</Text>
        <Pressable style={styles.bouton} onPress={demander} accessibilityRole="button">
          <Text style={styles.boutonTexte}>Autour de moi</Text>
        </Pressable>
      </View>
    );
  }
  if (etat.statut === 'recherche') return <ActivityIndicator style={{ marginTop: 40 }} />;
  if (etat.statut === 'refus') {
    return (
      <View style={styles.centre}>
        <Text style={styles.texte}>Sans votre position, choisissez une wilaya (exercice ci-dessous).</Text>
        <Pressable style={styles.bouton} onPress={demander}><Text style={styles.boutonTexte}>Réessayer</Text></Pressable>
      </View>
    );
  }
  if (etat.statut === 'erreur') return <Text style={styles.erreur}>{etat.message}</Text>;

  const sections = [
    { title: 'Villes et villages', data: (proches.data?.communes ?? []).map((c) => ({ cle: `c${c.id_commune}`, nom: c.nom ?? '', sous: `${c.nb_sites} site(s) — ${c.wilaya ?? ''}`, km: c.distance_km })) },
    { title: 'Monuments et sites', data: (proches.data?.sites ?? []).map((s) => ({ cle: `s${s.id_lieu}`, nom: s.nom, sous: s.commune ?? '', km: s.distance_km, id: s.id_lieu })) },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: '#f6f4ec' }}>
      <View style={styles.rayons}>
        {RAYONS.map((r) => (
          <Pressable key={r} onPress={() => setRayon(r)} style={[styles.rayon, r === rayon && styles.rayonActif]}>
            <Text style={r === rayon ? styles.boutonTexte : undefined}>{r} km</Text>
          </Pressable>
        ))}
      </View>
      {proches.isLoading && <ActivityIndicator style={{ marginTop: 20 }} />}
      {proches.error && <Text style={styles.erreur}>{proches.error.message}</Text>}
      {proches.data && proches.data.sites.length === 0 && (
        <Text style={styles.texte}>Rien dans ce rayon : élargissez la recherche.</Text>
      )}
      <SectionList
        sections={sections}
        keyExtractor={(l) => l.cle}
        renderSectionHeader={({ section }) => <Text style={styles.section}>{section.title}</Text>}
        renderItem={({ item }) => (
          <CarteSite
            nom={item.nom}
            sousTitre={item.sous}
            distanceKm={item.km}
            onPress={'id' in item && item.id ? () => router.push(`/site/${item.id}`) : undefined}
          />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  texte: { fontSize: 16, textAlign: 'center', margin: 16, color: '#2b2a26' },
  bouton: { backgroundColor: '#3A4224', paddingVertical: 14, paddingHorizontal: 28, borderRadius: 10 },
  boutonTexte: { color: '#fff', fontWeight: '700' },
  erreur: { color: '#b3261e', margin: 16 },
  rayons: { flexDirection: 'row', justifyContent: 'center', padding: 8 },
  rayon: { paddingVertical: 8, paddingHorizontal: 14, margin: 4, borderRadius: 16, backgroundColor: '#e8e4d6' },
  rayonActif: { backgroundColor: '#3A4224' },
  section: { fontSize: 18, fontWeight: '700', marginHorizontal: 16, marginTop: 16, color: '#3A4224' },
});
```

À comprendre :
- `enabled: !!position` : TanStack Query attend d'avoir la position avant d'appeler le serveur.
- Le `queryKey` contient la position et le rayon : changer de rayon relance la demande, revenir à un
  rayon déjà vu réutilise la réponse en mémoire.
- `SectionList` : une liste avec des titres de section.

## 5. Tester sans être dans les Aurès

Dans Expo Go, on ne peut pas changer sa position facilement. Pour tester, remplacer **provisoirement**
dans `usePosition.ts` la ligne `setEtat({ statut: 'ok', … })` par la position de Ghassira :
`setEtat({ statut: 'ok', lat: 35.0971, lng: 6.2228 })`. **Remettre la vraie position avant d'envoyer
le code.**

## Vérification

- [ ] « Autour de moi » demande l'autorisation, puis affiche villages et sites, triés par distance.
- [ ] À Ghassira : Ghassira, T Kout… en villages ; le canyon du Ghoufi parmi les sites.
- [ ] Changer le rayon recharge la liste.
- [ ] À Ghassira : le Chantier-école de Ghoufi apparaît dans « Événements à venir ».
- [ ] Refus de la position, mode avion, rayon sans résultat : chacun a son message, pas de plantage.

## Exercice 1 — Services et événements proches

La même réponse contient aussi `services` et `evenements` (section « Sites proches » de `API.md`).
Ajouter deux sections à la `SectionList` : **Services** (nom, type, distance, bouton « Appeler » avec
`Linking.openURL('tel:' + telephone)` quand il y a un téléphone) et **Événements à venir** (nom, date
avec `Intl.DateTimeFormat`, lieu, distance). Une section vide n'est pas affichée. Un toucher sur un
événement ouvre `https://taladz.com/evenements/{id_evenement}` dans le navigateur, en attendant un écran.

## Exercice 2

Quand la personne refuse la position, proposer une liste de wilayas. Au choix d'une wilaya, appeler
`GET /patrimoine/mobile/offline/{id_wilaya}` (section 4 de `API.md`) et afficher ses sites.
Pour commencer, une liste de quelques wilayas écrites dans le code suffit (5 = Batna, 16 = Alger…).
