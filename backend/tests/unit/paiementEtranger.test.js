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

describe('Corrections de l’analyse (2026-11-30)', () => {
  it('profil gratuit en dinars : gratuit aussi depuis l’étranger (pas « à convenir en euros »)', () => {
    const r = lireTarification({ mode: 'profil', profils: [{ valeur: 'Étudiant', prix: 0 }, { valeur: 'Professionnel', prix: 5000, prix_eur: 50 }] });
    const ev = { tarif: r.tarif, tarification: r.tarification };
    expect(montantEtDevise(ev, { profil: 'Étudiant', residence: 'etranger' })).toEqual({ montant: 0, devise: 'DZD' });
    expect(montantEtDevise(ev, { profil: 'Professionnel', residence: 'etranger' })).toEqual({ montant: 50, devise: 'EUR' });
  });

  it('les frais d’envoi ne sortent pas avec les coordonnées', () => {
    expect(moyensPour({ ccp_numero: '123456', ccp_cle: '12', envoi_algerie: 500, main_propre: true }, 'DZD')).toEqual({ ccp_numero: '123456', ccp_cle: '12' });
  });

  it('profil changé après « Paiement reçu » : refusé, le montant ne change pas en silence', async () => {
    const EvenementService = require('../../services/evenement/evenementService');
    const s = Object.create(EvenementService.prototype);
    const inscription = { date_paiement: new Date(), reponses_inscription: { profil: 'Étudiant' }, update: jest.fn() };
    s._assertEventOwnerOrAdmin = jest.fn(async () => ({ id_evenement: 2, tarif: 2000, tarification: { mode: 'profil', profils: [{ valeur: 'Étudiant', prix: 2000 }, { valeur: 'Retraité', prix: 3000 }] } }));
    s._optionsProfil = jest.fn(async () => [{ valeur: 'Étudiant' }, { valeur: 'Retraité' }]);
    s._validationError = (m) => Object.assign(new Error(m), { statusCode: 400 });
    s._notFoundError = () => new Error('introuvable');
    s.repository = { getRegistration: jest.fn(async () => inscription) };
    await expect(s.changerProfilParticipant(2, 50, 'Retraité', { id: 37, isAdmin: false })).rejects.toMatchObject({ statusCode: 400 });
    expect(inscription.update).not.toHaveBeenCalled();
  });
});

describe('Résidence : import et correction par l’organisateur', () => {
  it('réponses libres du classeur ramenées à Algérie / étranger', () => {
    const { residenceDe } = require('../../services/evenement/importInscriptions');
    expect(residenceDe('Algérie')).toBe('algerie');
    expect(residenceDe('En Algérie (prix en dinars)')).toBe('algerie');
    expect(residenceDe('Alger')).toBe('algerie');
    expect(residenceDe('الجزائر')).toBe('algerie');
    expect(residenceDe('France')).toBe('etranger');
    expect(residenceDe('À l’étranger')).toBe('etranger');
    expect(residenceDe('Canada (Montréal)')).toBe('etranger');
    expect(residenceDe('')).toBeNull();
  });

  const service = (inscription, tarification) => {
    const EvenementService = require('../../services/evenement/evenementService');
    const s = Object.create(EvenementService.prototype);
    s._assertEventOwnerOrAdmin = jest.fn(async () => ({ id_evenement: 2, tarif: 2000, tarification }));
    s._configInscription = jest.fn(async () => null);
    s._validationError = (m) => Object.assign(new Error(m), { statusCode: 400 });
    s._notFoundError = () => new Error('introuvable');
    s.repository = { getRegistration: jest.fn(async () => inscription) };
    return s;
  };

  it('l’organisateur passe une personne « à l’étranger » : montant en euros recalculé', async () => {
    const inscription = { reponses_inscription: { profil: 'Étudiant' }, update: jest.fn() };
    const s = service(inscription, { mode: 'profil', profils: [{ valeur: 'Étudiant', prix: 2000, prix_eur: 20 }] });
    await s.changerResidenceParticipant(2, 50, 'etranger', { id: 37, isAdmin: false });
    expect(inscription.update).toHaveBeenCalledWith({ reponses_inscription: { profil: 'Étudiant', residence: 'etranger' }, montant_du: 20, devise: 'EUR' });
  });

  it('pas de prix pour l’étranger, valeur hors choix ou déjà payé : refusé', async () => {
    const sansEur = service({ reponses_inscription: {}, update: jest.fn() }, { mode: 'payant' });
    await expect(sansEur.changerResidenceParticipant(2, 50, 'etranger', { id: 37 })).rejects.toMatchObject({ statusCode: 400 });
    const t = { mode: 'payant', prix_eur: 30 };
    await expect(service({ reponses_inscription: {}, update: jest.fn() }, t).changerResidenceParticipant(2, 50, 'mars', { id: 37 })).rejects.toMatchObject({ statusCode: 400 });
    const paye = { date_paiement: new Date(), reponses_inscription: {}, update: jest.fn() };
    await expect(service(paye, t).changerResidenceParticipant(2, 50, 'etranger', { id: 37 })).rejects.toMatchObject({ statusCode: 400 });
    expect(paye.update).not.toHaveBeenCalled();
  });
});

describe('Pays de connexion (liste publique AFRINIC, sans service extérieur)', () => {
  const { paysConnexion } = require('../../utils/paysConnexion');
  it('adresses algériennes (IPv4, IPv4 dans IPv6, IPv6), étrangères, locales ou illisibles', () => {
    expect(paysConnexion('41.96.5.4')).toBe('algerie');
    expect(paysConnexion('::ffff:41.200.1.1')).toBe('algerie');
    expect(paysConnexion('2001:4340:1::5')).toBe('algerie');
    expect(paysConnexion('90.84.1.1')).toBe('etranger');
    expect(paysConnexion('2a01:cb00::1')).toBe('etranger');
    expect(paysConnexion('127.0.0.1')).toBeNull();
    expect(paysConnexion('192.168.1.2')).toBeNull();
    expect(paysConnexion('pas une adresse')).toBeNull();
    expect(paysConnexion(undefined)).toBeNull();
  });
});
