/**
 * Révocation des sessions après changement / réinitialisation du mot de passe.
 */
const mockDel = jest.fn();
jest.mock('../../utils/redisClient', () => ({
  getRedisClient: jest.fn().mockResolvedValue(null),
  getClient: jest.fn(() => ({ del: mockDel })),
  isReady: jest.fn().mockReturnValue(true)
}));
jest.mock('../../services/emailService', () => ({
  sendPasswordChangedEmail: jest.fn().mockResolvedValue(true)
}));

const { issuedBeforePasswordChange } = require('../../utils/jwtHelper');

describe('issuedBeforePasswordChange', () => {
  const changedAt = new Date('2026-10-05T10:00:00Z');
  const changedSec = Math.floor(changedAt.getTime() / 1000);

  it('aucun changement de mot de passe : token valide', () => {
    expect(issuedBeforePasswordChange({ iat: 1 }, null)).toBe(false);
  });

  it('token sans pwdAt émis avant le changement : refusé', () => {
    expect(issuedBeforePasswordChange({ iat: changedSec - 3600 }, changedAt)).toBe(true);
  });

  it('token sans pwdAt émis à la même seconde ou 1 s avant : accepté (arrondi DATETIME)', () => {
    expect(issuedBeforePasswordChange({ iat: changedSec }, changedAt)).toBe(false);
    expect(issuedBeforePasswordChange({ iat: changedSec - 1 }, changedAt)).toBe(false);
  });

  it('pwdAt présent : comportement inchangé', () => {
    expect(issuedBeforePasswordChange({ pwdAt: changedSec - 10, iat: changedSec + 100 }, changedAt)).toBe(true);
    expect(issuedBeforePasswordChange({ pwdAt: changedSec, iat: changedSec - 100 }, changedAt)).toBe(false);
  });
});

describe('EmailVerificationService.resetPassword', () => {
  const EmailVerificationService = require('../../services/emailVerificationService');

  const makeService = (verifyResult) => {
    const user = { id_user: 42, email: 'a@b.dz', update: jest.fn().mockResolvedValue(true) };
    const models = {
      EmailVerification: {
        verifyToken: jest.fn().mockResolvedValue(verifyResult ?? { success: true, user }),
        invalidateUserTokens: jest.fn().mockResolvedValue(true)
      }
    };
    const service = new EmailVerificationService(models);
    service.models = models;
    return { service, user, models };
  };

  beforeEach(() => mockDel.mockClear());

  it('efface le refresh token et invalide le cache de session', async () => {
    const { service, user } = makeService();
    await service.resetPassword('tok', 'Azerty123456!', '127.0.0.1');
    expect(user.update).toHaveBeenCalledWith(expect.objectContaining({
      refresh_token: null,
      refresh_token_expires: null,
      password_changed_at: expect.any(Date)
    }));
    expect(mockDel).toHaveBeenCalledWith(['user:session:42']);
  });

  // 2026-12-18 : un compte ouvert pour la personne (jamais activé) ne reçoit pas l'alerte « Mot de passe modifié »
  it('première activation : pas d\'e-mail « Mot de passe modifié » ; compte déjà utilisé : e-mail envoyé', async () => {
    const emailService = require('../../services/emailService');
    emailService.sendPasswordChangedEmail.mockClear();
    const nouveau = makeService();
    Object.assign(nouveau.user, { accepte_conditions: false, derniere_connexion: null });
    nouveau.models.EmailVerification.verifyToken.mockResolvedValue({ success: true, user: nouveau.user });
    await nouveau.service.resetPassword('tok', 'Azerty123456!', '127.0.0.1');
    expect(emailService.sendPasswordChangedEmail).not.toHaveBeenCalled();

    const ancien = makeService();
    Object.assign(ancien.user, { accepte_conditions: true, derniere_connexion: new Date() });
    ancien.models.EmailVerification.verifyToken.mockResolvedValue({ success: true, user: ancien.user });
    await ancien.service.resetPassword('tok', 'Azerty123456!', '127.0.0.1');
    expect(emailService.sendPasswordChangedEmail).toHaveBeenCalledTimes(1);
  });

  it('token invalide : rien n\'est modifié', async () => {
    const { service, user } = makeService({ success: false, error: 'bad' });
    await expect(service.resetPassword('tok', 'Azerty123456!', '127.0.0.1')).rejects.toMatchObject({ statusCode: 400 });
    expect(user.update).not.toHaveBeenCalled();
    expect(mockDel).not.toHaveBeenCalled();
  });
});

/**
 * Audit V13 : adresse prouvée par « Mot de passe oublié » sur un compte jamais vérifié = les liaisons
 * Google / Facebook faites avant (non prouvées) sont retirées, toutes les connexions coupées ;
 * changement d'adresse = connexions de tous les appareils coupées.
 */
describe('liaisons non prouvées et connexions de tous les appareils (audit V13)', () => {
  const EmailVerificationService = require('../../services/emailVerificationService');
  const fabriquer = (user, type = 'password_reset') => {
    const models = {
      EmailVerification: { verifyToken: jest.fn(async () => ({ success: true, user })), invalidateUserTokens: jest.fn(async () => true) },
      SessionConnexion: { couper: jest.fn(async () => 1) },
    };
    const service = new EmailVerificationService(models);
    service.models = models;
    return { service, models, type };
  };

  it('compte jamais vérifié : Google / Facebook détachés, connexions coupées', async () => {
    const user = { id_user: 42, email: 'a@b.dz', email_verifie: false, update: jest.fn(async () => true) };
    const { service, models } = fabriquer(user);
    await service.resetPassword('tok', 'Azerty123456!', '127.0.0.1');
    expect(user.update).toHaveBeenCalledWith(expect.objectContaining({ google_id: null, facebook_id: null, email_verifie: true }));
    expect(models.SessionConnexion.couper).toHaveBeenCalledWith({ id_user: 42 });
  });

  it('compte déjà vérifié : Google / Facebook détachés aussi (audit V14 S1 : « si ce n’est pas vous »)', async () => {
    const user = { id_user: 43, email: 'c@d.dz', email_verifie: true, update: jest.fn(async () => true) };
    const { service, models } = fabriquer(user);
    await service.resetPassword('tok', 'Azerty123456!', '127.0.0.1');
    expect(user.update).toHaveBeenCalledWith(expect.objectContaining({ google_id: null, facebook_id: null }));
    expect(models.SessionConnexion.couper).toHaveBeenCalledWith({ id_user: 43 });
  });

  it('changement d’adresse : connexions de tous les appareils coupées', async () => {
    const user = { id_user: 44, email: 'n@d.dz', update: jest.fn(async () => true) };
    const { service, models } = fabriquer(user);
    await service.confirmEmailChange('tok', '127.0.0.1');
    expect(models.SessionConnexion.couper).toHaveBeenCalledWith({ id_user: 44 });
  });
});
