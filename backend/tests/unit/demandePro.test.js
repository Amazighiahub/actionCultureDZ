/**
 * « Devenir professionnel » (2026-12-06) : un visiteur (inscrit aussi avec Google / Facebook) demande à
 * passer professionnel. Anti-retour : son compte reste visiteur ACTIF pendant l'attente (jamais « en attente
 * de validation », qui bloque la connexion) ; l'équipe valide ou refuse ; un refus ne bloque jamais le compte.
 */
jest.mock('../../utils/sessionCache', () => ({ invalidateUserSession: jest.fn(async () => {}) }));
jest.mock('../../services/emailService', () => ({ sendEmail: jest.fn(async () => ({ success: true })) }));
jest.mock('../../utils/estAdministrateur', () => ({ refuserSiSonPropreContenu: jest.fn(async () => {}) }));

const demandePro = require('../../services/user/demandePro');
const UserManagementService = require('../../services/dashboard/userManagementService');

const visiteur = (extra = {}) => {
  const u = {
    id_user: 8, nom: { fr: 'B' }, prenom: { fr: 'Amel' }, email: 'amel@example.com', id_type_user: 1, statut: 'actif', email_verifie: true,
    biographie: null, demande_pro_type: null, demande_pro_le: null, raison_rejet: null, ...extra,
  };
  u.update = jest.fn(async (v) => Object.assign(u, v));
  return u;
};
const modeles = (u, extra = {}) => ({
  // Écriture sous condition (audit V14 S4) : rien n'est écrit si une demande est déjà en cours
  User: {
    findByPk: jest.fn(async () => u), findAll: jest.fn(async () => [{ id_user: 75 }]),
    update: jest.fn(async (v, { where }) => {
      if (where.demande_pro_le !== null || u.demande_pro_le || u.statut !== where.statut || u.id_type_user !== where.id_type_user) return [0];
      await u.update(v);
      return [1];
    }),
  },
  Commune: { findByPk: jest.fn(async (id) => (id === 1601 ? { id_commune: 1601, Daira: { wilayaId: 16 } } : null)) },
  Daira: {},
  TypeUser: { findByPk: jest.fn(async () => ({ nom_type: { fr: 'Écrivain' } })) },
  ...extra,
});
const BIO = 'Écrivaine algérienne, j’ai publié trois romans sur la mémoire des Aurès et je anime des ateliers.';
const DEMANDE = { id_type_user: 2, biographie: BIO, telephone: '+213 555 12 34 56', id_commune: 1601 };

describe('dépôt de la demande', () => {
  test('visiteur actif : demande notée, compte TOUJOURS visiteur actif, équipe prévenue', async () => {
    const u = visiteur();
    const notifications = { sendToUser: jest.fn(async () => true) };
    const r = await demandePro.deposer(modeles(u), notifications, 8, DEMANDE, 'fr');
    const maj = u.update.mock.calls[0][0];
    expect(maj).toMatchObject({ demande_pro_type: 2, telephone: '+213555123456', id_commune: 1601, wilaya_residence: 16 });
    expect(maj.demande_pro_le).toBeInstanceOf(Date);
    expect(maj.biographie).toMatchObject({ fr: BIO });
    // Jamais de changement de type ni de statut à la demande
    expect(maj).not.toHaveProperty('id_type_user');
    expect(maj).not.toHaveProperty('statut');
    expect(notifications.sendToUser).toHaveBeenCalledWith(75, expect.objectContaining({ titre: 'Demande de compte professionnel' }));
    expect(r.demande).toMatchObject({ id_type_user: 2 });
  });

  test('refus clairs : déjà pro, demande en cours, e-mail non vérifié, métier, présentation, téléphone, commune', async () => {
    const cas = [
      [visiteur({ id_type_user: 2 }), DEMANDE, 'DEJA_PROFESSIONNEL'],
      [visiteur({ demande_pro_le: new Date() }), DEMANDE, 'DEMANDE_EN_COURS'],
      [visiteur({ email_verifie: false }), DEMANDE, 'EMAIL_NON_VERIFIE'],
      [visiteur({ statut: 'suspendu' }), DEMANDE, 'COMPTE_INACTIF'],
      [visiteur(), { ...DEMANDE, id_type_user: 1 }, 'METIER_REQUIS'],
      [visiteur(), { ...DEMANDE, id_type_user: 29 }, 'METIER_REQUIS'],
      [visiteur(), { ...DEMANDE, biographie: 'Trop court' }, 'BIO_TROP_COURTE'],
      [visiteur(), { ...DEMANDE, telephone: '0555' }, 'TELEPHONE_INVALIDE'],
      [visiteur(), { ...DEMANDE, id_commune: null }, 'COMMUNE_REQUISE'],
      [visiteur(), { ...DEMANDE, id_commune: 999999 }, 'COMMUNE_REQUISE'],
      [visiteur(), { ...DEMANDE, site_web: 'javascript:alert(1)' }, 'SITE_INVALIDE'],
    ];
    for (const [u, data, code] of cas) {
      await expect(demandePro.deposer(modeles(u), null, 8, data)).rejects.toMatchObject({ code });
      expect(u.update).not.toHaveBeenCalled();
    }
  });

  test('résidence à l’étranger : pas de commune exigée', async () => {
    const u = visiteur();
    await demandePro.deposer(modeles(u), null, 8, { ...DEMANDE, id_commune: null, a_l_etranger: true });
    expect(u.update.mock.calls[0][0]).toMatchObject({ wilaya_residence: null, id_commune: null, demande_pro_type: 2 });
  });
});

