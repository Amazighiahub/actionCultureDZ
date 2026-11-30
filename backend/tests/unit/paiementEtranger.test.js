/**
 * Paiement depuis l'étranger : prix en euros fixé par l'organisateur, question « Vous résidez »,
 * montant et devise de l'inscription, moyens de paiement montrés selon la devise.
 */
const {
  lireTarification, montantEtDevise, configAvecProfil, aPrixEtranger
} = require('../../services/evenement/tarification');
const { normaliserMoyens, moyensPour, aUnMoyen } = require('../../services/paiementDirect');

const chantier = () => {
  const r = lireTarification({
    mode: 'profil',
    profils: [
      { valeur: 'Étudiant', prix: 2000, prix_eur: 20 },
      { valeur: 'Artisan ou professionnel', prix: 5000, prix_eur: 50 },
      { valeur: 'Retraité', prix: 3000 },
      { valeur: 'Autre', prix: '' }
    ],
    partiel_pourcent: 70
  });
  return { tarif: r.tarif, tarification: r.tarification };
};

describe('Tarif : prix pour l’étranger', () => {
  it('payant : prix en euros facultatif, gardé ; invalide refusé', () => {
    expect(lireTarification({ mode: 'payant', prix: 2000 }).tarification).toEqual({ mode: 'payant' });
    expect(lireTarification({ mode: 'payant', prix: 2000, prix_eur: '30' }).tarification).toEqual({ mode: 'payant', prix_eur: 30 });
    expect(lireTarification({ mode: 'payant', prix: 2000, prix_eur: -5 })).toHaveProperty('erreur');
    expect(lireTarification({ mode: 'payant', prix: 2000, prix_eur: 'abc' })).toHaveProperty('erreur');
  });

  it('« Vous résidez » posée seulement quand un prix en euros existe', () => {
    expect(configAvecProfil(null, { mode: 'payant' })).toBeNull();
    const config = configAvecProfil(null, { mode: 'payant', prix_eur: 30 });
    expect(config.sections[0].champs.map(c => c.cle)).toEqual(['residence']);
    expect(configAvecProfil(null, chantier().tarification).sections[0].champs.map(c => c.cle)).toEqual(['profil', 'residence']);
    expect(aPrixEtranger(chantier().tarification)).toBe(true);
  });

  it('montant en euros pour l’étranger, en dinars en Algérie (profil, présence partielle, « Autre »)', () => {
    const ev = chantier();
    expect(montantEtDevise(ev, { profil: 'Étudiant', residence: 'algerie' })).toEqual({ montant: 2000, devise: 'DZD' });
    expect(montantEtDevise(ev, { profil: 'Étudiant', residence: 'etranger' })).toEqual({ montant: 20, devise: 'EUR' });
    expect(montantEtDevise(ev, { profil: 'Étudiant', residence: 'etranger', presence: 'Partielle' })).toEqual({ montant: 14, devise: 'EUR' });
    // « Autre » paie au moins le prix professionnel, en euros aussi
    expect(montantEtDevise(ev, { profil: 'Autre', residence: 'etranger' })).toEqual({ montant: 50, devise: 'EUR' });
    // Profil sans prix pour l'étranger : à convenir, en euros
    expect(montantEtDevise(ev, { profil: 'Retraité', residence: 'etranger' })).toEqual({ montant: null, devise: 'EUR' });
  });

  it('sans prix en euros : toujours en dinars, même si la personne dit « à l’étranger »', () => {
    const ev = { tarif: 2000, tarification: { mode: 'payant' } };
    expect(montantEtDevise(ev, { residence: 'etranger' })).toEqual({ montant: 2000, devise: 'DZD' });
    const payant = { tarif: 2000, tarification: { mode: 'payant', prix_eur: 30 } };
    expect(montantEtDevise(payant, { residence: 'etranger', nombre_personnes: 2 })).toEqual({ montant: 60, devise: 'EUR' });
  });
});

describe('Moyens de paiement pour l’étranger', () => {
  it('PayPal limité au vrai site PayPal ; lien de carte en https ; virement en texte', () => {
    const m = normaliserMoyens({ paypal_url: 'https://www.paypal.me/artiste', carte_url: 'https://buy.stripe.com/abc', virement_international: 'Wise : FR76 0000' });
    expect(m).toMatchObject({ paypal_url: 'https://www.paypal.me/artiste', carte_url: 'https://buy.stripe.com/abc', virement_international: 'Wise : FR76 0000' });
    expect(() => normaliserMoyens({ paypal_url: 'https://paypal.me.faux-site.com/x' })).toThrow(/PayPal/);
    expect(() => normaliserMoyens({ carte_url: 'http://paiement.example.com' })).toThrow(/https/);
    expect(() => normaliserMoyens({ carte_url: 'https://taladz-paiement.com/x' })).toThrow(/pas accepté/);
  });

  it('chaque devise ne montre que ses moyens', () => {
    const tous = { titulaire: 'A. Fictif', ccp_numero: '123456', ccp_cle: '12', paypal_url: 'https://paypal.me/x', consignes: 'Merci' };
    expect(moyensPour(tous, 'EUR')).toEqual({ titulaire: 'A. Fictif', paypal_url: 'https://paypal.me/x', consignes: 'Merci' });
    expect(moyensPour(tous, 'DZD')).toEqual({ titulaire: 'A. Fictif', ccp_numero: '123456', ccp_cle: '12', consignes: 'Merci' });
    // Pas de moyen pour l'étranger : rien à montrer (le site invite à contacter l'organisateur)
    expect(moyensPour({ ccp_numero: '123456', ccp_cle: '12' }, 'EUR')).toBeNull();
    expect(aUnMoyen({ paypal_url: 'https://paypal.me/x' }, 'DZD')).toBe(false);
  });
});
