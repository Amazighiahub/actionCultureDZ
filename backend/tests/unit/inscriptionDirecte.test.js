/**
 * Inscription à un événement sans être connecté (demande de la responsable, 2026-12-16) : le compte est
 * créé avec l'inscription, un seul e-mail « Confirmer mon inscription » ; la réponse ne dit jamais si
 * l'adresse a un compte ; aucune place n'est prise avant le clic ; sans clic, effacée après 8 jours.
 */
jest.mock('../../utils/redisClient', () => ({
  getRedisClient: jest.fn().mockResolvedValue(null), getClient: jest.fn().mockReturnValue(null), isReady: jest.fn().mockReturnValue(false)
}));
const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const { InscriptionDirecte, terminerApresMotDePasse, purgerNonConfirmees, MARQUE } = require('../../services/evenement/inscriptionDirecte');
const EvenementService = require('../../services/evenement/evenementService');

const DEMAIN = new Date(Date.now() + 24 * 3600 * 1000);
const evenementDe = (extra = {}) => ({
  id_evenement: 2, statut: 'publie', id_user: 75, date_debut: DEMAIN, date_fin: null, tarif: 0,
  tarification: { mode: 'gratuit' }, capacite_max: null, config_inscription: null,
  TypeEvenement: { config_inscription: null, accepte_soumissions: false, config_soumission: null }, ...extra
});

function monter({ evenement = evenementDe(), utilisateur = null, existante = null, prises = 0 } = {}) {
  const evenementService = Object.create(EvenementService.prototype);
  evenementService.models = { User: {}, TypeEvenement: { findByPk: jest.fn().mockResolvedValue(null) } };
  evenementService.repository = { countParticipants: jest.fn().mockResolvedValue(prises) };
  // Organisateur actif
  evenementService._verifierOrganisateurActif = jest.fn().mockResolvedValue();
  const cree = { id_user: 500, email: 'amel@example.com', prenom: { fr: 'Amel' }, accepte_conditions: false, derniere_connexion: null };
  const models = {
    Evenement: { findByPk: jest.fn().mockResolvedValue(evenement) },
    TypeEvenement: {},
    User: { findOne: jest.fn().mockResolvedValue(utilisateur), create: jest.fn().mockResolvedValue(cree) },
    EvenementUser: { findOne: jest.fn().mockResolvedValue(existante), create: jest.fn().mockResolvedValue({}) },
    EmailVerification: { createVerificationToken: jest.fn().mockResolvedValue({ token: 'jeton123' }) },
  };
  const emailService = { sendInscriptionDirecte: jest.fn().mockResolvedValue({ success: true }) };
  const service = new InscriptionDirecte(models, { evenementService, emailService, logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() } });
  return { service, models, emailService, evenementService };
}

const DEMANDE = { prenom: 'Amel', nom: 'Bensalem', email: ' Amel@Example.com ', telephone: '+213 555 12 34 56', commentaire: 'Bonjour', nombre_personnes: 2 };

