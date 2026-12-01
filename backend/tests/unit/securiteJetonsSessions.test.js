/**
 * Sécurité 6 et 7 (analyse du 2026-11-30, accord de la responsable le 2026-12-01) :
 * 6. les liens envoyés par e-mail ne sont plus enregistrés en clair (empreinte sha256 ; invitation :
 *    copie chiffrée, illisible sans le secret du serveur) ;
 * 7. une connexion coupée (autre appareil déconnecté, jeton volé détecté…) n'ouvre plus rien, tout de
 *    suite, et non plus jusqu'à 1 h après.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'secret-de-test-assez-long-pour-hs256-0123456789';

const mockMemoire = new Map();
const mockRedis = {
  get: jest.fn(async (k) => mockMemoire.get(k) ?? null),
  setEx: jest.fn(async (k, _ttl, v) => { mockMemoire.set(k, v); }),
  del: jest.fn(async () => 1),
};
jest.mock('../../utils/redisClient', () => ({
  getClient: jest.fn(() => mockRedis),
  getRedisClient: jest.fn(() => mockRedis),
  isReady: jest.fn(() => true),
}));

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { empreinteJeton, chiffrerJeton, dechiffrerJeton } = require('../../utils/jetonLien');
const initVerification = require('../../models/misc/emailVerification');
const initSession = require('../../models/users/sessionConnexion');
const { dureeJetonAcces, cleSessionCoupee } = require('../../utils/sessionCache');

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

describe('6 : liens envoyés par e-mail', () => {
  const modele = ({ trouve = null } = {}) => {
    const lignes = [];
    const define = jest.fn(() => ({
      update: jest.fn(async () => [0]),
      create: jest.fn(async (data) => { const l = { dataValues: { ...data } }; lignes.push(data); Object.defineProperty(l, 'token', { get: () => l.dataValues.token }); l.metadata = data.metadata; return l; }),
      findOne: jest.fn(async () => trouve),
    }));
    const M = initVerification({ define, models: {} });
    return { M, lignes };
  };

  test('empreinte et copie chiffrée : relue avec le secret, illisible abîmée', () => {
    const jeton = crypto.randomBytes(32).toString('hex');
    expect(empreinteJeton(jeton)).toBe(sha(jeton));
    const copie = chiffrerJeton(jeton);
    expect(copie).not.toContain(jeton);
    expect(dechiffrerJeton(copie)).toBe(jeton);
    const abimee = copie.slice(0, -4) + (copie.endsWith('AAAA') ? 'BBBB' : 'AAAA');
    expect(dechiffrerJeton(abimee)).toBeNull();
    expect(dechiffrerJeton('n’importe quoi')).toBeNull();
    expect(dechiffrerJeton(undefined)).toBeNull();
  });

  test('la base reçoit l’empreinte ; le lien reçoit le jeton', async () => {
    const { M, lignes } = modele();
    const cree = await M.createVerificationToken(5, 'password_reset');
    expect(cree.token).toMatch(/^[a-f0-9]{64}$/);
    expect(lignes[0].token).toBe(sha(cree.token));
    expect(lignes[0].token).not.toBe(cree.token);
    expect(lignes[0].metadata).toBeNull();
  });

  test('invitation : copie chiffrée gardée, renvoyable telle quelle', async () => {
    const { M, lignes } = modele();
    const cree = await M.createVerificationToken(5, 'password_reset', { invitation: true }, null, 192);
    expect(lignes[0].metadata.invitation).toBe(true);
    expect(dechiffrerJeton(lignes[0].metadata.jeton_chiffre)).toBe(cree.token);

    const ligne = { token: lignes[0].token, metadata: lignes[0].metadata, dataValues: { token: lignes[0].token } };
    const { M: M2 } = modele({ trouve: ligne });
    const lien = await M2.lienActif(5, 'password_reset');
    expect(lien.dataValues.token).toBe(cree.token);
  });

  test('lien actif sans copie lisible (ancien lien, autre type) : null, un nouveau lien sera créé', async () => {
    const jeton = crypto.randomBytes(32).toString('hex');
    for (const metadata of [null, { invitation: true }, { invitation: true, jeton_chiffre: chiffrerJeton('autre') }]) {
      const { M } = modele({ trouve: { token: sha(jeton), metadata, dataValues: {} } });
      expect(await M.lienActif(5, 'password_reset')).toBeNull();
    }
  });

  test('vérification : cherchée par l’empreinte', async () => {
    const { M } = modele();
    const jeton = crypto.randomBytes(32).toString('hex');
    await M.verifyToken(jeton, 'password_reset');
    const appels = M.findOne.mock.calls;
    expect(appels[0][0].where.token).toBe(sha(jeton));
  });

  test('migration : empreinte de chaque lien, copie chiffrée des invitations encore valables', async () => {
    const valable = crypto.randomBytes(32).toString('hex');
    const ancien = crypto.randomBytes(32).toString('hex');
    const verif = crypto.randomBytes(32).toString('hex');
    const demain = new Date(Date.now() + 86400000);
    const lignes = [
      { id: 1, token: valable, metadata: JSON.stringify({ invitation: true }), used_at: null, expires_at: demain },
      { id: 2, token: ancien, metadata: { invitation: true }, used_at: new Date(), expires_at: demain },
      { id: 3, token: verif, metadata: null, used_at: null, expires_at: demain },
    ];
    const ecrits = [];
    const sequelize = {
      query: jest.fn(async (sql, o) => (sql.startsWith('SELECT') ? [lignes] : ecrits.push({ ...o.replacements, sql }))),
      transaction: async (fn) => fn('T'),
    };
    const addColumn = jest.fn();
    await require('../../migrations/20261240-empreinte-jetons-email').up(
      { sequelize, describeTable: async () => ({ token: {} }), addColumn },
      { BOOLEAN: 'BOOLEAN' }
    );
    expect(addColumn).toHaveBeenCalledWith('email_verifications', 'empreinte', expect.objectContaining({ defaultValue: false }));
    // Seulement les lignes pas encore converties, et chacune marquée convertie
    expect(sequelize.query.mock.calls[0][0]).toMatch(/WHERE empreinte = 0/);
    ecrits.forEach((e) => expect(e.sql).toMatch(/empreinte = 1/));
    expect(ecrits.map((e) => e.token)).toEqual([sha(valable), sha(ancien), sha(verif)]);
    expect(dechiffrerJeton(JSON.parse(ecrits[0].metadata).jeton_chiffre)).toBe(valable);
    expect(JSON.parse(ecrits[0].metadata).invitation).toBe(true);
    expect(ecrits[1].metadata).toBeUndefined();
    expect(ecrits[2].metadata).toBeUndefined();
  });

  test('nouvelle ligne marquée « empreinte » ; lignes de l’ancien code converties au démarrage', async () => {
    const { M, lignes } = modele();
    await M.createVerificationToken(5, 'email_verification');
    expect(lignes[0].empreinte).toBe(true);
    const query = jest.fn(async () => [{ affectedRows: 2 }]);
    M.sequelize = { query };
    expect(await M.rattraperJetonsEnClair()).toBe(2);
    expect(query.mock.calls[0][0]).toBe('UPDATE email_verifications SET token = SHA2(token, 256), empreinte = 1 WHERE empreinte = 0');
    // Le serveur le fait avant de répondre
    expect(fs.readFileSync(path.join(__dirname, '../../app.js'), 'utf8')).toMatch(/EmailVerification\?\.rattraperJetonsEnClair\?\.\(\)/);
    // Seul createVerificationToken crée des liens (sinon une empreinte non marquée serait hachée deux fois)
    const racine = path.join(__dirname, '../..');
    const fichiers = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
      const q = path.join(d, e.name);
      return e.isDirectory() ? fichiers(q) : (e.name.endsWith('.js') ? [q] : []);
    });
    const createurs = ['services', 'controllers', 'routes', 'repositories', 'utils']
      .flatMap((d) => fichiers(path.join(racine, d)))
      .filter((f) => /EmailVerification\.(create|bulkCreate|upsert)\(/.test(fs.readFileSync(f, 'utf8')));
    expect(createurs).toEqual([]);
  });

  test('compte jamais activé : lien « mot de passe oublié » renvoyable ; sinon pas de copie', async () => {
    const { M, lignes } = modele();
    const cree = await M.createVerificationToken(5, 'password_reset', { renvoyable: true });
    expect(dechiffrerJeton(lignes[0].metadata.jeton_chiffre)).toBe(cree.token);
  });

  test('mot de passe oublié, lien non renvoyable : un nouveau lien au plus toutes les 15 minutes', async () => {
    jest.resetModules();
    const premiere = jest.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    jest.doMock('../../services/quotaEmail', () => ({ premiereFoisPendant: premiere }));
    jest.doMock('../../services/emailService', () => ({ sendPasswordResetEmail: jest.fn(async () => ({ success: true })) }));
    const Service = require('../../services/emailVerificationService');
    const user = { id_user: 9, email: 'a@example.com', email_verifie: false, accepte_conditions: false };
    const EmailVerification = {
      hasActiveToken: jest.fn(async () => true),
      lienActif: jest.fn(async () => null),
      createVerificationToken: jest.fn(async () => ({ token: 'x'.repeat(64), destroy: jest.fn() })),
    };
    const s = new Service({ User: { findOne: jest.fn(async () => user) }, EmailVerification });
    s.models = { User: { findOne: jest.fn(async () => user) }, EmailVerification };
    await s.requestPasswordReset('a@example.com', '1.2.3.4');
    await s.requestPasswordReset('a@example.com', '1.2.3.4');
    expect(EmailVerification.createVerificationToken).toHaveBeenCalledTimes(1);
    expect(EmailVerification.createVerificationToken).toHaveBeenCalledWith(9, 'password_reset', { renvoyable: true }, '1.2.3.4');
    expect(premiere).toHaveBeenCalledWith('reinit-renvoi:9', 900);
  });

  test('export des données : ni empreinte ni copie chiffrée', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../services/user/userService.js'), 'utf8');
    expect(src).toMatch(/\['verifications_email', models\.EmailVerification, \{ id_user: userId \}, \['token'\]\]/);
    expect(src).toMatch(/jeton_chiffre: _retire/);
  });
});

describe('7 : connexion coupée = accès refusé tout de suite', () => {
  beforeEach(() => { mockMemoire.clear(); jest.clearAllMocks(); });

  const modeleSession = (ids) => {
    const define = jest.fn(() => ({
      findAll: jest.fn(async () => ids.map((id_session) => ({ id_session }))),
      destroy: jest.fn(async () => ids.length),
    }));
    return initSession({ define });
  };

  test('durée de la note = vie d’un jeton d’accès', () => {
    expect(dureeJetonAcces('1h')).toBe(3600);
    expect(dureeJetonAcces('15m')).toBe(900);
    expect(dureeJetonAcces('900')).toBe(900);
    expect(dureeJetonAcces('illisible')).toBe(3600);
    expect(dureeJetonAcces('30d')).toBe(7 * 86400);
  });

  test('couper : supprime et note chaque connexion', async () => {
    const S = modeleSession([4, 9]);
    expect(await S.couper({ id_user: 3 })).toBe(2);
    expect(S.destroy).toHaveBeenCalledWith({ where: { id_session: [4, 9] } });
    expect(mockRedis.setEx).toHaveBeenCalledWith(cleSessionCoupee(4), 3600, '1');
    expect(mockRedis.setEx).toHaveBeenCalledWith(cleSessionCoupee(9), 3600, '1');
  });

  test('dans une transaction : notée seulement après validation', async () => {
    const S = modeleSession([4]);
    const apres = [];
    const transaction = { afterCommit: (fn) => apres.push(fn) };
    await S.couper({ id_user: 3 }, { transaction });
    expect(S.destroy).toHaveBeenCalledWith({ where: { id_session: [4] }, transaction });
    expect(mockRedis.setEx).not.toHaveBeenCalled();
    await apres[0]();
    expect(mockRedis.setEx).toHaveBeenCalledWith(cleSessionCoupee(4), 3600, '1');
  });

  test('aucune connexion : rien à noter', async () => {
    const S = modeleSession([]);
    expect(await S.couper({ id_user: 3 })).toBe(0);
    expect(S.destroy).not.toHaveBeenCalled();
  });

  test('jeton d’une connexion coupée : 401 ; connexion ouverte : accès', async () => {
    const { signAccessToken } = require('../../utils/jwtHelper');
    const user = { id_user: 12, statut: 'actif', email_verifie: true, accepte_conditions: true, id_type_user: 1, Roles: [] };
    mockMemoire.set('user:session:12', JSON.stringify(user));
    const { authenticate } = require('../../middlewares/authMiddleware')({ User: { findByPk: jest.fn(async () => user) } });
    const appel = async (sid) => {
      const { token } = signAccessToken({ userId: 12, sid }, { subject: 12 });
      const req = { cookies: { access_token: token }, headers: {}, t: (k) => k, method: 'GET', path: '/x', originalUrl: '/x' };
      const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json: jest.fn() };
      const next = jest.fn();
      await authenticate(req, res, next);
      return { res, next };
    };
    const ouverte = await appel(77);
    expect(ouverte.next).toHaveBeenCalled();
    mockMemoire.set(cleSessionCoupee(77), '1');
    const coupee = await appel(77);
    expect(coupee.next).not.toHaveBeenCalled();
    expect(coupee.res.statusCode).toBe(401);
  });

  test('anti-retour : aucune connexion fermée sans passer par couper()', () => {
    const racine = path.join(__dirname, '../..');
    const fichiers = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(d, e.name);
      return e.isDirectory() ? fichiers(p) : (e.name.endsWith('.js') ? [p] : []);
    });
    const fautifs = ['services', 'controllers', 'routes', 'repositories', 'middlewares', 'utils']
      .flatMap((d) => fichiers(path.join(racine, d)))
      .filter((f) => /SessionConnexion\??\.destroy\(/.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(racine, f));
    expect(fautifs).toEqual([]);
  });
});
