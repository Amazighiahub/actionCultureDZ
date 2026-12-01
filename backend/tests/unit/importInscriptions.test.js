/**
 * Import d'une liste d'inscriptions (Excel d'un formulaire en ligne) dans un chantier-école :
 * colonnes reconnues par leur titre, profil inconnu choisi par l'organisateur, email corrigé, doublons,
 * comptes créés « en attente » avec invitation, personnes déjà inscrites laissées telles quelles.
 * Personnes fictives.
 */
const ExcelJS = require('exceljs');
const { ImportInscriptions, lireEmail, lireDate } = require('../../services/evenement/importInscriptions');

const L = (fr) => ({ fr });
const opts = (...v) => v.map(x => ({ valeur: x, label: L(x) }));
const CONFIG = {
  remplace_formulaire_base: true,
  sections: [{ champs: [
    { cle: 'tel', type: 'tel', requis: true, label: L('Téléphone / WhatsApp') },
    { cle: 'age', type: 'nombre', min: 10, max: 99, label: L('Âge') },
    { cle: 'ville', type: 'texte', requis: true, label: L('Ville ou wilaya') },
    { cle: 'profil', type: 'choix', requis: true, label: L('Vous êtes'), options: opts('Artisan ou professionnel', 'Étudiant', 'Retraité', 'Bénévole (préparation des repas)') },
    { cle: 'interets', type: 'choix_multiple', label: L('Ce qui vous intéresse'), options: opts('Pierre', 'Mortier et enduit', 'Toiture') },
    { cle: 'presence', type: 'choix', requis: true, label: L('Présence'), options: opts('Toute la durée', 'Partielle') },
    { cle: 'jours', type: 'nombre', requis: true, min: 1, max: 12, condition: { cle: 'presence', valeur: 'Partielle' }, label: L('Combien de jours ?') },
    { cle: 'competences', type: 'choix_multiple', label: L('Compétences'), options: opts('Plans et dessin', 'Préparation des repas (bénévole)') },
    { cle: 'frais', type: 'accord', requis: true, label: L('Frais') }
  ] }]
};

async function classeur(lignes) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Inscriptions');
  ws.addRow(['Date d’inscription', 'Nom et prénom', 'Âge', 'Téléphone / WhatsApp', 'E-mail', 'Ville ou wilaya', 'Profil',
    'Centres d’intérêt', 'Présence', 'Nombre de jours', 'Compétences', 'Frais acceptés']);
  for (const l of lignes) ws.addRow(l);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const LIGNES = [
  ['16/10/2026 18:01:25', 'Amrani Lydia', '25', '0550 00 00 01', 'lydia.amrani@exemple.dz', 'Alger', 'Étudiant', 'Pierre, Mortier et enduit, Toiture', 'Toute la durée', '12', 'Plans et dessin, Préparation des repas (bénévole)', 'Oui'],
  ['17/10/2026 01:28:55', 'Bensaid', '31', '0550 00 00 02', 'Karim.Bensaid@Exemple.dz', 'Blida', 'Amateur du patrimoine', 'Pierre', 'Toute la durée', '12', '', 'Oui'],
  ['20/10/2026 11:47:38', 'Yanis Ait Ali', '', '0550 00 00 03', 'test.fictif@gmail.coml.com', 'Batna', 'Amateur du patrimoine', '', 'Toute la durée', '12', '', 'Oui'],
  ['21/10/2026 00:20:38', 'Nadia Ferhat', '60', '0550 00 00 04', 'nadia.ferhat@exemple.dz', 'Batna', 'Retraité', '', 'Partielle', '2', '', 'Oui'],
  ['21/10/2026 01:00:00', 'Doublon', '30', '0550 00 00 05', 'lydia.amrani@exemple.dz', 'Alger', 'Étudiant', '', 'Toute la durée', '12', '', 'Oui'],
  ['22/10/2026 10:00:00', 'Sans email', '30', '0550 00 00 06', 'pas-un-email', 'Alger', 'Étudiant', '', 'Toute la durée', '12', '', 'Oui']
];