describe('décision de l’équipe', () => {
  const fabriquer = (u) => {
    const userRepo = {
      findById: jest.fn(async () => u),
      update: jest.fn(async (id, v) => Object.assign(u, v)),
      // Écriture sous condition (audit V14 S3) : seulement si la demande est encore ouverte
      updateMany: jest.fn(async (where, v) => {
        if (u.id_type_user !== where.id_type_user || u.statut !== where.statut || !u.demande_pro_le) return [0];
        Object.assign(u, v);
        return [1];
      }),
      withTransaction: (f) => f({}),
    };
    const roles = [];
    const models = {
      Notification: { create: jest.fn(async () => ({})) },
      Role: { findAll: jest.fn(async () => [{ id_role: 3, nom_role: 'Professionnel' }, { id_role: 4, nom_role: 'User' }]) },
      UserRole: { destroy: jest.fn(async () => 1), findOrCreate: jest.fn(async ({ where }) => { roles.push(where.id_role); return [{}, true]; }) },
    };
    const service = new UserManagementService(models, { user: userRepo });
    return { service, userRepo, models, roles };
  };

  test('validée : le visiteur devient le métier demandé, actif, rôle Professionnel, demande close', async () => {
    const u = visiteur({ demande_pro_type: 2, demande_pro_le: new Date() });
    const { service, models, roles } = fabriquer(u);
    await service.validateUserAction(8, { valide: true, validateur_id: 75 });
    expect(u).toMatchObject({ id_type_user: 2, statut: 'actif', demande_pro_type: null, demande_pro_le: null });
    expect(roles).toEqual([3]);
    expect(models.Notification.create).toHaveBeenCalledWith(expect.objectContaining({ id_user: 8, type_notification: 'validation_compte' }));
  });

  test('refusée : demande effacée, compte visiteur ACTIF (jamais bloqué), raison gardée', async () => {
    const u = visiteur({ demande_pro_type: 2, demande_pro_le: new Date() });
    const { service, models } = fabriquer(u);
    await service.validateUserAction(8, { valide: false, validateur_id: 75, raison: 'Présentation à compléter' });
    expect(u).toMatchObject({ id_type_user: 1, statut: 'actif', demande_pro_type: null, demande_pro_le: null, raison_rejet: 'Présentation à compléter' });
    expect(models.Notification.create.mock.calls[0][0].message).toMatch(/compte visiteur reste actif/);
    // La personne voit la raison et peut redemander
    const etat = await demandePro.etat(modeles(u), 8);
    expect(etat).toMatchObject({ professionnel: false, demande: null, raison_refus: 'Présentation à compléter' });
  });

  test('refus SANS motif : refusé (motif obligatoire, analyse 2026-12-18), rien n’est écrit', async () => {
    const u = visiteur({ demande_pro_type: 2, demande_pro_le: new Date() });
    const { service } = fabriquer(u);
    await expect(service.validateUserAction(8, { valide: false, validateur_id: 75 })).rejects.toMatchObject({ statusCode: 400, code: 'MOTIF_REQUIS' });
    await expect(service.validateUserAction(8, { valide: false, validateur_id: 75, raison: '   ' })).rejects.toMatchObject({ statusCode: 400 });
    expect(u.demande_pro_le).toBeTruthy();
    // Ancien refus sans raison (raison vide) : la page dit quand même que la demande n'a pas été acceptée (audit V14 M13)
    const ancien = visiteur({ raison_rejet: '' });
    expect(await demandePro.etat(modeles(ancien), 8)).toMatchObject({ refusee: true, raison_refus: null });
    // Jamais refusée : rien à afficher
    expect(await demandePro.etat(modeles(visiteur()), 8)).toMatchObject({ refusee: false });
  });

  test('audit V14 S3 : deux administrateurs en même temps → le second reçoit « déjà traitée », la personne n’est prévenue qu’une fois', async () => {
    const u = visiteur({ demande_pro_type: 2, demande_pro_le: new Date() });
    const { service, models } = fabriquer(u);
    // Le second a lu la demande AVANT que le premier ait écrit
    const copie = { ...u };
    service.userRepo.findById.mockResolvedValueOnce(u).mockResolvedValueOnce(copie);
    await service.validateUserAction(8, { valide: true, validateur_id: 75 });
    await expect(service.validateUserAction(8, { valide: false, validateur_id: 76, raison: 'Doublon' })).rejects.toMatchObject({ statusCode: 409 });
    expect(u).toMatchObject({ id_type_user: 2, statut: 'actif', raison_rejet: null });
    expect(models.Notification.create).toHaveBeenCalledTimes(1);
  });

  test('visiteur sans demande : toujours refusé comme avant', async () => {
    const { service } = fabriquer(visiteur());
    await expect(service.validateUserAction(8, { valide: true, validateur_id: 75 })).rejects.toMatchObject({ statusCode: 400 });
  });
});

