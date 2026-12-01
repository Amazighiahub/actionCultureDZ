/**
 * Fiches de lieux vides cachées à Google (décision de la responsable, 2026-12-01) : ni texte, ni photo,
 * ni paragraphe d'article → noindex ; dès qu'on ajoute l'un des trois, la fiche redevient visible.
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ficheLieuRemplie } from '@/utils/ficheLieuRemplie';

describe('Fiche de lieu vide', () => {
  test('rien : vide', () => {
    expect(ficheLieuRemplie({ DetailLieu: null, medias: [] })).toBe(false);
    expect(ficheLieuRemplie({ DetailLieu: { description: { fr: '', ar: '  ' }, horaires: { fr: '9h-17h' } }, medias: [{ type: 'audio', url: 'x' }] })).toBe(false);
    // Fiche importée : seulement la source dans les références → toujours vide
    expect(ficheLieuRemplie({ DetailLieu: { referencesHistoriques: 'Position et nom : © contributeurs OpenStreetMap (openstreetmap.org/copyright), via GeoAlgeria.' } })).toBe(false);
  });
  test('un texte dans une langue, une photo ou un article : remplie', () => {
    expect(ficheLieuRemplie({ DetailLieu: { histoire: { ar: 'تاريخ' } } })).toBe(true);
    expect(ficheLieuRemplie({ DetailLieu: { description: 'Texte simple' } })).toBe(true);
    expect(ficheLieuRemplie({ medias: [{ type: 'image', url: 'https://res.cloudinary.com/x.jpg' }] })).toBe(true);
    expect(ficheLieuRemplie({ DetailLieu: null }, 2)).toBe(true);
  });
  test('pas encore chargée : rien n’est caché', () => {
    expect(ficheLieuRemplie(null)).toBe(true);
  });
  test('la page du lieu applique la règle', () => {
    const src = readFileSync(join(__dirname, '../pages/PatrimoineDetail.tsx'), 'utf8');
    expect(src).toMatch(/noindex=\{!ficheLieuRemplie\(/);
  });
});
