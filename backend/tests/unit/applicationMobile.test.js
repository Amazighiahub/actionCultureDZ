/**
 * Application mobile Tala DZ (demande de la responsable, 2026-12-04) : dépôt séparé, mêmes données par
 * le serveur. Anti-retour :
 * - sites et villages proches : tous les sites (avant : 500 plus récents), triés, avec la distance ;
 * - écriture depuis l'application (sans Origin, sans cookie, « X-Client: taladz-mobile ») permise,
 *   SANS rien ouvrir aux navigateurs (Origin ou cookie de connexion → règles du site inchangées) ;
 * - clés de connexion dans la réponse pour l'application seulement, jamais pour un navigateur ;
 * - adresse stable /api/v1.
 */
const ORIGINAL_ENV = { ...process.env };
const fs = require('fs');
const path = require('path');

afterAll(() => { process.env = ORIGINAL_ENV; });

const { estClientNatif } = require('../../utils/clientNatif');
const appli = (extra = {}) => ({ headers: { 'x-client': 'taladz-mobile', ...extra } });

describe('reconnaître l’application', () => {
  test('sans Origin, sans cookie de connexion, avec X-Client : application', () => {
    expect(estClientNatif(appli())).toBe(true);
    expect(estClientNatif(appli({ cookie: 'csrf_token=abc; i18next=fr' }))).toBe(true);
  });
  test('navigateur (Origin), cookie de connexion ou sans X-Client : non', () => {
    expect(estClientNatif(appli({ origin: 'https://taladz.com' }))).toBe(false);
    expect(estClientNatif(appli({ origin: 'https://piege.example' }))).toBe(false);
    expect(estClientNatif(appli({ cookie: 'access_token=x' }))).toBe(false);
    expect(estClientNatif(appli({ cookie: 'a=1; refresh_token=y' }))).toBe(false);
    expect(estClientNatif({ headers: {} })).toBe(false);
    expect(estClientNatif({ headers: { 'x-client': 'autre' } })).toBe(false);
  });
});

describe('CORS en production', () => {
  const charger = () => {
    process.env.NODE_ENV = 'production';
    process.env.FRONTEND_URL = 'https://taladz.com';
    delete process.env.CORS_ALLOW_NO_ORIGIN;
    jest.resetModules();
    return require('../../middlewares/corsMiddleware');
  };
  const decider = (mod, headers, method = 'POST') => new Promise((resolve) => {
    const req = { headers, header: (n) => headers[n.toLowerCase()], get: (n) => headers[n.toLowerCase()], method, originalUrl: '/api/parcours', url: '/api/parcours', ip: '1.2.3.4', socket: {} };
    mod._internal.corsOptionsDelegate(req, (err, opts) => resolve(!err && !!opts));
  });

  test('application : écriture permise ; sans X-Client ou avec cookie de connexion : refusée', async () => {
    const mod = charger();
    expect(await decider(mod, { 'x-client': 'taladz-mobile' })).toBe(true);
    expect(await decider(mod, {})).toBe(false);
    expect(await decider(mod, { 'x-client': 'taladz-mobile', cookie: 'access_token=x' })).toBe(false);
    expect(await decider(mod, { origin: 'https://piege.example', 'x-client': 'taladz-mobile' })).toBe(false);
  });
});

describe('CSRF', () => {
  const { csrfVerifier } = require('../../middlewares/csrfMiddleware');
  const passer = (req) => { const next = jest.fn(); const res = { status: jest.fn(() => res), json: jest.fn() }; csrfVerifier(req, res, next); return next.mock.calls.length === 1; };
  test('application : sans jeton CSRF ; navigateur avec cookie de connexion : jeton exigé', () => {
    expect(passer({ method: 'POST', ...appli(), cookies: {} })).toBe(true);
    expect(passer({ method: 'POST', ...appli({ cookie: 'access_token=x' }), cookies: { access_token: 'x' } })).toBe(false);
    expect(passer({ method: 'POST', headers: { origin: 'https://taladz.com' }, cookies: {} })).toBe(false);
  });
});

