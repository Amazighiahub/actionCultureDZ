/**
 * Analyse « fluidité » du 2026-12-18, lot 1 (administration) : ce qui attend une décision est compté par
 * onglet ; l'équipe est prévenue d'un signalement (une fois par contenu et par heure) et d'un professionnel
 * inscrit directement.
 */
jest.mock('../../utils/redisClient', () => ({ getClient: () => null, getRedisClient: async () => null, isReady: () => false }));
const mockSendToUser = jest.fn(async () => true);
const mockModels = {
  User: { findAll: jest.fn(async () => [{ id_user: 75 }]) },
  Role: null,
};
jest.mock('../../services/serviceContainer', () => ({
  notificationService: { sendToUser: (...a) => mockSendToUser(...a) },
  get models() { return mockModels; },
}));

const { Op } = require('sequelize');
const StatsService = require('../../services/dashboard/statsService');
const SignalementService = require('../../services/signalement/signalementService');
const UserService = require('../../services/user/userService');

const attendre = () => new Promise((r) => setTimeout(r, 20));
beforeEach(() => jest.clearAllMocks());

describe('compterATraiter', () => {
  it('compte chaque file et le total ; un modèle absent compte 0', async () => {
    const compte = (n) => ({ count: jest.fn(async () => n) });
    const models = {
      User: { count: jest.fn(async ({ where }) => (where.demande_pro_le ? 2 : 3)) },
      Oeuvre: compte(4), Evenement: compte(1), Service: compte(0), Organisation: compte(5), Signalement: compte(6),
    };
    const service = Object.create(StatsService.prototype);
    service.models = models;
    const r = await service.compterATraiter();
    expect(r).toEqual({ users: 5, oeuvres: 4, evenements: 1, services: 0, organisations: 5, moderation: 6, total: 21 });
    expect(models.Evenement.count).toHaveBeenCalledWith({ where: { statut: 'en_attente' } });
    expect(models.User.count).toHaveBeenCalledWith({ where: { demande_pro_le: { [Op.ne]: null }, statut: 'actif' } });

    delete models.Organisation;
    expect((await service.compterATraiter()).organisations).toBe(0);
  });
});

describe('alertes à l’équipe', () => {
  it('signalement : la modération est prévenue, une seule fois par contenu et par heure', async () => {
    const repository = {
      entityExists: jest.fn(async () => true), findExisting: jest.fn(async () => null),
      create: jest.fn(async () => ({ id_signalement: 1 })), findByIdWithSignalant: jest.fn(async () => ({ id_signalement: 1 })),
    };
    const service = new SignalementService(repository, { models: mockModels });
    const data = { type_entite: 'oeuvre', id_entite: 9001, motif: 'contenu_inapproprie', description: 'x' };
    await service.createSignalement(data, 3);
    await attendre();
    expect(mockSendToUser).toHaveBeenCalledWith(75, expect.objectContaining({ titre: 'Nouveau signalement', url_action: '/admin/dashboard?tab=moderation' }));
    await service.createSignalement(data, 4);
    await attendre();
    expect(mockSendToUser).toHaveBeenCalledTimes(1);
  });

  it('professionnel inscrit directement : l’équipe est prévenue (jamais bloquant)', async () => {
    const service = Object.create(UserService.prototype);
    service.logger = { warn: jest.fn() };
    service._prevenirEquipeNouveauPro(42, { prenom: 'Amel', nom: 'H', id_type_user: 6 });
    await attendre();
    expect(mockSendToUser).toHaveBeenCalledWith(75, expect.objectContaining({
      titre: 'Nouveau compte professionnel à valider', message: expect.stringContaining('Amel H'), url_action: '/admin/dashboard?tab=users',
    }));
  });
});
