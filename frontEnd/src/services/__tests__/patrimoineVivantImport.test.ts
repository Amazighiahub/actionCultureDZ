/**
 * Import d'un fichier de fiches « Patrimoine vivant » (2026-12-05). Anti-retour : format accepté (objet
 * { fiches } ou tableau, marque BOM), refus clairs, et jamais de statut importé (une fiche importée reste
 * un brouillon).
 */
import { describe, expect, test } from 'vitest';
import { IMPORT_MAX_FICHES, lireFichierImport, nomImport } from '../patrimoineVivant.service';

describe('lireFichierImport', () => {
  test('objet { fiches } ou tableau, avec ou sans BOM', () => {
    expect(lireFichierImport('{"fiches":[{"nom":{"fr":"Couscous"}}]}').fiches).toHaveLength(1);
    expect(lireFichierImport('﻿[{"nom":"Raï"}]').fiches).toHaveLength(1);
  });
  test('le statut et la validation ne sont jamais importés', () => {
    const { fiches } = lireFichierImport('[{"nom":{"fr":"X"},"statut":"publie","id_element":3,"valide_le":"2026-01-01"}]');
    expect(fiches[0]).toEqual({ nom: { fr: 'X' } });
  });
  test('refus : pas du JSON, vide, trop de fiches, fiche sans nom', () => {
    expect(lireFichierImport('bonjour').erreur).toBe('json');
    expect(lireFichierImport('{"fiches":[]}').erreur).toBe('vide');
    expect(lireFichierImport(JSON.stringify(Array.from({ length: IMPORT_MAX_FICHES + 1 }, () => ({ nom: 'a' })))).erreur).toBe('trop');
    expect(lireFichierImport('[{"nom":{"fr":"  "}}]').erreur).toBe('nom');
    expect(lireFichierImport('[{"nom":"A"}, 3]').erreur).toBe('nom');
  });
  test('nomImport : français, sinon arabe', () => {
    expect(nomImport({ nom: { ar: 'الكسكس' } })).toBe('الكسكس');
    expect(nomImport({ nom: { fr: ' Couscous ', ar: 'الكسكس' } })).toBe('Couscous');
  });
});