describe('connexion', () => {
  jest.resetModules();
  const authController = require('../../controllers/authController');
  const service = { login: jest.fn(async () => ({ token: 'ACCES', refreshToken: 'RENOUV', user: null })), refreshToken: jest.fn(async () => ({ token: 'A2', refreshToken: 'R2', user: null })) };
  Object.defineProperty(authController, 'userService', { get: () => service, configurable: true });
  const reponse = () => { const res = { cookie: jest.fn(), clearCookie: jest.fn(), status: jest.fn(() => res), json: jest.fn() }; return res; };
  const t = (k) => k;

  test('application : clés dans la réponse, aucun cookie', async () => {
    const res = reponse();
    await authController.login({ ...appli(), body: { email: 'a@example.com', password: 'x' }, t, ip: '1.2.3.4', cookies: {} }, res);
    const data = res.json.mock.calls[0][0].data;
    expect(data).toMatchObject({ accessToken: 'ACCES', refreshToken: 'RENOUV' });
    expect(res.cookie).not.toHaveBeenCalledWith('access_token', expect.anything(), expect.anything());
  });

  test('navigateur : cookies, jamais les clés dans la réponse', async () => {
    const res = reponse();
    await authController.login({ headers: { origin: 'https://taladz.com' }, body: { email: 'a@example.com', password: 'x' }, t, ip: '1.2.3.4', cookies: {} }, res);
    const data = res.json.mock.calls[0][0].data;
    expect(data.accessToken).toBeUndefined();
    expect(data.refreshToken).toBeUndefined();
    expect(res.cookie).toHaveBeenCalled();
  });

  test('renouvellement : clé dans le corps pour l’application seulement', async () => {
    const res = reponse();
    await authController.refreshToken({ ...appli(), body: { refreshToken: 'RENOUV' }, cookies: {}, t }, res);
    expect(service.refreshToken).toHaveBeenCalledWith('RENOUV');
    expect(res.json.mock.calls[0][0].data).toMatchObject({ accessToken: 'A2', refreshToken: 'R2' });
    service.refreshToken.mockClear();
    const res2 = reponse();
    await authController.refreshToken({ headers: { origin: 'https://taladz.com' }, body: { refreshToken: 'RENOUV' }, cookies: {}, t }, res2);
    expect(service.refreshToken).not.toHaveBeenCalled();
    expect(res2.status).toHaveBeenCalledWith(401);
  });
});

describe('sites et villages proches', () => {
  const { lireDemande, lieuxProches } = require('../../services/patrimoine/proximite');

  test('demande lue et bornée ; position manquante ou fausse : 400', () => {
    expect(lireDemande({ latitude: '35.1', longitude: '6.2' })).toEqual({ lat: 35.1, lng: 6.2, rayonKm: 20, limite: 20 });
    expect(lireDemande({ lat: '35', lng: '6', rayon: '40', limite: '5' })).toMatchObject({ rayonKm: 40, limite: 5 });
    expect(() => lireDemande({ longitude: '6' })).toThrow(/latitude/);
    expect(() => lireDemande({ latitude: '95', longitude: '6' })).toThrow(/latitude/);
    expect(() => lireDemande({ latitude: '35', longitude: '6', rayon: '5000' })).toThrow(/Rayon invalide/);
  });

  test('tous les sites publiés, triés par distance, communes groupées (site le plus proche)', async () => {
    const lignes = [
      { id_lieu: 719, nom: '{"fr":"Canyon du Ghoufi"}', typePatrimoine: 'site_archeologique', latitude: '35.049', longitude: '6.167', id_commune: 5, commune: 'Ghassira', commune_ar: 'غسيرة', id_wilaya: 5, wilaya: 'Batna', wilaya_ar: 'باتنة', photo: 'https://res.cloudinary.com/x.jpg', distance_km: 7.23 },
      { id_lieu: 12, nom: { fr: 'Balcons' }, typePatrimoine: 'monument', latitude: '35.1', longitude: '6.2', id_commune: 5, commune: 'Ghassira', commune_ar: 'غسيرة', id_wilaya: 5, wilaya: 'Batna', wilaya_ar: 'باتنة', photo: null, distance_km: 9.91 },
      { id_lieu: 30, nom: { fr: 'Ksar' }, typePatrimoine: 'ksar', latitude: '35.2', longitude: '6.3', id_commune: 9, commune: 'Arris', commune_ar: 'آريس', id_wilaya: 5, wilaya: 'Batna', wilaya_ar: 'باتنة', photo: null, distance_km: 18.04 },
    ];
    // 1re requête : les sites ; 2e : la photo des seuls sites rendus
    const query = jest.fn(async (sql) => (/FROM lieu_medias/.test(sql) ? [{ id_lieu: 719, url: 'https://res.cloudinary.com/x.jpg' }] : lignes));
    const r = await lieuxProches({ query, QueryTypes: { SELECT: 'SELECT' } }, { lat: 35.0971, lng: 6.2228, rayonKm: 40, limite: 2 }, 'fr');
    const sql = query.mock.calls[0][0];
    expect(sql).toMatch(/l\.statut = 'publie' AND l\.id_lieu_parent IS NULL/);
    expect(sql).toMatch(/ORDER BY distance_km ASC/);
    expect(sql).not.toMatch(/createdAt/);
    expect(r.sites).toHaveLength(2);
    expect(r.sites[0]).toEqual({ id_lieu: 719, nom: 'Canyon du Ghoufi', type: 'site_archeologique', latitude: 35.049, longitude: 6.167, distance_km: 7.2, commune: 'Ghassira', wilaya: 'Batna', photo: 'https://res.cloudinary.com/x.jpg' });
    expect(r.communes).toEqual([
      { id_commune: 5, nom: 'Ghassira', wilaya: 'Batna', distance_km: 7.2, nb_sites: 2 },
      { id_commune: 9, nom: 'Arris', wilaya: 'Batna', distance_km: 18, nb_sites: 1 },
    ]);
    const ar = await lieuxProches({ query, QueryTypes: { SELECT: 'SELECT' } }, { lat: 35, lng: 6, rayonKm: 40, limite: 5 }, 'ar');
    expect(ar.communes[0].nom).toBe('غسيرة');
  });
});

