/**
 * « Confirmer » sur une invitation (personne importée qui n'a pas encore répondu), demande de la
 * responsable (2026-12-04, chantier-école) : l'organisateur l'accepte d'avance. Rien n'est fait sans
 * l'accord de la personne : elle reste invitée, puis est confirmée dès qu'elle accepte son invitation
 * et reçoit alors « Participation acceptée » (et non « l'organisateur va confirmer »).
 */
jest.mock('../../utils/redisClient', () => ({
  getRedisClient: jest.fn().mockResolvedValue(null), getClient: jest.fn().mockReturnValue(null), isReady: jest.fn().mockReturnValue(false)
}));
const { confirmerInvitationDavance } = require('../../services/evenement/compteImporte');
const EvenementService = require('../../services/evenement/evenementService');

describe('accepter d’avance', () => {
  test('seulement une invitation : valide_par et date notés, statut inchangé', async () => {
    const update = jest.fn().mockResolvedValue([1]);
    expect(await confirmerInvitationDavance({ EvenementUser: { update } }, 2, 71, 37)).toBe(true);
    const [valeurs, { where }] = update.mock.calls[0];
    expect(valeurs).toEqual({ valide_par: 37, date_validation: expect.any(Date) });
    expect(valeurs.statut_participation).toBeUndefined();
    expect(where).toEqual({ id_evenement: 2, id_user: 71, statut_participation: 'invitation' });
  });

  test('bouton de la liste (professionnel) : invitation acceptée d’avance, aucun message envoyé', async () => {
    const ProfessionnelService = require('../../services/professionnelService');
    const s = Object.create(ProfessionnelService.prototype);
    const participation = { statut_participation: 'invitation', update: jest.fn(), reload: jest.fn() };
    const update = jest.fn().mockResolvedValue([1]);
    s.notificationService = { notifierValidationParticipation: jest.fn() };
    s.models = {
      Evenement: { findOne: jest.fn().mockResolvedValue({ id_evenement: 2 }) },
      EvenementUser: { findOne: jest.fn().mockResolvedValue(participation), update },
      Notification: {},
    };
    const r = await s.manageParticipants(2, 37, { userId: 71, action: 'confirmer' });
    expect(r.davance).toBe(true);
    expect(update).toHaveBeenCalled();
    expect(participation.update).not.toHaveBeenCalled();
    expect(s.notificationService.notifierValidationParticipation).not.toHaveBeenCalled();
    // Présent / absent : toujours après sa réponse
    expect(await s.manageParticipants(2, 37, { userId: 71, action: 'marquer_present' })).toEqual({ error: 'invitationEnAttente' });
  });

  const inscrire = async (existante) => {
    const s = Object.create(EvenementService.prototype);
    const inscrite = { update: jest.fn().mockResolvedValue() };
    s.notificationService = { notifierInscription: jest.fn().mockResolvedValue(), notifierValidationParticipation: jest.fn().mockResolvedValue() };
    s.logger = { info: jest.fn(), error: jest.fn() };
    s.withTransaction = (fn) => fn({ LOCK: { UPDATE: 'u' } });
    s.repository = {
      findById: jest.fn().mockResolvedValue({ id_evenement: 2, statut: 'planifie', date_debut: '2099-01-01', capacite_max: null }),
      registerParticipant: jest.fn().mockResolvedValue(inscrite),
      countParticipants: jest.fn().mockResolvedValue(0),
    };
    s.models = { EvenementUser: { findOne: jest.fn().mockResolvedValue(existante) } };
    s._reponsesInscription = jest.fn().mockResolvedValue({});
    await s.registerParticipant(2, 71, {});
    return { s, inscrite };
  };

  test('la personne accepte une invitation acceptée d’avance : confirmée, « Participation acceptée »', async () => {
    const { s, inscrite } = await inscrire({ statut_participation: 'invitation', reponses_inscription: { profil: 'Étudiant' }, valide_par: 37 });
    expect(inscrite.update).toHaveBeenCalledWith({ statut_participation: 'confirme' }, expect.anything());
    expect(s.notificationService.notifierValidationParticipation).toHaveBeenCalledWith(2, 71, 'confirme', '');
    expect(s.notificationService.notifierInscription).not.toHaveBeenCalled();
  });

  test('invitation sans accord d’avance : inscrite, en attente de l’organisateur, comme avant', async () => {
    const { s, inscrite } = await inscrire({ statut_participation: 'invitation', reponses_inscription: {}, valide_par: null });
    expect(inscrite.update).not.toHaveBeenCalled();
    expect(s.notificationService.notifierInscription).toHaveBeenCalledWith(2, 71);
    expect(s.notificationService.notifierValidationParticipation).not.toHaveBeenCalled();
  });

  test('validateParticipation (autre chemin) : même règle, plus d’erreur sur une invitation', async () => {
    const s = Object.create(EvenementService.prototype);
    s._assertEventOwnerOrAdmin = jest.fn().mockResolvedValue({});
    const update = jest.fn().mockResolvedValue([1]);
    s.models = { EvenementUser: { update }, Notification: {} };
    s.repository = { getRegistration: jest.fn().mockResolvedValue({ statut_participation: 'invitation' }), updateParticipationStatus: jest.fn() };
    await s.validateParticipation(2, 71, true, { id: 37, isAdmin: false }, '');
    expect(update).toHaveBeenCalled();
    expect(s.repository.updateParticipationStatus).not.toHaveBeenCalled();
  });
});