describe('demande d’inscription', () => {
  beforeAll(() => { process.env.FRONTEND_URL = 'https://taladz.com'; });

  it('adresse inconnue : compte créé sans mot de passe connu, inscription « invitation » marquée, un e-mail avec le lien', async () => {
    const { service, models, emailService } = monter();
    const r = await service.demander(2, DEMANDE);
    expect(r).toEqual({ email: 'amel@example.com' });
    const [donnees, options] = models.User.create.mock.calls[0];
    expect(donnees).toMatchObject({
      email: 'amel@example.com', nom: { fr: 'Bensalem' }, prenom: { fr: 'Amel' }, telephone: '+213 555 12 34 56',
      email_verifie: false, accepte_conditions: false, profil_public: false, statut: 'actif',
    });
    expect(donnees.password).toMatch(/^\$2[aby]\$/);
    expect(options).toEqual({ hooks: false });
    const inscription = models.EvenementUser.create.mock.calls[0][0];
    expect(inscription).toMatchObject({ id_evenement: 2, id_user: 500, statut_participation: 'invitation', montant_du: 0 });
    expect(inscription.reponses_inscription).toEqual({ nombre_personnes: 2, commentaire: 'Bonjour', [MARQUE]: true });
    expect(models.EmailVerification.createVerificationToken).toHaveBeenCalledWith(500, 'password_reset', { invitation: true, inscription_evenement: 2 }, null, 192);
    expect(emailService.sendInscriptionDirecte.mock.calls[0][2]).toEqual({ lien: 'https://taladz.com/reset-password/jeton123?premier=inscription' });
  });

  it('compte actif : pas de nouveau compte, e-mail « connectez-vous et confirmez » (sans lien de mot de passe)', async () => {
    const actif = { id_user: 9, email: 'amel@example.com', statut: 'actif', accepte_conditions: true, derniere_connexion: new Date() };
    const { service, models, emailService } = monter({ utilisateur: actif });
    expect(await service.demander(2, DEMANDE)).toEqual({ email: 'amel@example.com' });
    expect(models.User.create).not.toHaveBeenCalled();
    expect(models.EvenementUser.create.mock.calls[0][0].statut_participation).toBe('invitation');
    expect(models.EmailVerification.createVerificationToken).not.toHaveBeenCalled();
    expect(emailService.sendInscriptionDirecte.mock.calls[0][2]).toEqual({ lien: null });
  });

  it('compte importé jamais activé : lien pour choisir le mot de passe', async () => {
    const importe = { id_user: 9, email: 'amel@example.com', statut: 'actif', accepte_conditions: false, derniere_connexion: null };
    const { service, emailService } = monter({ utilisateur: importe });
    await service.demander(2, DEMANDE);
    expect(emailService.sendInscriptionDirecte.mock.calls[0][2].lien).toMatch(/reset-password\/jeton123\?premier=inscription$/);
  });

  it('compte suspendu ou déjà inscrit : même réponse, rien d’écrit ni d’envoyé', async () => {
    const suspendu = monter({ utilisateur: { id_user: 9, email: 'amel@example.com', statut: 'suspendu' } });
    expect(await suspendu.service.demander(2, DEMANDE)).toEqual({ email: 'amel@example.com' });
    expect(suspendu.models.EvenementUser.create).not.toHaveBeenCalled();
    expect(suspendu.emailService.sendInscriptionDirecte).not.toHaveBeenCalled();

    const actif = { id_user: 9, email: 'amel@example.com', statut: 'actif', accepte_conditions: true, derniere_connexion: new Date() };
    const inscrit = monter({ utilisateur: actif, existante: { statut_participation: 'confirme', update: jest.fn() } });
    expect(await inscrit.service.demander(2, DEMANDE)).toEqual({ email: 'amel@example.com' });
    expect(inscrit.models.EvenementUser.create).not.toHaveBeenCalled();
    expect(inscrit.emailService.sendInscriptionDirecte).not.toHaveBeenCalled();
  });

  it('demande refaite (invitation déjà là) : réponses mises à jour, e-mail renvoyé', async () => {
    const update = jest.fn();
    const importe = { id_user: 9, email: 'amel@example.com', statut: 'actif', accepte_conditions: false, derniere_connexion: null };
    const { service, models, emailService } = monter({ utilisateur: importe, existante: { statut_participation: 'invitation', update } });
    await service.demander(2, DEMANDE);
    expect(models.EvenementUser.create).not.toHaveBeenCalled();
    expect(update.mock.calls[0][0]).toMatchObject({ statut_participation: 'invitation', valide_par: null });
    expect(emailService.sendInscriptionDirecte).toHaveBeenCalled();
  });

  it('refus que la personne peut corriger : événement complet, terminé, non publié, œuvres obligatoires, réponses manquantes', async () => {
    await expect(monter({ evenement: evenementDe({ capacite_max: 10 }), prises: 9 }).service.demander(2, DEMANDE))
      .rejects.toThrow(/réduisez le nombre de personnes/);
    await expect(monter({ evenement: evenementDe({ capacite_max: 10 }), prises: 10 }).service.demander(2, DEMANDE))
      .rejects.toThrow(/complet/);
    await expect(monter({ evenement: evenementDe({ date_debut: new Date('2020-01-01') }) }).service.demander(2, DEMANDE))
      .rejects.toThrow(/terminé/);
    await expect(monter({ evenement: evenementDe({ statut: 'brouillon' }) }).service.demander(2, DEMANDE))
      .rejects.toMatchObject({ statusCode: 404 });
    await expect(monter({ evenement: evenementDe({ TypeEvenement: { accepte_soumissions: true, config_soumission: { requis: true } } }) }).service.demander(2, DEMANDE))
      .rejects.toThrow(/connectez-vous/);
    const formulaire = { sections: [{ champs: [{ cle: 'ville', type: 'texte', requis: true, label: { fr: 'Ville' } }] }] };
    const sansReponse = monter({ evenement: evenementDe({ config_inscription: formulaire }) });
    await expect(sansReponse.service.demander(2, DEMANDE)).rejects.toThrow(/Ville/);
    expect(sansReponse.models.User.create).not.toHaveBeenCalled();
  });

  it('organisateur suspendu : refusé comme pour l’inscription d’un compte', async () => {
    const { service, evenementService } = monter();
    evenementService._verifierOrganisateurActif = EvenementService.prototype._verifierOrganisateurActif;
    jest.spyOn(require('../../utils/servicesVisibles'), 'proprietaireVisible').mockResolvedValueOnce(false);
    await expect(service.demander(2, DEMANDE)).rejects.toThrow(/suspendues/);
  });
});