test('adresse stable /api/v1 = /api, avant toutes les règles', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../app.js'), 'utf8');
  const reecriture = src.indexOf("req.url = '/api' + req.url.slice('/api/v1'.length)");
  expect(reecriture).toBeGreaterThan(-1);
  expect(reecriture).toBeLessThan(src.indexOf('this.app.use(corsMiddleware)'));
});

describe('ordre des étapes d’un parcours', () => {
  test('« etapes » ou « orderedIds » acceptés (avant : la vérification et le traitement lisaient deux champs différents)', async () => {
    const controleur = require('../../controllers/parcoursController');
    const reorderEtapes = jest.fn(async () => ({ toDetailJSON: () => ({ ok: true }) }));
    Object.defineProperty(controleur, 'parcoursService', { get: () => ({ reorderEtapes }), configurable: true });
    const res = { json: jest.fn(), status: jest.fn(() => res) };
    await controleur.reorderEtapes({ params: { id: '4' }, body: { etapes: [9, 7] }, user: { id_user: 3 }, t: (k) => k, lang: 'fr' }, res);
    await controleur.reorderEtapes({ params: { id: '4' }, body: { orderedIds: [7, 9] }, user: { id_user: 3 }, t: (k) => k, lang: 'fr' }, res);
    expect(reorderEtapes.mock.calls.map((c) => c[1])).toEqual([[9, 7], [7, 9]]);
    const routes = fs.readFileSync(path.join(__dirname, '../../routes/parcoursRoutes.js'), 'utf8');
    expect(routes).toMatch(/Array\.isArray\(b\?\.etapes\) \|\| Array\.isArray\(b\?\.orderedIds\)/);
  });
});

