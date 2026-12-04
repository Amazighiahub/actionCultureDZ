# TP 7 — Se connecter et enregistrer son parcours sur Tala DZ

**Objectif** : la personne se connecte avec son compte Tala DZ ; son parcours est enregistré sur le site et
retrouvé dans « Mes parcours ».

**À lire d'abord** : `API.md`, sections 6 (Connexion) et 7 (Mes parcours).

## Ce que l'on va apprendre

- Ce qu'est une **clé d'accès** (accessToken) et une **clé de renouvellement** (refreshToken), et
  pourquoi on les garde dans un **coffre** (expo-secure-store) et pas dans AsyncStorage.
- **Renouveler la clé** automatiquement quand elle expire, **une seule fois à la fois**.
- Envoyer des données au serveur (`POST`, `PUT`, `DELETE`).

## 1. Le principe de la connexion

1. La personne tape son e-mail et son mot de passe (compte créé **sur le site**).
2. Le serveur répond avec deux clés :
   - `accessToken` : à joindre à chaque demande (`Authorization: Bearer …`). Valable **1 heure** ;
   - `refreshToken` : sert à obtenir de nouvelles clés **sans redemander le mot de passe**.
3. Quand une demande répond **401**, l'application renouvelle les clés et refait la demande une fois.
4. Si le renouvellement échoue, la personne doit se reconnecter.

Ces clés donnent accès au compte : on les garde dans le **coffre chiffré du téléphone**
(expo-secure-store). AsyncStorage n'est pas chiffré.

## 2. Installer expo-secure-store

```bash
npx expo install expo-secure-store
```

## 3. Le coffre des clés

`src/auth/cles.ts` :

```ts
import * as SecureStore from 'expo-secure-store';

export type Cles = { accessToken: string; refreshToken: string };
const CLE = 'taladz-cles';

export async function lireCles(): Promise<Cles | null> {
  const texte = await SecureStore.getItemAsync(CLE);
  return texte ? JSON.parse(texte) : null;
}
export const ecrireCles = (c: Cles) => SecureStore.setItemAsync(CLE, JSON.stringify(c));
export const effacerCles = () => SecureStore.deleteItemAsync(CLE);
```

## 4. Les demandes connectées, avec renouvellement

`src/api/connecte.ts` :

```ts
import { api, ErreurApi } from './client';
import { Cles, effacerCles, ecrireCles, lireCles } from '../auth/cles';

let renouvellementEnCours: Promise<Cles | null> | null = null;

/** Nouvelles clés ; une seule demande de renouvellement à la fois (voir API.md) */
function renouveler(): Promise<Cles | null> {
  if (!renouvellementEnCours) {
    renouvellementEnCours = (async () => {
      const cles = await lireCles();
      if (!cles) return null;
      try {
        const data = await api<Cles>('/users/refresh-token', { method: 'POST', body: { refreshToken: cles.refreshToken } });
        const nouvelles = { accessToken: data.accessToken, refreshToken: data.refreshToken };
        await ecrireCles(nouvelles); // remplacer LES DEUX clés
        return nouvelles;
      } catch {
        await effacerCles();
        return null;
      }
    })().finally(() => { renouvellementEnCours = null; });
  }
  return renouvellementEnCours;
}

export class NonConnecte extends Error {}

/** Comme api(), avec la clé d'accès ; renouvelle et réessaie une fois sur une réponse 401 */
export async function apiConnecte<T>(chemin: string, options: Parameters<typeof api>[1] = {}): Promise<T> {
  const cles = await lireCles();
  if (!cles) throw new NonConnecte('Connectez-vous pour continuer');
  try {
    return await api<T>(chemin, { ...options, token: cles.accessToken });
  } catch (e) {
    if (!(e instanceof ErreurApi) || e.status !== 401) throw e;
    const nouvelles = await renouveler();
    if (!nouvelles) throw new NonConnecte('Votre session a expiré : reconnectez-vous');
    return api<T>(chemin, { ...options, token: nouvelles.accessToken });
  }
}
```

À comprendre :
- `renouvellementEnCours` : si trois écrans reçoivent 401 en même temps, une **seule** demande de
  renouvellement part. Deux renouvellements simultanés avec la même clé feraient fermer la connexion
  par le serveur (protection contre le vol de clé).
- Après un renouvellement, **les deux** clés changent : l'ancien `refreshToken` ne sert plus.

## 5. Connexion et déconnexion

`src/auth/session.ts` :

```ts
import { api } from '../api/client';
import { apiConnecte } from '../api/connecte';
import { effacerCles, ecrireCles, lireCles } from './cles';

type ReponseConnexion = { user: { id_user: number; prenom?: string; nom?: string }; accessToken: string; refreshToken: string };

export async function seConnecter(email: string, motDePasse: string) {
  const data = await api<ReponseConnexion>('/users/login', { method: 'POST', body: { email: email.trim(), password: motDePasse } });
  await ecrireCles({ accessToken: data.accessToken, refreshToken: data.refreshToken });
  return data.user;
}

export async function seDeconnecter() {
  const cles = await lireCles();
  try {
    if (cles) await apiConnecte('/users/logout', { method: 'POST', body: { refreshToken: cles.refreshToken } });
  } catch { /* déconnecté de toute façon sur le téléphone */ }
  await effacerCles();
}
```