const modeles = ({ existants = [], dejaInscrits = [] } = {}) => {
  const crees = [];
  const inscriptions = [];
  return {
    crees, inscriptions,
    Evenement: { findAll: jest.fn().mockResolvedValue([{ id_evenement: 2 }]), findByPk: jest.fn().mockResolvedValue({
      id_evenement: 2, id_user: 37, nom_evenement: { fr: 'Chantier-école' }, tarif: 2000,
      tarification: { mode: 'profil', profils: [{ valeur: 'Étudiant', prix: 2000 }, { valeur: 'Retraité', prix: 3000 }], partiel_pourcent: 70 },
      TypeEvenement: { config_inscription: CONFIG }
    }) },
    TypeEvenement: {},
    User: {
      findAll: jest.fn().mockResolvedValue(existants),
      findOne: jest.fn(async ({ where }) => existants.find(u => u.email === where.email) || null),
      create: jest.fn(async (data, options) => { crees.push({ data, options }); return { id_user: 100 + crees.length, ...data }; })
    },
    EvenementUser: {
      findAll: jest.fn().mockResolvedValue(dejaInscrits.map(id_user => ({ id_user }))),
      count: jest.fn().mockResolvedValue(0),
      findOrCreate: jest.fn(async ({ where, defaults }) => { inscriptions.push({ ...where, ...defaults }); return [{}, true]; })
    },
    EmailVerification: { createVerificationToken: jest.fn().mockResolvedValue({ token: 'jeton' }), lienActif: jest.fn().mockResolvedValue(null) }
  };
};
const ORGANISATEUR = { id_user: 37, isAdmin: false };

describe('Lecture des cellules', () => {
  it('email : minuscules, faute « gmail.coml.com » corrigée, email faux repéré', () => {
    expect(lireEmail(' Karim.Bensaid@Exemple.dz ')).toMatchObject({ email: 'karim.bensaid@exemple.dz', valide: true, corrige: null });
    expect(lireEmail('test.fictif@gmail.coml.com')).toMatchObject({ email: 'test.fictif@gmail.com', valide: true });
    expect(lireEmail('pas-un-email').valide).toBe(false);
  });
  it('date du formulaire, à l’heure d’Algérie', () => {
    expect(lireDate('16/10/2026 18:01:25').toISOString()).toBe('2026-10-16T17:01:25.000Z');
  });
});

