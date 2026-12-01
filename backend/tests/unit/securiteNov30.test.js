/**
 * Analyse sécurité du 2026-11-30, points 1 à 5 (accord de la responsable).
 */
jest.mock('../../utils/redisClient', () => ({
  getRedisClient: jest.fn().mockResolvedValue(null), getClient: jest.fn().mockReturnValue(null), isReady: jest.fn().mockReturnValue(false)
}));
const fs = require('fs');
const path = require('path');

describe('1 et 4 : routes retirées', () => {
  const routes = fs.readFileSync(path.join(__dirname, '../../routes/userRoutes.js'), 'utf8');
  it('/users/check-email (énumération, quota vidé) et /users/verify-email/:token (500, jeton dans les journaux)', () => {
    expect(routes).not.toMatch(/router\.post\('\/check-email'/);
    expect(routes).not.toMatch(/router\.post\('\/verify-email\/:token'/);
  });
  it('journal des erreurs : adresse masquée (jetons)', () => {
    const err = fs.readFileSync(path.join(__dirname, '../../middlewares/errorMiddleware.js'), 'utf8');
    expect(err).not.toMatch(/req\.method, req\.originalUrl/);
    expect(err).toMatch(/redactUrl\(req\.originalUrl\)/);
  });
});

describe('3 : médias publics sans métadonnées', () => {
  const { PUBLIC_MEDIA_ATTRIBUTES } = require('../../constants/publicAttributes');
  it('ni metadata, ni taille, ni type de fichier', () => {
    for (const c of ['metadata', 'taille_fichier', 'mime_type', 'droits_usage', 'tags']) expect(PUBLIC_MEDIA_ATTRIBUTES).not.toContain(c);
    expect(PUBLIC_MEDIA_ATTRIBUTES).toEqual(expect.arrayContaining(['url', 'type_media', 'titre', 'alt_text', 'credit']));
  });
  it('médias d’un événement : colonnes publiques et médias non publics écartés', async () => {
    const EvenementService = require('../../services/evenement/evenementService');
    const s = Object.create(EvenementService.prototype);
    s.models = { Media: { findAll: jest.fn(async () => []) } };
    await s.findMedias(5);
    const q = s.models.Media.findAll.mock.calls[0][0];
    expect(q.attributes).toEqual([...PUBLIC_MEDIA_ATTRIBUTES]);
    const { Op } = require('sequelize');
    expect(q.where[Op.or]).toEqual([{ visible_public: true }, { visible_public: null }]);
  });
});

describe('5 : changement d’e-mail', () => {
  it('confirmation : connexions ouvertes coupées et session en cache effacée', async () => {
    const sessionCache = require('../../utils/sessionCache');
    const invalider = jest.spyOn(sessionCache, 'invalidateUserSession').mockResolvedValue();
    jest.resetModules();
    const EmailVerificationService = require('../../services/emailVerificationService');
    const user = { id_user: 4, email: 'nouvelle.fictive@exemple.dz', update: jest.fn() };
    const s = new EmailVerificationService({ EmailVerification: { verifyToken: jest.fn(async () => ({ success: true, user })) } });
    await expect(s.confirmEmailChange('a'.repeat(64), '1.1.1.1')).resolves.toEqual({ newEmail: 'nouvelle.fictive@exemple.dz' });
    expect(user.update).toHaveBeenCalledWith({ refresh_token: null, refresh_token_expires: null });
    invalider.mockRestore();
  });
  it('confirmation par POST (un GET était validé par les antivirus de messagerie)', () => {
    const r = fs.readFileSync(path.join(__dirname, '../../routes/emailVerificationRoutes.js'), 'utf8');
    expect(r).toMatch(/router\.post\('\/confirm-email-change\/:token'/);
    expect(r).not.toMatch(/router\.get\('\/confirm-email-change\/:token'/);
  });
});

/** Analyse de sécurité des ajouts (2026-11-30, points 1 et 4) */
describe('Liens d’achat : le nom ne peut pas imiter Tala DZ', () => {
  const { lireLiensAchat } = require('../../utils/venteEnLigne');
  const url = 'https://www.amazon.fr/dp/123';
  it.each(['Acheter sur Tala DZ Boutique', 'taladz', 'THALA-DZ', 'ثالا', 'Тala DZ'])('« %s » refusé', (libelle) => {
    expect(() => lireLiensAchat([{ libelle, url }])).toThrow(/Tala DZ/);
  });
  it('noms ordinaires acceptés', () => {
    expect(lireLiensAchat([{ libelle: 'Amazon', url }, { libelle: 'Librairie Tala', url: 'https://librairie.dz/x' }]))
      .toEqual([{ libelle: 'Amazon', url }, { libelle: 'Librairie Tala', url: 'https://librairie.dz/x' }]);
  });
});

describe('Copie des photos Wikimedia : sans redirection, taille vérifiée avant téléchargement', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../migrations/20261239-photos-wikimedia-reprise.js'), 'utf8');
  it('redirect error et content-length', () => {
    expect(src).toMatch(/redirect: 'error'/);
    expect(src).toMatch(/content-length/);
  });
});
