/**
 * Anti-retour (2026-12-01, optimisation) : la fiche d'un lieu déjà vue s'affiche tout de suite depuis la
 * mémoire (retour en arrière), puis est rechargée en arrière-plan ; avant, elle repassait par l'attente.
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

const src = readFileSync(join(__dirname, '../pages/PatrimoineDetail.tsx'), 'utf8');

describe('Fiche lieu en mémoire', () => {
  test('lue en mémoire avant le chargement, mise à jour après chaque réponse', () => {
    expect(src).toMatch(/getQueryData<SitePatrimoineDetail>\(cle\)/);
    expect(src).toMatch(/queryClient\.setQueryData\(cle, frais\)/);
    // Toujours rechargée : une modification récente apparaît
    expect(src).toMatch(/await patrimoineService\.getSiteDetail\(idFromSlug\(id\) \?\? 0\)/);
    // Clé par langue : la fiche d'une langue ne s'affiche pas dans une autre
    expect(src).toMatch(/\['patrimoine', 'fiche', idFromSlug\(id\) \?\? 0, i18n\.language \|\| 'fr'\]/);
  });
});