describe('Aperçu', () => {
  it('réponses reprises, « Amateur du patrimoine » à choisir, doublon et email faux signalés', async () => {
    const svc = new ImportInscriptions(modeles());
    const { lignes, profils } = await svc.apercu(await classeur(LIGNES), 2, ORGANISATEUR);
    const [lydia, karim, yanis, nadia, doublon, faux] = lignes;
    expect(profils.map(p => p.valeur)).toEqual(['Artisan ou professionnel', 'Étudiant', 'Retraité', 'Bénévole (préparation des repas)']);
    expect(lydia).toMatchObject({ action: 'inviter', nom: 'Amrani Lydia', montant: 2000,
      reponses: { tel: '0550 00 00 01', age: 25, ville: 'Alger', profil: 'Étudiant', interets: ['Pierre', 'Mortier et enduit', 'Toiture'],
        presence: 'Toute la durée', competences: ['Plans et dessin', 'Préparation des repas (bénévole)'], frais: 'Oui' } });
    expect(karim.reponses).not.toHaveProperty('profil');
    expect(karim).toMatchObject({ profil_inconnu: 'Amateur du patrimoine', montant: null });
    expect(karim.remarques).toEqual(['« Amateur du patrimoine » n\'est pas un profil : choisissez le sien']);
    expect(lydia.profil_inconnu).toBeNull();
    expect(yanis).toMatchObject({ action: 'inviter', email: 'test.fictif@gmail.com' });
    expect(yanis.remarques[0]).toMatch(/Email corrigé/);
    expect(nadia).toMatchObject({ reponses: { presence: 'Partielle', jours: 2 }, montant: 2100 });
    expect(doublon.action).toBe('doublon');
    expect(faux.action).toBe('invalide');
  });

  it('profil choisi dans l’aperçu : réponse et prix de ce profil', async () => {
    const svc = new ImportInscriptions(modeles());
    const { lignes } = await svc.apercu(await classeur(LIGNES), 2, ORGANISATEUR, { profils: { 3: 'Retraité' } });
    expect(lignes[1]).toMatchObject({ reponses: { profil: 'Retraité' }, montant: 3000, profil_inconnu: 'Amateur du patrimoine' });
    expect(lignes[1].remarques).toEqual(['Profil « Amateur du patrimoine » → Retraité']);
  });

  it("compte existant : même action qu'une adresse inconnue (l'aperçu ne révèle pas les comptes) ; déjà inscrit : laissé tel quel", async () => {
    const svc = new ImportInscriptions(modeles({
      existants: [{ id_user: 9, email: 'lydia.amrani@exemple.dz' }, { id_user: 10, email: 'nadia.ferhat@exemple.dz' }], dejaInscrits: [10]
    }));
    const { lignes } = await svc.apercu(await classeur(LIGNES), 2, ORGANISATEUR);
    expect(lignes[0].action).toBe('inviter');
    expect(lignes[3].action).toBe('deja_inscrit');
  });

  it('seul l’organisateur (ou l’administration) peut importer', async () => {
    const svc = new ImportInscriptions(modeles());
    await expect(svc.apercu(await classeur(LIGNES), 2, { id_user: 12, isAdmin: false })).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('Import', () => {
  it('lignes cochées : comptes visiteurs créés sans conditions acceptées ni profil public, invitations à confirmer, liens de 8 jours', async () => {
    const m = modeles();
    const emailService = { sendInvitationInscription: jest.fn().mockResolvedValue({ success: true }) };
    const svc = new ImportInscriptions(m, { emailService, logger: { error: jest.fn() } });
    const bilan = await svc.importer(await classeur(LIGNES), 2, ORGANISATEUR, { lignes: [2, 3, 4, 6, 7], profils: { 3: 'Étudiant', 4: 'Retraité' } });
    expect(bilan).toEqual({ inscrits: 3, invitations: 3, erreurs: [] });
    expect(m.crees[0].data).toMatchObject({ email: 'lydia.amrani@exemple.dz', id_type_user: 1, statut: 'actif', email_verifie: false, accepte_conditions: false, profil_public: false, nom: { fr: 'Amrani Lydia' } });
    expect(m.crees[0].options).toEqual({ hooks: false });
    // Optimisation (2026-12-01) : mot de passe aléatoire chiffré une seule fois par import (bcrypt est lent)
    const mdps = m.crees.map((c) => c.data.password);
    expect(mdps.length).toBeGreaterThan(1);
    expect(new Set(mdps).size).toBe(1);
    expect(mdps[0]).toMatch(/^\$2[aby]\$10\$/);
    expect(m.inscriptions[0]).toMatchObject({ id_evenement: 2, statut_participation: 'invitation', montant_du: 2000 });
    expect(m.EmailVerification.createVerificationToken).toHaveBeenCalledWith(101, 'password_reset', { invitation: true }, null, 192);
    expect(emailService.sendInvitationInscription).toHaveBeenCalledTimes(3);
  });

  it("compte existant : pas d'inscription d'office, une demande de confirmation lui est envoyée", async () => {
    const m = modeles({ existants: [{ id_user: 9, email: 'lydia.amrani@exemple.dz', email_verifie: true, accepte_conditions: true }] });
    const emailService = {
      sendInvitationInscription: jest.fn().mockResolvedValue({ success: true }),
      sendDemandeConfirmationInscription: jest.fn().mockResolvedValue({ success: true })
    };
    const svc = new ImportInscriptions(m, { emailService, logger: { error: jest.fn() } });
    const bilan = await svc.importer(await classeur(LIGNES), 2, ORGANISATEUR, { lignes: [2] });
    expect(bilan).toMatchObject({ inscrits: 1, invitations: 1 });
    expect(bilan.comptes_crees).toBeUndefined();
    expect(m.inscriptions[0]).toMatchObject({ id_user: 9, statut_participation: 'invitation' });
    expect(emailService.sendDemandeConfirmationInscription).toHaveBeenCalledTimes(1);
    expect(emailService.sendInvitationInscription).not.toHaveBeenCalled();
  });

  it('profil pas encore choisi : la personne n’est pas inscrite, c’est signalé', async () => {
    const m = modeles();
    const bilan = await new ImportInscriptions(m).importer(await classeur(LIGNES), 2, ORGANISATEUR, { lignes: [2, 3], inviter: false });
    expect(bilan.inscrits).toBe(1);
    expect(bilan.erreurs).toEqual(['Ligne 3 (Bensaid) : profil à choisir, non inscrite']);
    expect(m.crees.map(c => c.data.email)).toEqual(['lydia.amrani@exemple.dz']);
  });
});

describe('Renvoi de l’invitation', () => {
  const avec = (user, inscrit = true) => {
    const m = modeles();
    m.EvenementUser.findOne = jest.fn().mockResolvedValue(inscrit ? { id_user: user.id_user } : null);
    m.User.findByPk = jest.fn().mockResolvedValue(user);
    return m;
  };
  const emailService = () => ({ sendInvitationInscription: jest.fn().mockResolvedValue({ success: true }) });

  it('compte sans mot de passe choisi : nouveau lien de 8 jours envoyé', async () => {
    const m = avec({ id_user: 101, email: 'lydia.amrani@exemple.dz', email_verifie: false });
    const mail = emailService();
    await expect(new ImportInscriptions(m, { emailService: mail }).renvoyerInvitation(2, 101, ORGANISATEUR)).resolves.toEqual({ email: 'lydia.amrani@exemple.dz' });
    expect(m.EmailVerification.createVerificationToken).toHaveBeenCalledWith(101, 'password_reset', { invitation: true }, null, 192);
    expect(mail.sendInvitationInscription).toHaveBeenCalledTimes(1);
  });

  it('mot de passe déjà choisi, personne non inscrite ou autre organisateur : refusé, rien envoyé', async () => {
    const mail = emailService();
    await expect(new ImportInscriptions(avec({ id_user: 101, email_verifie: true, accepte_conditions: true }), { emailService: mail }).renvoyerInvitation(2, 101, ORGANISATEUR))
      .rejects.toMatchObject({ statusCode: 400 });
    await expect(new ImportInscriptions(avec({ id_user: 101, email_verifie: false }, false), { emailService: mail }).renvoyerInvitation(2, 101, ORGANISATEUR))
      .rejects.toMatchObject({ statusCode: 404 });
    await expect(new ImportInscriptions(avec({ id_user: 101, email_verifie: false }), { emailService: mail }).renvoyerInvitation(2, 101, { id_user: 12, isAdmin: false }))
      .rejects.toMatchObject({ statusCode: 403 });
    expect(mail.sendInvitationInscription).not.toHaveBeenCalled();
  });
});

describe('Correction de l’e-mail d’un participant importé (adresse mal tapée)', () => {
  const avec = (user, { autres = [] } = {}) => {
    const m = modeles({ existants: autres });
    m.EvenementUser.findOne = jest.fn().mockResolvedValue({ id_user: user.id_user });
    m.User.findByPk = jest.fn().mockResolvedValue(user);
    m.EmailVerification.invalidateUserTokens = jest.fn().mockResolvedValue([1]);
    return m;
  };
  const compte = (extra = {}) => ({
    id_user: 101, email: 'bahaa.fictif@gmial.com', email_verifie: false, accepte_conditions: false,
    update: jest.fn(async function (d) { Object.assign(this, d); return this; }), ...extra
  });
  const emailService = () => ({ sendInvitationInscription: jest.fn().mockResolvedValue({ success: true }) });

  it('compte jamais activé : adresse corrigée, anciens liens annulés, invitation envoyée à la nouvelle', async () => {
    const user = compte();
    const m = avec(user);
    const mail = emailService();
    await expect(new ImportInscriptions(m, { emailService: mail }).corrigerEmail(2, 101, ' Bahaa.Fictif@Gmail.com ', ORGANISATEUR))
      .resolves.toEqual({ email: 'bahaa.fictif@gmail.com', ancien: 'bahaa.fictif@gmial.com' });
    expect(user.update).toHaveBeenCalledWith({ email: 'bahaa.fictif@gmail.com', email_verifie: false });
    expect(m.EmailVerification.invalidateUserTokens).toHaveBeenCalledWith(101);
    // Nouveau lien (pas la reprise de l'ancien, parti à la mauvaise adresse)
    expect(m.EmailVerification.lienActif).not.toHaveBeenCalled();
    expect(mail.sendInvitationInscription).toHaveBeenCalledWith(expect.objectContaining({ email: 'bahaa.fictif@gmail.com' }), 'jeton', expect.anything());
  });

  it('compte activé, adresse invalide, identique, prise par un autre compte ou autre organisateur : refusé, rien changé', async () => {
    const mail = emailService();
    const cas = [
      [compte({ email_verifie: true, accepte_conditions: true }), 'nouveau.fictif@exemple.dz', {}, ORGANISATEUR, 400],
      [compte({ derniere_connexion: new Date() }), 'nouveau.fictif@exemple.dz', {}, ORGANISATEUR, 400],
      [compte({ accepte_conditions: true }), 'nouveau.fictif@exemple.dz', {}, ORGANISATEUR, 400],
      [compte(), 'pas-un-email', {}, ORGANISATEUR, 400],
      [compte(), 'BAHAA.fictif@gmial.com', {}, ORGANISATEUR, 400],
      [compte(), 'pris.fictif@exemple.dz', { autres: [{ id_user: 7, email: 'pris.fictif@exemple.dz' }] }, ORGANISATEUR, 409],
      [compte(), 'nouveau.fictif@exemple.dz', {}, { id_user: 12, isAdmin: false }, 403]
    ];
    for (const [user, email, opts, qui, code] of cas) {
      await expect(new ImportInscriptions(avec(user, opts), { emailService: mail }).corrigerEmail(2, 101, email, qui))
        .rejects.toMatchObject({ statusCode: code });
      expect(user.update).not.toHaveBeenCalled();
    }
    expect(mail.sendInvitationInscription).not.toHaveBeenCalled();
  });
});

describe('Compte importé « vérifié » à la main par l’administration, sans mot de passe choisi', () => {
  const avec = (user) => {
    const m = modeles();
    m.EvenementUser.findOne = jest.fn().mockResolvedValue({ id_user: user.id_user, statut_participation: 'invitation' });
    m.User.findByPk = jest.fn().mockResolvedValue(user);
    m.EmailVerification.invalidateUserTokens = jest.fn();
    return m;
  };
  const compte = () => ({ id_user: 101, email: 'bahaa.fictif@gmial.com', email_verifie: true, accepte_conditions: false, derniere_connexion: null, update: jest.fn() });
  const emailService = () => ({
    sendInvitationInscription: jest.fn().mockResolvedValue({ success: true }),
    sendDemandeConfirmationInscription: jest.fn().mockResolvedValue({ success: true })
  });

  it('son e-mail peut être corrigé (et redevient à confirmer)', async () => {
    const user = compte();
    const mail = emailService();
    await new ImportInscriptions(avec(user), { emailService: mail }).corrigerEmail(2, 101, 'bahaa.fictif@gmail.com', ORGANISATEUR);
    expect(user.update).toHaveBeenCalledWith({ email: 'bahaa.fictif@gmail.com', email_verifie: false });
    expect(mail.sendInvitationInscription).toHaveBeenCalledTimes(1);
  });

  it('« Renvoyer l’email » lui envoie le choix du mot de passe, pas une simple confirmation', async () => {
    const mail = emailService();
    await new ImportInscriptions(avec(compte()), { emailService: mail }).renvoyerInvitation(2, 101, ORGANISATEUR);
    expect(mail.sendInvitationInscription).toHaveBeenCalledTimes(1);
    expect(mail.sendDemandeConfirmationInscription).not.toHaveBeenCalled();
  });
});

describe('E-mail corrigeable : jamais un compte lié à un autre événement (prise de compte)', () => {
  const { comptesCorrigeables } = require('../../services/evenement/compteImporte');

  it('compte jamais activé inscrit ailleurs : correction refusée (403), adresse inchangée', async () => {
    const user = { id_user: 101, email: 'victime.fictive@exemple.dz', email_verifie: false, accepte_conditions: false, update: jest.fn() };
    const m = modeles();
    m.EvenementUser.findOne = jest.fn().mockResolvedValue({ id_user: 101 });
    m.EvenementUser.findAll = jest.fn().mockResolvedValue([{ id_user: 101 }]); // inscrit à un autre événement
    m.User.findByPk = jest.fn().mockResolvedValue(user);
    m.EmailVerification.invalidateUserTokens = jest.fn();
    await expect(new ImportInscriptions(m, { emailService: { sendInvitationInscription: jest.fn() } }).corrigerEmail(2, 101, 'organisateur.fictif@exemple.dz', ORGANISATEUR))
      .rejects.toMatchObject({ statusCode: 403 });
    expect(user.update).not.toHaveBeenCalled();
  });

  it('seuls les comptes jamais activés, liés à ce seul événement, sont corrigeables', async () => {
    const models = { EvenementUser: { findAll: jest.fn().mockResolvedValue([{ id_user: 2 }]) } };
    const set = await comptesCorrigeables(models, 9, [
      { id_user: 1, accepte_conditions: false, derniere_connexion: null },
      { id_user: 2, accepte_conditions: false, derniere_connexion: null }, // inscrit ailleurs
      { id_user: 3, accepte_conditions: true },
      { id_user: 4, accepte_conditions: false, derniere_connexion: new Date() }
    ]);
    expect([...set]).toEqual([1]);
  });
});