describe('services et événements proches (2026-12-07)', () => {
  const { servicesProches, evenementsProches } = require('../../services/patrimoine/proximite');
  const demande = { lat: 35.0971, lng: 6.2228, rayonKm: 40, limite: 5 };

  test('services : seulement validés, position du service sinon de son lieu, triés par distance', async () => {
    const query = jest.fn(async () => [
      { id: 4, nom: '{"fr":"Gîte Ghoufi","ar":"نزل غوفي"}', type_service: 'hotel', disponible: 1, photo_url: null, telephone: '+213555', whatsapp: null, latitude: '35.05', longitude: '6.17', distance_km: 6.84 },
    ]);
    const r = await servicesProches({ query, QueryTypes: { SELECT: 'SELECT' } }, demande, 'ar');
    const [sql, opts] = query.mock.calls[0];
    expect(sql).toMatch(/WHERE s\.statut = 'valide'/);
    expect(sql).toMatch(/COALESCE\(s\.latitude, l\.latitude\)/);
    expect(sql).toMatch(/ORDER BY distance_km ASC\s+LIMIT 5/);
    expect(opts.replacements).toMatchObject({ lat: 35.0971, lng: 6.2228, rayon: 40 });
    expect(r).toEqual([{ id: 4, nom: 'نزل غوفي', type: 'hotel', disponible: true, latitude: 35.05, longitude: 6.17, distance_km: 6.8, photo: null, telephone: '+213555', whatsapp: null }]);
  });

  test('événements : publiés et pas terminés, dans un lieu, triés par distance', async () => {
    const query = jest.fn(async () => [
      { id_evenement: 2, nom_evenement: { fr: 'Chantier-école Ghoufi' }, date_debut: '2026-12-22', date_fin: '2027-01-02', image_url: 'https://res.cloudinary.com/a.jpg', statut: 'planifie', id_lieu: 719, lieu_nom: { fr: 'Ghoufi' }, latitude: '35.049', longitude: '6.167', distance_km: 7.23 },
    ]);
    const maintenant = new Date('2026-12-07T10:00:00Z');
    const r = await evenementsProches({ query, QueryTypes: { SELECT: 'SELECT' } }, demande, 'fr', maintenant);
    const [sql, opts] = query.mock.calls[0];
    expect(sql).toMatch(/JOIN lieu l ON l\.id_lieu = e\.id_lieu/);
    expect(sql).toMatch(/e\.statut IN \(:statuts\)/);
    expect(opts.replacements.statuts).toEqual(['publie', 'planifie', 'en_cours']);
    expect(opts.replacements.maintenant).toBe(maintenant);
    expect(sql).toContain('> :maintenant');
    expect(r[0]).toMatchObject({ id_evenement: 2, nom: 'Chantier-école Ghoufi', en_cours: false, lieu: 'Ghoufi', distance_km: 7.2, image: 'https://res.cloudinary.com/a.jpg' });
  });

  test('la réponse « autour de moi » contient sites, communes, services et événements', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../controllers/patrimoineController.js'), 'utf8');
    expect(src).toMatch(/const data = \{ sites, communes, services, evenements, rayon_km/);
  });

  test('position arrondie à 0,001° et réponse gardée 60 s : deux appels au même endroit, une seule lecture (audit V14)', async () => {
    const { lireDemande } = require('../../services/patrimoine/proximite');
    expect(lireDemande({ latitude: '35.12345', longitude: '6.98765' })).toMatchObject({ lat: 35.123, lng: 6.988 });
    const controleur = require('../../controllers/patrimoineController');
    const sequelize = { query: jest.fn(async () => []), QueryTypes: { SELECT: 'SELECT' } };
    const appeler = async (lat) => {
      const res = { json: jest.fn() };
      await controleur.getMobileNearby.call({ _models: { sequelize } }, { query: { latitude: lat, longitude: '6.2' }, lang: 'fr' }, res);
      return res.json.mock.calls[0][0];
    };
    const r1 = await appeler('36.70001');
    const lectures = sequelize.query.mock.calls.length;
    expect(lectures).toBeGreaterThan(0);
    const r2 = await appeler('36.70002');
    expect(sequelize.query.mock.calls.length).toBe(lectures);
    expect(r2).toEqual(r1);
    expect(r1.data).toMatchObject({ sites: [], services: [], evenements: [], rayon_km: 20 });
  });
});

describe('corrections de la relecture de sécurité', () => {
  test('nginx convertit /api/v1 avant ses limites ; le serveur aussi l’adresse d’origine', () => {
    const nginx = fs.readFileSync(path.join(__dirname, '../../../nginx/prod.conf'), 'utf8');
    const conversion = nginx.indexOf('location ^~ /api/v1/ {');
    expect(conversion).toBeGreaterThan(-1);
    expect(nginx).toMatch(/rewrite \^\/api\/v1\/\(\.\*\)\$ \/api\/\$1 last;/);
    expect(conversion).toBeLessThan(nginx.indexOf('location ~* ^/api/(users/(login'));
    expect(fs.readFileSync(path.join(__dirname, '../../app.js'), 'utf8')).toMatch(/req\.originalUrl = req\.url;/);
  });

  test('limite de renouvellement : comptée par clé pour l’application, pas par adresse IP', () => {
    jest.resetModules();
    const { endpointLimiters } = require('../../middlewares/rateLimitMiddleware');
    expect(endpointLimiters.refreshToken).toBeDefined();
    const src = fs.readFileSync(path.join(__dirname, '../../middlewares/rateLimitMiddleware.js'), 'utf8');
    expect(src).toMatch(/estClientNatif\(req\) && typeof req\.body\?\.refreshToken === 'string'/);
  });

  test('inscription : clés dans la réponse pour l’application, cookies pour le site', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../controllers/authController.js'), 'utf8');
    const inscription = src.slice(src.indexOf('async register('), src.indexOf('async login('));
    expect(inscription).toMatch(/this\._remettreCles\(req, res, result\)/);
    expect(inscription).not.toMatch(/setAuthCookies/);
  });

  test('photo cherchée seulement pour les sites rendus (audit V13, P4)', async () => {
    const lignes = Array.from({ length: 30 }, (_, i) => ({ id_lieu: i + 1, nom: { fr: `S${i}` }, latitude: 35, longitude: 6, distance_km: i }));
    const query = jest.fn(async (sql) => (/FROM lieu_medias/.test(sql) ? [] : lignes));
    await require('../../services/patrimoine/proximite').lieuxProches({ query, QueryTypes: { SELECT: 'SELECT' } }, { lat: 35, lng: 6, rayonKm: 40, limite: 3 }, 'fr');
    expect(query.mock.calls[0][0]).not.toMatch(/lieu_medias/);
    expect(query.mock.calls[1][1].replacements.ids).toEqual([1, 2, 3]);
  });
});
