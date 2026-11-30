/**
 * Prix pour l'étranger : même calcul que le serveur (backend/tests/unit/paiementEtranger.test.js).
 */
import { describe, expect, it } from 'vitest';
import { montantEtDevise, aPrixEtranger, type Tarification } from '@/utils/tarifEvenement';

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
