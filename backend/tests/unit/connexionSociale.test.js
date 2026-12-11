/**
 * Connexion avec Google / Facebook (2026-12-05). Anti-retour sécurité :
 * - Google : signature, destinataire (notre identifiant client), émetteur et expiration vérifiés ; faux jeton refusé ;
 * - Facebook : jeton émis pour NOTRE application seulement ; adresse jamais considérée certifiée ;
 * - compte existant relié seulement si l'adresse est certifiée (Google) ; comptes de l'équipe refusés ;
 * - nouveau compte : conditions et âge exigés ; adresse Facebook → vérification par e-mail, pas de session ;
 * - identifiants Google / Facebook jamais renvoyés (DTO, portée par défaut) ; colonnes migration = modèle.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'secret-de-test';
jest.mock('../../services/emailService', () => ({ sendCompteRelie: jest.fn(async () => ({ success: true })) }));
jest.mock('../../utils/sessionCache', () => ({ invalidateUserSession: jest.fn(async () => {}), noterSessionsCoupees: jest.fn(async () => {}) }));

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const Sequelize = require('sequelize');
const sociale = require('../../services/auth/connexionSociale');
const UserService = require('../../services/user/userService');
const UserDTO = require('../../dto/user/userDTO');

const CLIENT = 'client-test.apps.googleusercontent.com';
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const autre = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };

const reponse = (corps, status = 200, entetes = {}) => ({
  ok: status < 400, status, json: async () => corps, headers: { get: (k) => entetes[k.toLowerCase()] || null },
});
const jetonGoogle = (charge = {}, { cle = privateKey, kid = 'k1' } = {}) => jwt.sign(
  { sub: '1234567890', email: 'Amel@Gmail.com', email_verified: true, given_name: 'Amel', family_name: 'B', ...charge },
  cle, { algorithm: 'RS256', keyid: kid, audience: CLIENT, issuer: 'https://accounts.google.com', expiresIn: '5m' },
);

beforeEach(() => {
  sociale._viderCles();
  process.env.GOOGLE_CLIENT_ID = CLIENT;
  process.env.FACEBOOK_APP_ID = '111';
  process.env.FACEBOOK_APP_SECRET = 'secret-fb';
  global.fetch = jest.fn(async (url) => {
    if (String(url).startsWith('https://www.googleapis.com/oauth2/v3/certs')) return reponse({ keys: [jwk] }, 200, { 'cache-control': 'max-age=600' });
    throw new Error(`adresse inattendue ${url}`);
  });
});

describe('vérification Google', () => {
  test('jeton valide : profil, adresse en minuscules et certifiée', async () => {
    const p = await sociale.verifierJeton('google', jetonGoogle());
    expect(p).toEqual({ fournisseur: 'google', id: '1234567890', email: 'amel@gmail.com', emailVerifie: true, prenom: 'Amel', nom: 'B' });
  });
  test('refus : autre destinataire, signé par une autre clé, expiré, autre émetteur', async () => {
    const autreClient = jwt.sign({ sub: '1' }, privateKey, { algorithm: 'RS256', keyid: 'k1', audience: 'autre-site', issuer: 'accounts.google.com' });
    await expect(sociale.verifierJeton('google', autreClient)).rejects.toMatchObject({ statusCode: 401 });
    await expect(sociale.verifierJeton('google', jetonGoogle({}, { cle: autre.privateKey }))).rejects.toMatchObject({ statusCode: 401 });
    const expire = jwt.sign({ sub: '1', exp: Math.floor(Date.now() / 1000) - 60 }, privateKey, { algorithm: 'RS256', keyid: 'k1', audience: CLIENT, issuer: 'accounts.google.com' });
    await expect(sociale.verifierJeton('google', expire)).rejects.toMatchObject({ statusCode: 401 });
    const faux = jwt.sign({ sub: '1' }, privateKey, { algorithm: 'RS256', keyid: 'k1', audience: CLIENT, issuer: 'https://pirate.example' });
    await expect(sociale.verifierJeton('google', faux)).rejects.toMatchObject({ statusCode: 401 });
  });
  test('refus : jeton signé avec un secret partagé (HS256) ou clé inconnue', async () => {
    const hs = jwt.sign({ sub: '1' }, 'x', { algorithm: 'HS256', keyid: 'k1', audience: CLIENT, issuer: 'accounts.google.com' });
    await expect(sociale.verifierJeton('google', hs)).rejects.toMatchObject({ statusCode: 401 });
    await expect(sociale.verifierJeton('google', jetonGoogle({}, { kid: 'inconnue' }))).rejects.toMatchObject({ statusCode: 401 });
  });
  test('adresse non certifiée par Google : emailVerifie faux', async () => {
    expect((await sociale.verifierJeton('google', jetonGoogle({ email_verified: false }))).emailVerifie).toBe(false);
  });
  test('audit V14 S1 : Google ne certifie que ses adresses (@gmail.com, @googlemail.com, domaine Workspace « hd »)', async () => {
    const certifie = async (charge) => (await sociale.verifierJeton('google', jetonGoogle(charge))).emailVerifie;
    // Adresse d'entreprise sans « hd » : vérifiée un jour par Google, mais a pu changer de propriétaire
    expect(await certifie({ email: 'contact@galerie-x.dz' })).toBe(false);
    expect(await certifie({ email: 'contact@galerie-x.dz', hd: 'autre.dz' })).toBe(false);
    expect(await certifie({ email: 'x@gmail.com.pirate.dz' })).toBe(false);
    expect(await certifie({ email: 'contact@galerie-x.dz', hd: 'galerie-x.dz' })).toBe(true);
    expect(await certifie({ email: 'amel@googlemail.com' })).toBe(true);
    expect(await certifie({ email: 'amel@gmail.com', email_verified: 'true' })).toBe(true);
  });
  test('audit V14 S2 : clé inconnue (faux jeton) → clés de Google rechargées une fois par minute au plus', async () => {
    let maintenant = 1_000_000_000_000;
    const horloge = jest.spyOn(Date, 'now').mockImplementation(() => maintenant);
    try {
      await sociale.verifierJeton('google', jetonGoogle());
      expect(global.fetch).toHaveBeenCalledTimes(1);
      for (let i = 0; i < 5; i++) {
        await expect(sociale.verifierJeton('google', jetonGoogle({}, { kid: `invente-${i}` }))).rejects.toMatchObject({ statusCode: 401 });
      }
      expect(global.fetch).toHaveBeenCalledTimes(1);
      maintenant += 61 * 1000;
      await expect(sociale.verifierJeton('google', jetonGoogle({}, { kid: 'invente' }))).rejects.toMatchObject({ statusCode: 401 });
      expect(global.fetch).toHaveBeenCalledTimes(2);
      // Le vrai jeton passe toujours, sans nouvel appel
      await sociale.verifierJeton('google', jetonGoogle());
      expect(global.fetch).toHaveBeenCalledTimes(2);
    } finally {
      horloge.mockRestore();
    }
  });
  test('audit V14 S2 : demandes simultanées → un seul téléchargement des clés', async () => {
    await Promise.all([1, 2, 3].map(() => sociale.verifierJeton('google', jetonGoogle())));
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
  test('audit V14 S2 : Google ne répond pas → pas de nouvel essai avant une minute', async () => {
    global.fetch = jest.fn(async () => { throw new Error('panne'); });
    await expect(sociale.verifierJeton('google', jetonGoogle())).rejects.toMatchObject({ statusCode: 503 });
    await expect(sociale.verifierJeton('google', jetonGoogle())).rejects.toMatchObject({ statusCode: 503 });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
  test('sans réglage : fournisseur inactif, bouton caché', async () => {
    delete process.env.GOOGLE_CLIENT_ID;
    await expect(sociale.verifierJeton('google', jetonGoogle())).rejects.toMatchObject({ code: 'FOURNISSEUR_INACTIF' });
    expect(sociale.configPublique().google).toBeNull();
  });
});

describe('vérification Facebook', () => {
  const brancher = ({ appId = '111', valide = true, moi = { id: '99', first_name: 'Nadia', last_name: 'K', email: 'n@example.com' } } = {}) => {
    global.fetch = jest.fn(async (url) => {
      const u = new URL(url);
      if (u.pathname.endsWith('/debug_token')) {
        expect(u.searchParams.get('access_token')).toBe('111|secret-fb');
        return reponse({ data: { is_valid: valide, app_id: appId, user_id: '99' } });
      }
      if (u.pathname.endsWith('/me')) {
        expect(u.searchParams.get('appsecret_proof')).toBe(crypto.createHmac('sha256', 'secret-fb').update(u.searchParams.get('access_token')).digest('hex'));
        return reponse(moi);
      }
      throw new Error('inattendu');
    });
  };
  const JETON = 'EAAB'.padEnd(40, 'x');
  test('jeton valide pour notre application : profil, adresse NON certifiée', async () => {
    brancher();
    expect(await sociale.verifierJeton('facebook', JETON)).toEqual({ fournisseur: 'facebook', id: '99', email: 'n@example.com', emailVerifie: false, prenom: 'Nadia', nom: 'K' });
  });
  test('audit V14 S2 : jeton de forme impossible → refusé sans appeler Facebook', async () => {
    brancher();
    await expect(sociale.verifierJeton('facebook', `${JETON}<script>`)).rejects.toMatchObject({ statusCode: 401 });
    await expect(sociale.verifierJeton('facebook', `${JETON} x`)).rejects.toMatchObject({ statusCode: 401 });
    expect(global.fetch).not.toHaveBeenCalled();
  });
  test('jeton émis pour une autre application, ou invalide : refusé', async () => {
    brancher({ appId: '222' });
    await expect(sociale.verifierJeton('facebook', JETON)).rejects.toMatchObject({ statusCode: 401 });
    brancher({ valide: false });
    await expect(sociale.verifierJeton('facebook', JETON)).rejects.toMatchObject({ statusCode: 401 });
  });
  test('sans clé secrète : Facebook inactif (bouton caché, jamais le secret dans la configuration publique)', async () => {
    delete process.env.FACEBOOK_APP_SECRET;
    expect(sociale.configPublique().facebook).toBeNull();
    await expect(sociale.verifierJeton('facebook', JETON)).rejects.toMatchObject({ code: 'FOURNISSEUR_INACTIF' });
    process.env.FACEBOOK_APP_SECRET = 'secret-fb';
    expect(JSON.stringify(sociale.configPublique())).not.toContain('secret-fb');
  });
});

describe('règles du compte', () => {
  const fabriquer = ({ parFournisseur = null, parEmail = null } = {}) => {
    const crees = [];
    const repository = {
      findByFournisseur: jest.fn(async () => parFournisseur),
      findByEmail: jest.fn(async () => parEmail),
      withTransaction: (f) => f({}),
      create: jest.fn(async (v) => { const u = { id_user: 50, ...v }; crees.push(u); return u; }),
    };
    const service = new UserService(repository, {});
    service.models = { SessionConnexion: { couper: jest.fn(async () => 1) }, EmailVerification: { invalidateUserTokens: jest.fn(async () => {}) } };
    service._ouvrirSession = jest.fn(async (u) => ({ user: u, token: 't', refreshToken: 'r' }));
    service._envoyerVerificationEmail = jest.fn();
    return { service, repository, crees };
  };
  const compte = (extra = {}) => ({ id_user: 7, email: 'amel@example.com', statut: 'actif', email_verifie: false, accepte_conditions: true, Roles: [], update: jest.fn(async function (v) { Object.assign(this, v); }), ...extra });
  const GOOGLE = { fournisseur: 'google', id: 'g1', email: 'amel@example.com', emailVerifie: true, prenom: 'Amel', nom: 'B' };
  const FACEBOOK = { fournisseur: 'facebook', id: 'f1', email: 'amel@example.com', emailVerifie: false, prenom: 'Amel', nom: 'B' };

  test('compte vérifié + adresse certifiée par Google : relié, connecté, rien d’autre ne change', async () => {
    const u = compte({ email_verifie: true });
    const { service } = fabriquer({ parEmail: u });
    const r = await service.connexionSociale(GOOGLE);
    expect(u.update).toHaveBeenCalledWith({ google_id: 'g1' });
    expect(service.models.SessionConnexion.couper).not.toHaveBeenCalled();
    expect(r).toMatchObject({ token: 't', nouveau: false });
    // Audit V14 S1 : la personne est prévenue par e-mail de toute liaison
    expect(require('../../services/emailService').sendCompteRelie).toHaveBeenCalledWith(u, 'google');
  });
  test('audit V14 S1 : connexion d’un compte DÉJÀ relié → pas d’e-mail de liaison', async () => {
    const emailService = require('../../services/emailService');
    emailService.sendCompteRelie.mockClear();
    const u = compte({ email_verifie: true, google_id: 'g1' });
    const { service } = fabriquer({ parFournisseur: u });
    await service.connexionSociale(GOOGLE);
    expect(emailService.sendCompteRelie).not.toHaveBeenCalled();
  });
  test('compte JAMAIS vérifié (créé d’avance par un tiers ?) : repris par Google — ancien mot de passe et connexions coupés (audit V13)', async () => {
    const u = compte({ password: 'hash-du-tiers', facebook_id: 'fb-du-tiers' });
    const { service } = fabriquer({ parEmail: u });
    const r = await service.connexionSociale(GOOGLE);
    const maj = u.update.mock.calls[0][0];
    expect(maj).toMatchObject({ google_id: 'g1', facebook_id: null, email_verifie: true, refresh_token: null });
    expect(maj.password).toMatch(/^\$2[aby]\$/);
    expect(maj.password).not.toBe('hash-du-tiers');
    expect(maj.password_changed_at).toBeInstanceOf(Date);
    expect(service.models.SessionConnexion.couper).toHaveBeenCalledWith({ id_user: 7 }, expect.anything());
    expect(service.models.EmailVerification.invalidateUserTokens).toHaveBeenCalledWith(7);
    expect(r).toMatchObject({ token: 't', nouveau: false });
  });
  test('compte banni ou suspendu : refusé AVANT toute écriture (audit V13)', async () => {
    const u = compte({ statut: 'suspendu' });
    const { service } = fabriquer({ parEmail: u });
    await expect(service.connexionSociale(GOOGLE)).rejects.toMatchObject({ statusCode: 403 });
    expect(u.update).not.toHaveBeenCalled();
  });
  test('compte importé par un organisateur (conditions jamais acceptées) : accord demandé, puis enregistré (audit V13)', async () => {
    const u = compte({ email_verifie: true, accepte_conditions: false });
    const { service } = fabriquer({ parEmail: u });
    // Code distinct d'un nouveau compte : l'écran ne dit pas « un compte va être créé » (audit V14 M11)
    await expect(service.connexionSociale(GOOGLE)).rejects.toMatchObject({ code: 'CONDITIONS_A_ACCEPTER' });
    expect(u.update).not.toHaveBeenCalled();
    await service.connexionSociale(GOOGLE, { accepteConditions: true, attesteAgeMinimum: true });
    expect(u.update.mock.calls[0][0]).toMatchObject({ google_id: 'g1', accepte_conditions: true });
  });
  test('compte existant + Facebook (adresse non certifiée) : refusé, rien n’est relié', async () => {
    const u = compte({ email_verifie: true });
    const { service } = fabriquer({ parEmail: u });
    await expect(service.connexionSociale(FACEBOOK)).rejects.toMatchObject({ code: 'COMPTE_EXISTANT', statusCode: 409 });
    expect(u.update).not.toHaveBeenCalled();
  });
  test('compte existant déjà relié à un AUTRE compte Google : refusé', async () => {
    const u = compte({ google_id: 'autre' });
    const { service } = fabriquer({ parEmail: u });
    await expect(service.connexionSociale(GOOGLE)).rejects.toMatchObject({ code: 'COMPTE_EXISTANT' });
    expect(u.update).not.toHaveBeenCalled();
  });
  test('comptes de l’équipe (administration, modération) : jamais par Google / Facebook', async () => {
    for (const nom_role of ['Administrateur', 'Moderateur']) {
      const u = compte({ email_verifie: true, Roles: [{ nom_role }] });
      const { service } = fabriquer({ parEmail: u });
      await expect(service.connexionSociale(GOOGLE)).rejects.toMatchObject({ code: 'CONNEXION_EQUIPE' });
      expect(u.update).not.toHaveBeenCalled();
      const { service: s2 } = fabriquer({ parFournisseur: u });
      await expect(s2.connexionSociale(GOOGLE)).rejects.toMatchObject({ code: 'CONNEXION_EQUIPE' });
    }
  });
  test('compte relié mais suspendu ou pro en attente : mêmes refus que la connexion par mot de passe', async () => {
    const { service } = fabriquer({ parFournisseur: compte({ email_verifie: true, statut: 'suspendu' }) });
    await expect(service.connexionSociale(GOOGLE)).rejects.toMatchObject({ statusCode: 403 });
    const { service: s2 } = fabriquer({ parFournisseur: compte({ email_verifie: true, statut: 'en_attente_validation' }) });
    await expect(s2.connexionSociale(GOOGLE)).rejects.toMatchObject({ code: 'COMPTE_EN_ATTENTE' });
  });
  test('nouveau compte : conditions et âge exigés', async () => {
    const { service, crees } = fabriquer();
    await expect(service.connexionSociale(GOOGLE)).rejects.toMatchObject({ code: 'CONDITIONS_REQUISES' });
    await expect(service.connexionSociale(GOOGLE, { accepteConditions: true })).rejects.toMatchObject({ code: 'CONDITIONS_REQUISES' });
    expect(crees).toHaveLength(0);
  });
  test('nouveau compte Google : visiteur actif, vérifié, relié, connecté ; mot de passe aléatoire haché', async () => {
    const { service, crees } = fabriquer();
    const r = await service.connexionSociale(GOOGLE, { accepteConditions: true, attesteAgeMinimum: true, ip: '1.2.3.4' });
    expect(crees[0]).toMatchObject({ email: 'amel@example.com', google_id: 'g1', email_verifie: true, id_type_user: 1, statut: 'actif', accepte_conditions: true, ip_inscription: '1.2.3.4' });
    expect(crees[0].password).toMatch(/^\$2[aby]\$/);
    expect(r).toMatchObject({ nouveau: true, token: 't' });
  });
  test('nouveau compte Facebook : e-mail de vérification, pas de session', async () => {
    const { service, crees } = fabriquer();
    const r = await service.connexionSociale(FACEBOOK, { accepteConditions: true, attesteAgeMinimum: true });
    expect(crees[0]).toMatchObject({ facebook_id: 'f1', email_verifie: false });
    expect(r).toEqual({ verificationEnvoyee: true, email: 'amel@example.com' });
    expect(service._envoyerVerificationEmail).toHaveBeenCalledWith(50);
    expect(service._ouvrirSession).not.toHaveBeenCalled();
  });
  test('sans adresse e-mail (Facebook sans autorisation) : inscription par le formulaire', async () => {
    const { service } = fabriquer();
    await expect(service.connexionSociale({ ...FACEBOOK, email: null }, { accepteConditions: true, attesteAgeMinimum: true })).rejects.toMatchObject({ code: 'EMAIL_REQUIS' });
  });
});

describe('données', () => {
  test('identifiants Google / Facebook jamais renvoyés', () => {
    const json = UserDTO.fromEntity({ id_user: 1, email: 'a@b.c', google_id: 'g', facebook_id: 'f' }).toJSON('fr');
    expect(json).not.toHaveProperty('google_id');
    expect(json).not.toHaveProperty('facebook_id');
    const seq = new Sequelize('sqlite::memory:', { logging: false, dialectModule: {} });
    const User = require('../../models/users/user')(seq);
    expect(User.options.defaultScope.attributes.exclude).toEqual(expect.arrayContaining(['google_id', 'facebook_id']));
  });
  test('migration : deux colonnes et deux index uniques, rejouable', async () => {
    const migration = require('../../migrations/20261243-user-connexion-sociale');
    const ajout = [];
    const index = [];
    const qi = { sequelize: { query: async () => [[]] }, addColumn: (t, c) => ajout.push(c), addIndex: (t, c, o) => index.push(o) };
    await migration.up(qi, Sequelize);
    expect(ajout).toEqual(['google_id', 'facebook_id']);
    expect(index.every((o) => o.unique)).toBe(true);
    const seq = new Sequelize('sqlite::memory:', { logging: false, dialectModule: {} });
    const User = require('../../models/users/user')(seq);
    for (const c of ajout) expect(User.rawAttributes).toHaveProperty(c);
  });
});

describe('limites et e-mail (audit V13)', () => {
  const fs = require('fs');
  const path = require('path');
  test('création de compte par Google / Facebook : comptée comme une inscription ; demande d’accord non comptée comme un échec', () => {
    const app = fs.readFileSync(path.join(__dirname, '../../app.js'), 'utf8');
    expect(app).toMatch(/connexion-sociale', rateLimitMiddleware\.endpointLimiters\.connexionSociale,\s*\(req, res, next\) => \(req\.body\?\.accepte_conditions \? rateLimitMiddleware\.endpointLimiters\.register/);
    const ctrl = fs.readFileSync(path.join(__dirname, '../../controllers/authController.js'), 'utf8');
    expect(ctrl).toContain("if (error?.code === 'CONDITIONS_REQUISES' || error?.code === 'CONDITIONS_A_ACCEPTER') res.locals.accordDemande = true;");
  });
  test('e-mail de vérification d’un compte créé avec Facebook : la personne est prévenue', () => {
    const gabarit = fs.readFileSync(path.join(__dirname, '../../templates/emails/user-verification.html'), 'utf8');
    expect(gabarit).toMatch(/\{\{#if viaFacebook\}\}[\s\S]*ne cliquez pas[\s\S]*\{\{\/if\}\}/);
  });
});
