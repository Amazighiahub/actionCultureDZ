/**
 * Capacité d'un événement en personnes (« 4 personnes » prend 4 places) ; une personne déjà inscrite
 * n'est pas refusée pour « complet » (avant : capacité en lignes, contrôle « complet » avant « déjà inscrit »).
 */
jest.mock('../../utils/redisClient', () => ({ getClient: () => null, isReady: () => false }));
const EvenementService = require('../../services/evenement/evenementService');

const inscrire = async ({ prises, capacite = 5, existante = null, data = {}, organisateur = 'actif' }) => {
  const svc = Object.create(EvenementService.prototype);
  svc.models = {
    TypeEvenement: { findByPk: jest.fn().mockResolvedValue(null) },
    EvenementUser: { findOne: jest.fn().mockResolvedValue(existante) },
    User: { count: jest.fn(async ({ where }) => (where.id_user === 70 && organisateur === where.statut ? 1 : 0)) }
  };
  svc.repository = {
    findById: jest.fn().mockResolvedValue({ id_evenement: 9, id_user: 70, statut: 'publie', id_type_evenement: 3, capacite_max: capacite, date_debut: '2099-01-01T10:00:00Z' }),
    countParticipants: jest.fn().mockResolvedValue(prises),
    registerParticipant: jest.fn().mockResolvedValue({ ok: true })
  };
  svc.withTransaction = async (cb) => cb({ LOCK: { UPDATE: 'UPDATE' } });
  svc.logger = { info: jest.fn() };
  await svc.registerParticipant(9, 38, data);
  return svc;
};

describe('capacité en personnes', () => {
  test('4 personnes, 2 places restantes : refusé avec le nombre de places', async () => {
    await expect(inscrire({ prises: 3, data: { nombre_personnes: 4 } })).rejects.toThrow('Il reste 2 place(s)');
  });
  test('2 personnes, 2 places restantes : accepté', async () => {
    const svc = await inscrire({ prises: 3, data: { nombre_personnes: 2 } });
    expect(svc.repository.registerParticipant).toHaveBeenCalled();
  });
  test('complet : refusé', async () => {
    await expect(inscrire({ prises: 5 })).rejects.toThrow('complet');
  });
  test('déjà inscrit : pas de « complet », inscription existante renvoyée', async () => {
    const svc = await inscrire({ prises: 5, existante: { statut_participation: 'inscrit' } });
    expect(svc.repository.countParticipants).not.toHaveBeenCalled();
    expect(svc.repository.registerParticipant).toHaveBeenCalled();
  });
});

// Organisateur suspendu ou banni (choix de la responsable, 2026-12-12) : pas de NOUVELLE inscription ;
// les inscrits et les invités (liste importée) gardent leur place
describe('organisateur suspendu ou banni', () => {
  test('nouvelle inscription ou reprise après annulation : refusée', async () => {
    await expect(inscrire({ prises: 0, organisateur: 'suspendu' })).rejects.toThrow(/suspendues/);
    await expect(inscrire({ prises: 0, organisateur: 'banni', existante: { statut_participation: 'annule' } })).rejects.toThrow(/suspendues/);
  });
  test('déjà inscrit ou invitation à confirmer : jamais bloqué', async () => {
    const svc = await inscrire({ prises: 3, organisateur: 'suspendu', existante: { statut_participation: 'inscrit' } });
    expect(svc.repository.registerParticipant).toHaveBeenCalled();
    const invite = await inscrire({ prises: 3, organisateur: 'suspendu', existante: { statut_participation: 'invitation', valide_par: 70 } });
    expect(invite.repository.registerParticipant).toHaveBeenCalled();
  });
  test('organisateur actif : inscription normale', async () => {
    const svc = await inscrire({ prises: 0 });
    expect(svc.repository.registerParticipant).toHaveBeenCalled();
  });
});

test('suspension : résumé des événements à venir pour l’administration (nombre d’inscrits par événement)', async () => {
  const { resumeEvenementsAVenir } = require('../../services/user/evenementsAVenir');
  const models = {
    Evenement: { findAll: jest.fn(async () => [{ id_evenement: 4, nom_evenement: { fr: 'Chantier' } }, { id_evenement: 6, nom_evenement: { fr: 'Atelier' } }]) },
    EvenementUser: {
      sequelize: { fn: jest.fn(() => 'COUNT') },
      findAll: jest.fn(async () => [{ id_evenement: 4, n: '43' }]),
    },
  };
  expect(await resumeEvenementsAVenir(models, 70)).toEqual([
    { id_evenement: 4, nom: { fr: 'Chantier' }, inscrits: 43 },
    { id_evenement: 6, nom: { fr: 'Atelier' }, inscrits: 0 },
  ]);
  expect(models.Evenement.findAll.mock.calls[0][0].where.id_user).toBe(70);
});
