/**
 * Prix pour l'étranger : même calcul que le serveur (backend/tests/unit/paiementEtranger.test.js).
 */
import { describe, expect, it } from 'vitest';
import { montantEtDevise, aPrixEtranger, prixEtrangerMin, type Tarification } from '@/utils/tarifEvenement';

const chantier: Tarification = {
  mode: 'profil',
  profils: [
    { valeur: 'Étudiant', prix: 2000, prix_eur: 20 },
    { valeur: 'Artisan ou professionnel', prix: 5000, prix_eur: 50 },
    { valeur: 'Retraité', prix: 3000 },
    { valeur: 'Autre', prix: '' },
  ],
  partiel_pourcent: 70,
};
const ev = { tarif: 2000, tarification: chantier };

describe('montantEtDevise', () => {
  it('euros pour l’étranger, dinars en Algérie, comme le serveur', () => {
    expect(montantEtDevise(ev, { profil: 'Étudiant', residence: 'algerie' })).toEqual({ montant: 2000, devise: 'DZD' });
    expect(montantEtDevise(ev, { profil: 'Étudiant', residence: 'etranger' })).toEqual({ montant: 20, devise: 'EUR' });
    expect(montantEtDevise(ev, { profil: 'Étudiant', residence: 'etranger', presence: 'Partielle' })).toEqual({ montant: 14, devise: 'EUR' });
    expect(montantEtDevise(ev, { profil: 'Autre', residence: 'etranger' })).toEqual({ montant: 50, devise: 'EUR' });
    expect(montantEtDevise(ev, { profil: 'Retraité', residence: 'etranger' })).toEqual({ montant: null, devise: 'EUR' });
  });

  it('sans prix en euros : dinars ; prix unique : multiplié par le nombre de personnes', () => {
    expect(aPrixEtranger({ mode: 'payant' })).toBe(false);
    expect(montantEtDevise({ tarif: 2000, tarification: { mode: 'payant' } }, { residence: 'etranger' })).toEqual({ montant: 2000, devise: 'DZD' });
    expect(montantEtDevise({ tarif: 2000, tarification: { mode: 'payant', prix_eur: 30 } }, { residence: 'etranger' }, 2)).toEqual({ montant: 60, devise: 'EUR' });
  });
});

describe('corrections de l’analyse (2026-11-30)', () => {
  it('profil gratuit en dinars : gratuit aussi depuis l’étranger', () => {
    const t: Tarification = { mode: 'profil', profils: [{ valeur: 'Étudiant', prix: 0 }, { valeur: 'Professionnel', prix: 5000, prix_eur: 50 }] };
    expect(montantEtDevise({ tarif: 0, tarification: t }, { profil: 'Étudiant', residence: 'etranger' })).toEqual({ montant: 0, devise: 'DZD' });
  });

  it('plus petit prix pour l’étranger (mention « dès … € »)', () => {
    expect(prixEtrangerMin(chantier)).toBe(20);
    expect(prixEtrangerMin({ mode: 'payant', prix_eur: 30 })).toBe(30);
    expect(prixEtrangerMin({ mode: 'payant' })).toBeNull();
  });
});