describe('après le clic (mot de passe choisi)', () => {
  it('inscription faite avec les réponses déjà données ; impossible (complet) : reste à confirmer', async () => {
    const evenementService = { registerParticipant: jest.fn().mockResolvedValue({ statut_participation: 'inscrit' }) };
    expect(await terminerApresMotDePasse(evenementService, '2', 500)).toEqual({ id_evenement: 2, inscrit: true, statut: 'inscrit' });
    expect(evenementService.registerParticipant).toHaveBeenCalledWith(2, 500, {});
    evenementService.registerParticipant.mockRejectedValueOnce(new Error('L\'événement est complet'));
    expect(await terminerApresMotDePasse(evenementService, 2, 500, { warn: jest.fn() })).toEqual({ id_evenement: 2, inscrit: false });
    expect(await terminerApresMotDePasse(evenementService, null, 500)).toBeNull();
  });

  it('remise du mot de passe : le lien d’une inscription directe la confirme', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../services/emailVerificationService.js'), 'utf8');
    expect(src).toMatch(/const idEvenement = result\.verification\?\.metadata\?\.inscription_evenement;/);
    expect(src).toMatch(/terminerApresMotDePasse\(evenementService, idEvenement, result\.user\.id_user\)/);
  });
});

describe('purge des demandes jamais confirmées', () => {
  const maintenant = new Date('2026-12-30T00:00:00Z');
  const vieux = new Date('2026-12-01T00:00:00Z');
  it('efface seulement les invitations marquées de plus de 8 jours, et les comptes jamais servis sans autre inscription', async () => {
    const lignes = [
      { id_evenement: 2, id_user: 500, reponses_inscription: { [MARQUE]: true } },
      { id_evenement: 3, id_user: 501, reponses_inscription: JSON.stringify({ [MARQUE]: true }) },
      { id_evenement: 4, id_user: 502, reponses_inscription: { _nom_import: 'X' } }, // liste importée : gardée
    ];
    const comptes = {
      500: { id_user: 500, email: 'a@x.dz', accepte_conditions: false, derniere_connexion: null, date_creation: vieux, id_type_user: 1 },
      501: { id_user: 501, email: 'b@x.dz', accepte_conditions: true, derniere_connexion: vieux, date_creation: vieux, id_type_user: 1 },
    };
    const models = {
      EvenementUser: {
        findAll: jest.fn().mockResolvedValue(lignes),
        destroy: jest.fn().mockResolvedValue(1),
        count: jest.fn().mockResolvedValue(0),
      },
      User: { findByPk: jest.fn(async (id) => comptes[id] || null) },
    };
    const UserRepository = require('../../repositories/userRepository');
    const hard = jest.spyOn(UserRepository.prototype, 'hardDeleteUser').mockResolvedValue({ deleted: true });
    const r = await purgerNonConfirmees(models, { maintenant, logger: { info: jest.fn(), warn: jest.fn() } });
    expect(r).toEqual({ inscriptions: 2, comptes: 1 });
    expect(models.EvenementUser.findAll.mock.calls[0][0].where).toEqual({
      statut_participation: 'invitation', date_inscription: { [Op.lt]: new Date('2026-12-22T00:00:00Z') },
    });
    expect(models.EvenementUser.destroy.mock.calls.map(c => c[0].where.id_user)).toEqual([500, 501]);
    expect(hard).toHaveBeenCalledTimes(1);
    expect(hard.mock.calls[0][0]).toBe(500);
    hard.mockRestore();
  });
});

describe('route et tâche quotidienne', () => {
  it('route publique : limite des créations de compte, validation, puis anti-robots', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../routes/evenementRoutes.js'), 'utf8');
    expect(src).toMatch(/router\.post\('\/:id\/inscription-directe',\s+endpointLimiters\.register,\s+validateId\(\),\s+validateStringLengths,[\s\S]+?handleValidationErrors,\s+verifierTurnstile\('inscription_evenement'\),/);
    expect(src).toMatch(/body\('accepte_conditions'\)\.custom/);
  });
  it('purge lancée avec le nettoyage quotidien', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../services/cronService.js'), 'utf8');
    expect(src).toMatch(/require\('\.\/evenement\/inscriptionDirecte'\)\.purgerNonConfirmees\(this\.models, \{ logger \}\)/);
  });
});
