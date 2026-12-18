/**
 * Analyse « fluidité » du 2026-12-18, lot 1 : un e-mail important n'est plus perdu sans bruit.
 * - limite du jour atteinte : l'e-mail adressé à une personne repart le lendemain (pas les envois groupés,
 *   ni les rappels, ni la limite par destinataire) ;
 * - les rappels « c'est demain » ont leur propre part du quota ;
 * - rappel : e-mail refusé → la notification sur le site / le téléphone part quand même, une seule fois ;
 *   le réglage « annonces » ne coupe plus les rappels.
 */
const mockRedis = new Map();
jest.mock('../../utils/redisClient', () => ({
  getClient: () => ({
    set: async (cle, v, { NX } = {}) => { if (NX && mockRedis.has(cle)) return null; mockRedis.set(cle, v); return 'OK'; },
    del: async (cle) => { mockRedis.delete(cle); },
    incr: async () => 1, decr: async () => 0, expire: async () => 1, get: async () => '0',
  }),
  getRedisClient: async () => null, isReady: () => true, etat: () => 'pret',
}));
jest.mock('../../services/emailQueueService', () => ({ isInitialized: true, addEmail: jest.fn() }));

const quota = require('../../services/quotaEmail');
const file = require('../../services/emailQueueService');
const emailService = require('../../services/emailService');
const NotificationService = require('../../services/notificationService');

beforeEach(() => { jest.clearAllMocks(); mockRedis.clear(); });
afterEach(() => jest.restoreAllMocks());

describe('limite du jour atteinte', () => {
  // Limite simulée par les réglages : quota total à 0 (raison « quota ») ou 0 e-mail par destinataire
  const avecLimite = (raison, fn) => {
    const avant = { isPaused: emailService.isPaused, transporter: emailService.transporter };
    emailService.isPaused = false;
    emailService.transporter = { sendMail: jest.fn() };
    if (raison === 'destinataire') process.env.EMAIL_MAX_PAR_DESTINATAIRE = '0';
    else process.env.EMAIL_QUOTA_JOUR = '0';
    return fn().finally(() => {
      delete process.env.EMAIL_MAX_PAR_DESTINATAIRE; delete process.env.EMAIL_QUOTA_JOUR;
      Object.assign(emailService, avant);
    });
  };

  it('e-mail à une personne : reporté au lendemain, la file le reprendra', () => avecLimite('quota', async () => {
    file.addEmail.mockResolvedValue({ success: true, jobId: 3 });
    const res = await emailService.sendEmail('a@example.com', 'Participation acceptée', '<p>x</p>', null, null, { type: 'transactionnel' });
    expect(res).toEqual({ success: true, enAttente: true, reporte: true });
    const [donnees, options] = file.addEmail.mock.calls[0];
    expect(donnees).toMatchObject({ to: 'a@example.com', dejaReserve: false, type: 'transactionnel' });
    // Après minuit (heure des compteurs), au plus ~25 h plus tard
    expect(options.delay).toBeGreaterThan(0);
    expect(options.delay).toBeLessThan(26 * 3600 * 1000);
    expect(emailService.transporter.sendMail).not.toHaveBeenCalled();
  }));

  it.each(['groupe', 'rappel', 'newsletter'])('envoi « %s » : pas reporté (l’échec reste visible)', (type) => avecLimite('quota', async () => {
    const res = await emailService.sendEmail('a@example.com', 'S', '<p>x</p>', null, null, { type });
    expect(res.success).toBe(false);
    expect(file.addEmail).not.toHaveBeenCalled();
  }));

  it('limite par destinataire (envois en rafale) : pas reporté', () => avecLimite('destinataire', async () => {
    const res = await emailService.sendEmail('a@example.com', 'S', '<p>x</p>', null, null, { type: 'transactionnel' });
    expect(res.success).toBe(false);
    expect(file.addEmail).not.toHaveBeenCalled();
  }));

  it('une tâche de la file (sansRelance) ne se reporte pas elle-même', () => avecLimite('quota', async () => {
    const res = await emailService.sendEmail('a@example.com', 'S', '<p>x</p>', null, null, { sansRelance: true });
    expect(res.success).toBe(false);
    expect(file.addEmail).not.toHaveBeenCalled();
  }));
});

describe('parts du quota', () => {
  it('les rappels ont leur propre part, distincte des envois groupés', () => {
    expect(quota.TYPES).toContain('rappel');
    expect(quota.PARTS_PAR_DEFAUT.rappel).toBeGreaterThan(0);
  });
  it('rappel et « inscription reçue » ne prennent plus la part « groupe »', async () => {
    const espion = jest.spyOn(emailService, 'sendEmail').mockResolvedValue({ success: true });
    await emailService.sendEventReminder({ email: 'a@example.com', prenom: 'A', nomEvenement: 'Concert', dateDebut: 'samedi', eventUrl: 'https://x' });
    expect(espion.mock.calls[0][5]).toEqual({ type: 'rappel' });
    expect(require('fs').readFileSync(require.resolve('../../services/emailService'), 'utf8'))
      .toMatch(/Inscription reçue[^\n]*\{ type: 'transactionnel' \}/);
  });
});

describe('rappel « c’est demain »', () => {
  const monter = (envoi) => {
    const enregistrer = jest.fn(async () => true);
    const participants = [{ id_user: 7, User: { id_user: 7, email: 'p@example.com', prenom: 'P', telephone: null } }];
    const models = {
      Evenement: { findByPk: jest.fn(async () => ({ nom_evenement: 'Concert', date_debut: '2026-12-20T18:00:00Z', Lieu: null })) },
      EvenementUser: { findAll: jest.fn(async () => participants) },
      User: {}, Lieu: {},
    };
    const service = new NotificationService(models);
    service.emailService = { sendEventReminder: jest.fn(async () => envoi) };
    service.enregistrerNotification = enregistrer;
    service._envoyerSmsWhatsapp = jest.fn(async () => true);
    return { service, models, enregistrer };
  };

  it('e-mail refusé : la notification part quand même, une seule fois ; l’e-mail sera réessayé', async () => {
    const { service, enregistrer } = monter({ success: false });
    const r1 = await service.envoyerRappelEvenement(5);
    expect(enregistrer).toHaveBeenCalledTimes(1);
    expect(r1).toMatchObject({ envoyes: 0, echecs: 1, reprise: true });
    expect(service._envoyerSmsWhatsapp).not.toHaveBeenCalled();
    // Tâche suivante : l'e-mail est retenté, la notification n'est pas répétée
    await service.envoyerRappelEvenement(5);
    expect(service.emailService.sendEventReminder).toHaveBeenCalledTimes(2);
    expect(enregistrer).toHaveBeenCalledTimes(1);
  });

  it('e-mail parti : notification et SMS, compté comme envoyé', async () => {
    const { service, enregistrer } = monter({ success: true });
    expect(await service.envoyerRappelEvenement(5)).toMatchObject({ envoyes: 1, echecs: 0 });
    expect(enregistrer).toHaveBeenCalledTimes(1);
    expect(service._envoyerSmsWhatsapp).toHaveBeenCalledTimes(1);
  });

  it('« annonces » coupées : les rappels restent (pas de filtre sur notifications_evenements)', async () => {
    const { service, models } = monter({ success: true });
    await service.envoyerRappelEvenement(5);
    const include = models.EvenementUser.findAll.mock.calls[0][0].include[0];
    expect(include.where?.notifications_evenements).toBeUndefined();
  });
});
