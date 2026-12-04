# TP 1 — Comprendre React Native : composants, styles, écrans

**Objectif** : construire les écrans de l'application (encore vides) et naviguer entre eux.

## Ce que l'on va apprendre

- Un **composant** est une fonction qui renvoie ce qu'il faut afficher.
- En React Native, on n'écrit pas de HTML : on utilise des composants comme `View` (une boîte), `Text`
  (du texte), `Image`, `Pressable` (une zone qu'on peut toucher).
- Le **style** s'écrit en JavaScript avec `StyleSheet.create`. La mise en page utilise **flexbox** : par
  défaut, les éléments s'empilent de haut en bas.
- Un **état** (`useState`) est une valeur qui, quand elle change, fait réafficher le composant.
- **expo-router** : chaque fichier du dossier `app/` devient un écran. Le chemin du fichier donne
  l'adresse de l'écran.

## 1. Organiser les dossiers

```
app/
  _layout.tsx            ← cadre général (déjà là)
  (tabs)/
    _layout.tsx          ← les onglets du bas
    index.tsx            ← onglet « Autour de moi »
    carte.tsx            ← onglet « Carte »
    parcours.tsx         ← onglet « Mon parcours »
  site/
    [id].tsx             ← fiche d'un site : /site/719
src/
  api/                   ← tout ce qui parle au serveur (TP 2)
  composants/            ← composants réutilisables
  stockage/              ← ce qui est gardé dans le téléphone (TP 6)
```

Supprimer `app/(tabs)/two.tsx` (fichier d'exemple).

## 2. Les onglets

`app/(tabs)/_layout.tsx` :

```tsx
import { Tabs } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';

export default function OngletsLayout() {
  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: '#3A4224' }}>
      <Tabs.Screen
        name="index"
        options={{ title: 'Autour de moi', tabBarIcon: ({ color }) => <FontAwesome name="location-arrow" size={22} color={color} /> }}
      />
      <Tabs.Screen
        name="carte"
        options={{ title: 'Carte', tabBarIcon: ({ color }) => <FontAwesome name="map" size={22} color={color} /> }}
      />
      <Tabs.Screen
        name="parcours"
        options={{ title: 'Mon parcours', tabBarIcon: ({ color }) => <FontAwesome name="road" size={22} color={color} /> }}
      />
    </Tabs>
  );
}
```

## 3. Un premier composant réutilisable

`src/composants/CarteSite.tsx` : la petite carte qui présentera un site dans une liste.

```tsx
import { Pressable, StyleSheet, Text, View } from 'react-native';

type Props = {
  nom: string;
  sousTitre?: string;
  distanceKm?: number;
  onPress?: () => void;
};

export default function CarteSite({ nom, sousTitre, distanceKm, onPress }: Props) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.carte, pressed && styles.appuyee]} accessibilityRole="button">
      <View style={{ flex: 1 }}>
        <Text style={styles.nom}>{nom}</Text>
        {sousTitre ? <Text style={styles.sousTitre}>{sousTitre}</Text> : null}
      </View>
      {distanceKm !== undefined ? <Text style={styles.distance}>{distanceKm} km</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  carte: { flexDirection: 'row', alignItems: 'center', padding: 14, marginHorizontal: 16, marginVertical: 6, backgroundColor: '#fff', borderRadius: 12, elevation: 2 },
  appuyee: { opacity: 0.7 },
  nom: { fontSize: 16, fontWeight: '600', color: '#2b2a26' },
  sousTitre: { fontSize: 13, color: '#6b6a63', marginTop: 2 },
  distance: { fontSize: 14, fontWeight: '600', color: '#3A4224', marginStart: 12 },
});
```

Remarquer `marginStart` (et non `marginLeft`) : en arabe, l'écran est inversé, et `Start` s'adapte
tout seul (TP 8).

## 4. L'écran « Autour de moi » avec des données d'essai

`app/(tabs)/index.tsx` :

```tsx
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import CarteSite from '@/src/composants/CarteSite';

const ESSAI = [
  { id_lieu: 719, nom: 'Canyon du Ghoufi', commune: 'Ghassira', distance_km: 7.3 },
  { id_lieu: 12, nom: 'Tkout', commune: 'T Kout', distance_km: 9.2 },
];

export default function AutourDeMoi() {
  return (
    <View style={styles.page}>
      <Text style={styles.titre}>Autour de moi</Text>
      <FlatList
        data={ESSAI}
        keyExtractor={(s) => String(s.id_lieu)}
        renderItem={({ item }) => (
          <CarteSite
            nom={item.nom}
            sousTitre={item.commune}
            distanceKm={item.distance_km}
            onPress={() => router.push(`/site/${item.id_lieu}`)}
          />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#f6f4ec' },
  titre: { fontSize: 24, fontWeight: '700', margin: 16, color: '#3A4224' },
});
```

- `FlatList` affiche une liste longue sans ralentir : il ne dessine que ce qui est à l'écran.
- `keyExtractor` donne à chaque ligne un identifiant unique.
- `router.push('/site/719')` ouvre l'écran `app/site/[id].tsx`.

Si `@/src/...` n'est pas reconnu, utiliser un chemin relatif (`../../src/composants/CarteSite`).

## 5. L'écran de fiche (provisoire)

`app/site/[id].tsx` :

```tsx
import { Stack, useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';

export default function FicheSite() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <View style={{ flex: 1, padding: 16 }}>
      <Stack.Screen options={{ title: 'Fiche du site' }} />
      <Text>Site numéro {id}</Text>
    </View>
  );
}
```

`[id]` dans le nom du fichier veut dire « une valeur qui change » : `/site/719` donne `id = "719"`.

## 6. Les deux autres onglets

Créer `app/(tabs)/carte.tsx` et `app/(tabs)/parcours.tsx`, chacun avec un simple texte
(« Carte — TP 5 », « Mon parcours — TP 6 »).

## Vérification

- [ ] Trois onglets en bas, avec leurs icônes.
- [ ] La liste d'essai s'affiche ; toucher un site ouvre sa fiche, avec le bon numéro.
- [ ] Le bouton retour revient à la liste.

## Exercice

Ajouter un compteur avec `useState` sur l'écran « Mon parcours » : un bouton « + » qui augmente un nombre
affiché. Puis le retirer : c'était pour comprendre l'état.

```tsx
const [nombre, setNombre] = useState(0);
// <Pressable onPress={() => setNombre(nombre + 1)}>…
```