test('liste « en attente » de l’administration : demandes des comptes actifs, triées par date de demande', async () => {
  const { Op } = require('sequelize');
  const UserRepository = require('../../repositories/userRepository');
  const repo = Object.create(UserRepository.prototype);
  repo.findAll = jest.fn(async (o) => o);
  const o = await repo.findPendingNonVisiteurs({});
  expect(o.where[Op.or]).toContainEqual({ demande_pro_le: { [Op.ne]: null }, statut: 'actif' });
  expect(JSON.stringify(o.order)).toMatch(/COALESCE.*demande_pro_le.*date_creation/);
});

describe('audit V14 (2026-12-11)', () => {
  test('site sans https:// : ajouté (avant : refusé) ; adresse dangereuse toujours refusée', async () => {
    expect(demandePro.avecProtocole('www.monsite.dz')).toBe('https://www.monsite.dz');
    expect(demandePro.avecProtocole('https://x.dz')).toBe('https://x.dz');
    const u = visiteur();
    await demandePro.deposer(modeles(u), null, 8, { ...DEMANDE, site_web: 'monsite.dz' });
    expect(u.update.mock.calls[0][0].site_web).toBe('https://monsite.dz');
    await expect(demandePro.deposer(modeles(visiteur()), null, 8, { ...DEMANDE, site_web: 'javascript:alert(1)' })).rejects.toMatchObject({ code: 'SITE_INVALIDE' });
  });

  test('l’état dit si l’e-mail est confirmé (la page prévient avant le formulaire)', async () => {
    expect(await demandePro.etat(modeles(visiteur({ email_verifie: false })), 8)).toMatchObject({ email_verifie: false });
    expect(await demandePro.etat(modeles(visiteur()), 8)).toMatchObject({ email_verifie: true });
  });

  test('seuls les administrateurs sont prévenus (pas les modérateurs, qui ne peuvent pas décider)', async () => {
    const u = visiteur();
    const notifications = { sendToUser: jest.fn(async () => true) };
    const m = modeles(u, { Role: {} });
    m.User.findAll = jest.fn(async (q) => (q.where ? [{ id_user: 75 }] : [{ id_user: 75 }, { id_user: 90 }]));
    await demandePro.deposer(m, notifications, 8, DEMANDE);
    const parRole = m.User.findAll.mock.calls.find(([q]) => q.include)[0];
    expect(parRole.include[0].where).toEqual({ nom_role: 'Administrateur' });
  });

  test('message de refus traduit en arabe et en anglais', () => {
    const { traduireTexteServeur } = require('../../utils/traductionServeur');
    const fr = 'Votre demande n’a pas été acceptée. Votre compte visiteur reste actif.';
    expect(traduireTexteServeur(fr, 'en')).toMatch(/not accepted/);
    expect(traduireTexteServeur(`${fr} Raison : Présentation à compléter`, 'ar')).toMatch(/السبب: Présentation à compléter$/);
  });
});

test('audit V14 S4 : deux envois simultanés → une seule demande, l’équipe prévenue une fois', async () => {
  const u = visiteur();
  const m = modeles(u);
  const notifications = { sendToUser: jest.fn(async () => true) };
  // Les deux envois ont lu le compte AVANT la première écriture
  const avant = { ...u };
  m.User.findByPk.mockResolvedValue(avant);
  await demandePro.deposer(m, notifications, 8, DEMANDE);
  const prevenus = notifications.sendToUser.mock.calls.length;
  await expect(demandePro.deposer(m, notifications, 8, DEMANDE)).rejects.toMatchObject({ statusCode: 409, code: 'DEMANDE_EN_COURS' });
  expect(notifications.sendToUser).toHaveBeenCalledTimes(prevenus);
  expect(m.User.update.mock.calls[1][1].where).toMatchObject({ id_user: 8, demande_pro_le: null, statut: 'actif' });
});
