# TP 9 — Tests, vérification automatique et version de test

**Objectif** : le code est vérifié automatiquement à chaque envoi, et une version Android de test peut
être installée par quelques personnes.

## Partie A — Les tests

### Ce que l'on va apprendre

- Un **test** est un petit programme qui vérifie que le code fait ce qu'on attend. Il évite de casser
  sans le voir ce qui marchait.
- On teste d'abord les **fonctions simples** (distance, texte), puis les **écrans** (avec Testing
  Library).

### 1. Installer

```bash
npx expo install jest-expo jest @types/jest --dev
npm install --save-dev @testing-library/react-native
```

Dans `package.json` :

```json
"scripts": { "test": "jest" },
"jest": { "preset": "jest-expo" }
```

### 2. Tester une fonction

`src/outils/distance.test.ts` :

```ts
import { distanceKm, distanceTotale } from './distance';

test('distance entre Ghassira et le canyon du Ghoufi : environ 7 km', () => {
  const d = distanceKm({ latitude: 35.0971, longitude: 6.2228 }, { latitude: 35.0492, longitude: 6.1673 });
  expect(d).toBeGreaterThan(6.5);
  expect(d).toBeLessThan(8);
});

test('parcours d’une seule étape : 0 km', () => {
  expect(distanceTotale([{ latitude: 35, longitude: 6 }])).toBe(0);
});
```

Lancer : `npm test`.

### 3. Tester le client du serveur sans appeler le vrai serveur

`src/api/client.test.ts` : on **remplace** `fetch` par une fausse version.

```ts
import { api, ErreurApi } from './client';

afterEach(() => jest.restoreAllMocks());

test('renvoie data quand le serveur répond success', async () => {
  jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ success: true, data: [1, 2] }) } as Response);
  await expect(api<number[]>('/x')).resolves.toEqual([1, 2]);
});

test('envoie toujours X-Client et jamais de cookies', async () => {
  const faux = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ success: true, data: null }) } as Response);
  await api('/x');
  const [, options] = faux.mock.calls[0];
  expect((options as RequestInit).credentials).toBe('omit');
  expect((options as RequestInit).headers).toMatchObject({ 'X-Client': 'taladz-mobile' });
});

test('message du serveur en cas d’erreur', async () => {
  jest.spyOn(global, 'fetch').mockResolvedValue({ ok: false, status: 400, json: async () => ({ success: false, error: 'Rayon invalide' }) } as Response);
  await expect(api('/x')).rejects.toEqual(expect.objectContaining({ message: 'Rayon invalide', status: 400 }));
});

test('sans réseau : message clair', async () => {
  jest.spyOn(global, 'fetch').mockRejectedValue(new TypeError('Network request failed'));
  await expect(api('/x')).rejects.toBeInstanceOf(ErreurApi);
});
```

### 4. Tester un composant

`src/composants/CarteSite.test.tsx` :

```tsx
import { fireEvent, render, screen } from '@testing-library/react-native';
import CarteSite from './CarteSite';

test('affiche le nom et la distance, et réagit au toucher', () => {
  const toucher = jest.fn();
  render(<CarteSite nom="Canyon du Ghoufi" distanceKm={7.3} onPress={toucher} />);
  expect(screen.getByText('Canyon du Ghoufi')).toBeTruthy();
  expect(screen.getByText('7.3 km')).toBeTruthy();
  fireEvent.press(screen.getByText('Canyon du Ghoufi'));
  expect(toucher).toHaveBeenCalled();
});
```

**Règle à partir de maintenant** : chaque nouvelle fonction ou correction arrive avec son test.

## Partie B — Vérification automatique sur GitHub

`.github/workflows/verification.yml` :

```yaml
name: Vérification
on: [push, pull_request]
jobs:
  verifier:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm
      - run: npm ci
      - run: npx tsc --noEmit
      - run: npx eslint .
      - run: npm test -- --ci
```

Chaque pull request affiche alors une coche verte (tout passe) ou une croix rouge (à corriger avant la
relecture). Si `npx eslint .` n'est pas configuré : `npx expo lint`.

## Partie C — Version de test Android

Ces étapes se font **avec Tala DZ** : les comptes (Expo, Google Play) sont au nom de Tala DZ.

### 1. Préparer `app.json`

- `name` : « Patrimoine Tala DZ » ; `slug` : `taladz-mobile`.
- `android.package` : `com.taladz.patrimoine` (définitif : ne plus le changer ensuite).
- `icon` et `splash` : fournis par Tala DZ.
- La clé Google Maps est ajoutée par Tala DZ (jamais écrite dans le dépôt).

### 2. Fabriquer la version de test

```bash
npm install --global eas-cli
eas login          # compte Expo de Tala DZ
eas build:configure
eas build --platform android --profile preview
```

Le profil `preview` fabrique un fichier `.apk` installable directement. À la fin, EAS donne un lien :
l'ouvrir sur un téléphone Android pour installer l'application.

### 3. Suivre les plantages (Sentry)

```bash
npx expo install @sentry/react-native
```

Suivre l'assistant de Sentry pour Expo. La clé Sentry (« DSN ») est fournie par Tala DZ. Ne jamais
envoyer à Sentry la position exacte ni l'e-mail de la personne.

### 4. Page de confidentialité

Les stores exigent une page qui explique ce que fait l'application de la position. Tala DZ la publie sur
taladz.com. L'application y renvoie depuis l'écran « Profil ».

## Vérification finale

- [ ] `npm test`, `npx tsc --noEmit` et la vérification GitHub passent.
- [ ] Le fichier `.apk` s'installe et fonctionne sur un téléphone qui n'a pas Expo Go.
- [ ] Un plantage volontaire (bouton de test, retiré ensuite) apparaît dans Sentry.
- [ ] Le lien vers la page de confidentialité marche.

## Et après

- Publication en **test fermé** sur Google Play (avec Tala DZ), puis en public.
- Version iPhone avec `eas build --platform ios` (compte Apple de Tala DZ).
- Corrections rapides sans repasser par les stores : `eas update`.
