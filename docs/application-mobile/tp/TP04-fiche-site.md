# TP 4 — La fiche d'un site

**Objectif** : la fiche montre les photos, les textes et la position du site, et propose « Y aller ».

## Ce que l'on va apprendre

- Lire un paramètre d'adresse (`/site/719`) et charger la fiche correspondante.
- Afficher des photos qui viennent d'Internet avec **expo-image** (rapide, avec mémoire).
- Afficher un texte qui peut être vide, sans laisser de trou.
- Ouvrir une autre application (Google Maps) avec **Linking**.

## 1. Installer expo-image

```bash
npx expo install expo-image
```

## 2. Le type et la fonction

Dans `src/api/patrimoine.ts` (seulement les champs utilisés ; voir `API.md`, section 2) :

```ts
export type Media = { id: number; type: string; url: string; credit?: string | null; licence?: string | null };
export type FicheSite = {
  id_lieu: number;
  nom: string;
  typePatrimoine: string;
  latitude: string;
  longitude: string;
  adresse: string | null;
  DetailLieu?: { description?: string | null; histoire?: string | null; horaires?: string | null } | null;
  medias?: Media[];
  commune?: { commune_name_ascii: string; nom: string } | null;
  wilaya?: { wilaya_name_ascii: string; nom: string } | null;
};

export const lireFiche = (id: string | number, langue = 'fr') => api<FicheSite>(`/patrimoine/${id}`, { langue });
```

Remarque : `latitude` et `longitude` arrivent ici en texte (`"35.04915300"`). Utiliser `Number(…)`
avant de calculer.

## 3. Nettoyer un texte

Les textes du site peuvent contenir un peu de HTML (`<p>`, `<br>`). Pour ce TP, on l'enlève.

`src/outils/texte.ts` :

```ts
export function texteSimple(html?: string | null): string {
  return (html ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .trim();
}
```

## 4. L'écran de la fiche

`app/site/[id].tsx` :

```tsx
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { lireFiche } from '@/src/api/patrimoine';
import { texteSimple } from '@/src/outils/texte';

export default function FicheSite() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const fiche = useQuery({ queryKey: ['fiche', id], queryFn: () => lireFiche(id) });

  if (fiche.isLoading) return <ActivityIndicator style={{ marginTop: 40 }} />;
  if (fiche.error || !fiche.data) return <Text style={styles.erreur}>{fiche.error?.message ?? 'Site introuvable'}</Text>;

  const s = fiche.data;
  const photos = (s.medias ?? []).filter((m) => m.type === 'image');
  const description = texteSimple(s.DetailLieu?.description);
  const histoire = texteSimple(s.DetailLieu?.histoire);

  function yAller() {
    const url = `https://www.google.com/maps/dir/?api=1&destination=${Number(s.latitude)},${Number(s.longitude)}`;
    Linking.openURL(url);
  }

  return (
    <ScrollView style={{ backgroundColor: '#f6f4ec' }}>
      <Stack.Screen options={{ title: s.nom }} />
      {photos.length > 0 && (
        <ScrollView horizontal pagingEnabled>
          {photos.map((p) => (
            <View key={p.id}>
              <Image source={{ uri: p.url }} style={styles.photo} contentFit="cover" accessibilityLabel={s.nom} />
              {p.credit ? <Text style={styles.credit}>{p.credit}</Text> : null}
            </View>
          ))}
        </ScrollView>
      )}
      <View style={{ padding: 16 }}>
        <Text style={styles.titre}>{s.nom}</Text>
        <Text style={styles.lieu}>{[s.commune?.commune_name_ascii, s.wilaya?.wilaya_name_ascii].filter(Boolean).join(', ')}</Text>

        <Pressable style={styles.bouton} onPress={yAller} accessibilityRole="button">
          <Text style={styles.boutonTexte}>Y aller</Text>
        </Pressable>

        {description ? <><Text style={styles.section}>Présentation</Text><Text style={styles.texte}>{description}</Text></> : null}
        {histoire ? <><Text style={styles.section}>Histoire</Text><Text style={styles.texte}>{histoire}</Text></> : null}
        {!description && !histoire && (
          <Text style={styles.vide}>Pas encore de texte pour ce site. Il peut être complété sur taladz.com.</Text>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  photo: { width: 400, height: 260, backgroundColor: '#ddd' },
  credit: { fontSize: 11, color: '#6b6a63', paddingHorizontal: 8, paddingVertical: 4 },
  titre: { fontSize: 24, fontWeight: '700', color: '#3A4224' },
  lieu: { fontSize: 14, color: '#6b6a63', marginTop: 4 },
  section: { fontSize: 18, fontWeight: '700', marginTop: 20, marginBottom: 6, color: '#3A4224' },
  texte: { fontSize: 15, lineHeight: 22, color: '#2b2a26' },
  vide: { fontStyle: 'italic', color: '#6b6a63', marginTop: 20 },
  bouton: { backgroundColor: '#3A4224', padding: 14, borderRadius: 10, alignItems: 'center', marginTop: 16 },
  boutonTexte: { color: '#fff', fontWeight: '700' },
  erreur: { color: '#b3261e', margin: 16 },
});
```

- **Le crédit sous chaque photo est obligatoire** : beaucoup de photos viennent de Wikimedia Commons, et
  leur licence demande de citer l'auteur.
- La largeur `400` est provisoire : à l'exercice, utiliser la vraie largeur de l'écran.

## Vérification

- [ ] Toucher un site dans « Autour de moi » ouvre sa fiche, avec son nom en titre.
- [ ] Les photos défilent, avec leur crédit.
- [ ] Une fiche sans texte affiche la phrase prévue, pas un grand vide.
- [ ] « Y aller » ouvre Google Maps sur le site.

## Exercice

1. Remplacer la largeur fixe des photos par la largeur de l'écran (`useWindowDimensions()`).
2. Afficher les horaires (`DetailLieu.horaires`) s'ils existent.
3. Afficher les points de visite (`SousLieux`) sous forme de liste ; toucher un point ouvre sa fiche.
