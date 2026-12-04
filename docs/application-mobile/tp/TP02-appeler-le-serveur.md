# TP 2 — Parler au serveur Tala DZ

**Objectif** : afficher de vraies données du site : les types de patrimoine.

## Ce que l'on va apprendre

- **Une demande au serveur** se fait avec `fetch(adresse, options)`. Elle prend du temps : c'est une
  fonction **asynchrone** (`async` / `await`).
- **Le serveur répond en JSON**, toujours sous la forme `{ success, data }` ou `{ success: false, error }`
  (voir `API.md`).
- **Un seul fichier parle au serveur** (`src/api/client.ts`). Si l'adresse ou les en-têtes changent, on ne
  corrige qu'un endroit.
- **TanStack Query** s'occupe du chargement, des erreurs et de la mémoire (cache) : l'écran demande les
  données, la bibliothèque gère le reste.

## 1. Installer TanStack Query

```bash
npm install @tanstack/react-query
```

## 2. Le client du serveur

`src/api/client.ts` :

```ts
const BASE = process.env.EXPO_PUBLIC_API_URL ?? 'https://taladz.com/api/v1';

/** Erreur lisible : message du serveur, code HTTP (0 = pas de réseau) */
export class ErreurApi extends Error {
  constructor(message: string, public status: number, public code?: string) {
    super(message);
  }
}

type Options = {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  token?: string | null;
  langue?: string;
};

export async function api<T>(chemin: string, options: Options = {}): Promise<T> {
  const headers: Record<string, string> = {
    'X-Client': 'taladz-mobile',
    'Accept-Language': options.langue ?? 'fr',
  };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  let reponse: Response;
  try {
    reponse = await fetch(BASE + chemin, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      credentials: 'omit', // jamais de cookies (voir API.md)
    });
  } catch {
    throw new ErreurApi('Pas de connexion Internet', 0);
  }

  const json = await reponse.json().catch(() => null);
  if (!reponse.ok || !json?.success) {
    throw new ErreurApi(json?.error ?? `Erreur du serveur (${reponse.status})`, reponse.status, json?.code);
  }
  return json.data as T;
}
```

À comprendre :
- `try / catch` autour de `fetch` : sans réseau, `fetch` échoue ; on le transforme en message clair.
- `reponse.ok` est faux pour les codes 400 à 599.
- `<T>` : le type des données attendues, donné par l'écran qui appelle.

## 3. Les types et la première fonction

`src/api/patrimoine.ts` :

```ts
import { api } from './client';

export type TypePatrimoine = { value: string; label: string; count: number };

export const lireTypes = () => api<TypePatrimoine[]>('/patrimoine/types');
```

## 4. Brancher TanStack Query

Dans `app/_layout.tsx`, entourer l'application :

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 5 * 60 * 1000, retry: 1 } },
});

// dans le composant : <QueryClientProvider client={queryClient}> … </QueryClientProvider>
```

`staleTime` : pendant 5 minutes, une donnée déjà reçue est réutilisée sans redemander au serveur.

## 5. Afficher les types

Dans `app/(tabs)/index.tsx`, au-dessus de la liste d'essai :

```tsx
import { ActivityIndicator, ScrollView, Text } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { lireTypes } from '@/src/api/patrimoine';

// dans le composant :
const types = useQuery({ queryKey: ['types'], queryFn: lireTypes });

// dans l'affichage :
{types.isLoading && <ActivityIndicator />}
{types.error && <Text style={{ color: '#b3261e', margin: 16 }}>{types.error.message}</Text>}
<ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ paddingHorizontal: 12 }}>
  {(types.data ?? []).map((t) => (
    <Text key={t.value} style={{ margin: 4, padding: 8, backgroundColor: '#e8e4d6', borderRadius: 16 }}>
      {t.label} ({t.count})
    </Text>
  ))}
</ScrollView>
```

`queryKey` est le nom de la donnée dans la mémoire : deux écrans qui demandent `['types']` partagent la
même réponse.

## 6. Essayer sans réseau

Mettre le téléphone en mode avion et relancer l'application : le message « Pas de connexion Internet »
doit s'afficher (pas d'écran blanc, pas de plantage).

## Vérification

- [ ] Les types de patrimoine du vrai site s'affichent, avec leur nombre.
- [ ] Sans réseau, un message clair s'affiche.
- [ ] Aucun `fetch` ailleurs que dans `src/api/client.ts`.

## Exercice

Les noms des types sont techniques (`site_archeologique`). Écrire dans `src/api/patrimoine.ts` une
fonction `libelleType(value: string): string` qui renvoie « Site archéologique », « Monument »,
« Édifice religieux »… et l'utiliser à l'affichage.