## 6. L'écran de connexion

`app/connexion.tsx` : deux champs (`TextInput`), un bouton, et l'affichage de l'erreur reçue.

```tsx
import { useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { seConnecter } from '@/src/auth/session';

export default function Connexion() {
  const [email, setEmail] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);

  async function valider() {
    setErreur(null);
    setEnCours(true);
    try {
      await seConnecter(email, motDePasse);
      router.back();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Connexion impossible');
    } finally {
      setEnCours(false);
    }
  }

  return (
    <View style={styles.page}>
      <Text style={styles.titre}>Connexion à Tala DZ</Text>
      <TextInput style={styles.champ} placeholder="Adresse e-mail" autoCapitalize="none" keyboardType="email-address" autoComplete="email" value={email} onChangeText={setEmail} />
      <TextInput style={styles.champ} placeholder="Mot de passe" secureTextEntry autoComplete="password" value={motDePasse} onChangeText={setMotDePasse} />
      {erreur && <Text style={styles.erreur}>{erreur}</Text>}
      <Pressable style={styles.bouton} onPress={valider} disabled={enCours || !email || !motDePasse}>
        {enCours ? <ActivityIndicator color="#fff" /> : <Text style={styles.boutonTexte}>Se connecter</Text>}
      </Pressable>
      <Pressable onPress={() => Linking.openURL('https://taladz.com/auth')}>
        <Text style={styles.lien}>Pas encore de compte ? Créez-le sur taladz.com</Text>
      </Pressable>
      <Pressable onPress={() => Linking.openURL('https://taladz.com/forgot-password')}>
        <Text style={styles.lien}>Mot de passe oublié</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, padding: 24, justifyContent: 'center', backgroundColor: '#f6f4ec' },
  titre: { fontSize: 24, fontWeight: '700', color: '#3A4224', marginBottom: 24 },
  champ: { backgroundColor: '#fff', borderRadius: 10, padding: 14, marginBottom: 12, fontSize: 16 },
  erreur: { color: '#b3261e', marginBottom: 12 },
  bouton: { backgroundColor: '#3A4224', padding: 16, borderRadius: 10, alignItems: 'center' },
  boutonTexte: { color: '#fff', fontWeight: '700' },
  lien: { color: '#3A4224', textAlign: 'center', marginTop: 16, textDecorationLine: 'underline' },
});
```

Le mot de passe n'est **jamais** gardé ni affiché dans la console (`console.log`).

## 7. Enregistrer le parcours sur Tala DZ

Dans `src/api/parcours.ts` :

```ts
import { apiConnecte } from './connecte';
import type { Etape } from '../stockage/parcours';

export type ParcoursEnLigne = {
  id_parcours: number;
  nom_parcours: string | Record<string, string>;
  Etapes?: { id_parcours_lieu: number; id_lieu: number; ordre: number }[];
};

export const mesParcours = () => apiConnecte<ParcoursEnLigne[]>('/parcours/my/list');

/** Crée le parcours avec toutes ses étapes en une seule demande */
export const enregistrerParcours = (nom: string, etapes: Etape[]) =>
  apiConnecte<ParcoursEnLigne>('/parcours', {
    method: 'POST',
    body: { nom, etapes: etapes.map((e) => ({ id_lieu: e.id_lieu })) },
  });

export const supprimerParcours = (id: number) => apiConnecte(`/parcours/${id}`, { method: 'DELETE' });
```

Sur l'écran « Mon parcours » : un bouton « Enregistrer sur mon compte » qui :
1. demande un nom (`TextInput` dans une fenêtre, ou `Alert.prompt` sur iPhone) ;
2. appelle `enregistrerParcours` ;
3. si l'erreur est `NonConnecte`, ouvre l'écran de connexion (`router.push('/connexion')`) ;
4. affiche « Parcours enregistré » en cas de succès.

Puis un écran « Mes parcours » (liste de `mesParcours()`), avec suppression après confirmation.

`useMutation` de TanStack Query aide pour les envois : `isPending` pour l'attente, `onSuccess` pour
rafraîchir la liste (`queryClient.invalidateQueries({ queryKey: ['mes-parcours'] })`).

## Erreurs à prévoir

| Réponse | Cause probable | Message à montrer |
|---|---|---|
| 401 à la connexion | E-mail ou mot de passe faux | Le message du serveur |
| 403 sur un envoi | E-mail du compte pas encore vérifié | « Vérifiez votre e-mail sur taladz.com » |
| 400 sur un envoi | Une étape n'est plus publiée | Le message du serveur |
| 429 / 423 | Trop d'essais | Le message du serveur ; attendre |

## Vérification

- [ ] Connexion avec un compte de test (fourni par Tala DZ) ; une erreur de mot de passe affiche le
      message du serveur.
- [ ] Fermer et rouvrir l'application : on est toujours connecté.
- [ ] Un parcours enregistré dans l'application apparaît dans « Mes parcours », **et sur le site**
      (taladz.com, avec le même compte).
- [ ] Après plus d'une heure, une action connectée marche encore (renouvellement automatique).
- [ ] La déconnexion efface les clés.

## Exercice

Ajouter un écran « Profil » : prénom de la personne connectée (garder `user` reçu à la connexion) et
bouton « Se déconnecter ».
