/**
 * Statut de protection d'un lieu (2026-12-04, demande de la responsable) : protection nationale (loi 98-04),
 * UNESCO, parc culturel. Anti-retour :
 * - colonnes de la migration = colonnes du modèle ;
 * - vide = effacé ; sans protection, ni date ni référence ; sans inscription UNESCO, pas d'année ;
 * - réservé à la modération : le créateur d'un lieu ne peut pas le changer ;
 * - valeur hors liste refusée par la route ;
 * - filtres « patrimoine mondial » et « protégés » de la liste des lieux.
 */
jest.mock('../../utils/redisClient', () => ({
  getRedisClient: jest.fn().mockResolvedValue(null),
  getClient: jest.fn().mockReturnValue(null),
  isReady: jest.fn().mockReturnValue(false),
}));
const mockContainer = {};
jest.mock('../../services/serviceContainer', () => mockContainer);

const fs = require('fs');
const path = require('path');
const Sequelize = require('sequelize');
const PatrimoineService = require('../../services/patrimoine/patrimoineService');
const { PROTECTIONS_NATIONALES, STATUTS_UNESCO_LIEU, PARCS_CULTURELS } = require('../../constants/patrimoineTypes');

const COLONNES = ['protection', 'protection_date', 'protection_reference', 'unesco', 'unesco_annee', 'parc_culturel'];

describe('migration et modèle', () => {
  test('les six colonnes, dans la migration et le modèle', async () => {
    const migration = require('../../migrations/20261242-lieu-protection');
    const ajoutees = [];
    const qi = { sequelize: { query: async () => [[]] }, addColumn: (t, c) => ajoutees.push(c), addIndex: jest.fn() };
    await migration.up(qi, Sequelize);
    expect(ajoutees).toEqual(COLONNES);
    const seq = new Sequelize('sqlite::memory:', { logging: false, dialectModule: {} });
    const Lieu = require('../../models/places/lieu')(seq);
    for (const c of COLONNES) expect(Lieu.rawAttributes).toHaveProperty(c);
  });
  test('rejouable : colonnes déjà là → rien d’ajouté', async () => {
    const migration = require('../../migrations/20261242-lieu-protection');
    const qi = {
      sequelize: { query: jest.fn(async (sql) => (sql.includes('COLUMNS') ? [COLONNES.map((c) => ({ COLUMN_NAME: c }))] : [[{ INDEX_NAME: 'idx_lieu_protection' }]])) },
      addColumn: jest.fn(), addIndex: jest.fn(),
    };
    await migration.up(qi, Sequelize);
    expect(qi.addColumn).not.toHaveBeenCalled();
    expect(qi.addIndex).not.toHaveBeenCalled();
  });
});

describe('enregistrement', () => {
  const service = () => {
    const existing = { id_lieu: 10, nom: { fr: 'Casbah' }, get() { return this; }, update: jest.fn() };
    const repository = { findById: jest.fn().mockResolvedValue(existing), withTransaction: jest.fn(async (cb) => cb({})), findWithFullDetails: jest.fn().mockResolvedValue({ id_lieu: 10 }) };
    return { existing, s: new PatrimoineService(repository, { models: { DetailLieu: { findOne: jest.fn().mockResolvedValue(null) } } }) };
  };

  test('valeurs enregistrées, espaces retirés', async () => {
    const { existing, s } = service();
    await s.update(10, { protection: 'classe', protection_date: '1992-01-17', protection_reference: ' décret 92-xx ', unesco: 'patrimoine_mondial', unesco_annee: '1992', parc_culturel: '' });
    expect(existing.update).toHaveBeenCalledWith(expect.objectContaining({
      protection: 'classe', protection_date: '1992-01-17', protection_reference: 'décret 92-xx', unesco: 'patrimoine_mondial', unesco_annee: 1992, parc_culturel: null,
    }), expect.anything());
  });
  test('sans protection : date et référence effacées ; non inscrit : année effacée', async () => {
    const { existing, s } = service();
    await s.update(10, { protection: 'aucune', protection_date: '2001-01-01', protection_reference: 'x', unesco: 'non', unesco_annee: '2000' });
    expect(existing.update).toHaveBeenCalledWith(expect.objectContaining({ protection_date: null, protection_reference: null, unesco_annee: null }), expect.anything());
  });
  test('champs non envoyés : inchangés', async () => {
    const { existing, s } = service();
    await s.update(10, { nom: { fr: 'Casbah d’Alger' } });
    const envoye = existing.update.mock.calls[0][0];
    for (const c of COLONNES) expect(envoye).not.toHaveProperty(c);
  });
});

describe('droits et validation', () => {
  test('le créateur d’un lieu ne peut pas changer la protection', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../controllers/patrimoineController.js'), 'utf8');
    const liste = /CHAMPS_MODIFIABLES_CREATEUR = \[([^\]]*)\]/.exec(src)[1];
    for (const c of COLONNES) expect(liste).not.toContain(`'${c}'`);
  });
  test('route : chaque champ vérifié contre sa liste', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../routes/patrimoineRoutes.js'), 'utf8');
    expect(src).toMatch(/body\('protection'\)[^\n]*isIn\(PROTECTIONS_NATIONALES\)/);
    expect(src).toMatch(/body\('unesco'\)[^\n]*isIn\(STATUTS_UNESCO_LIEU\)/);
    expect(src).toMatch(/body\('parc_culturel'\)[^\n]*isIn\(PARCS_CULTURELS\)/);
    expect(src).toMatch(/body\('protection_date'\)[^\n]*isISO8601/);
  });
  test('listes : codes attendus', () => {
    expect(PROTECTIONS_NATIONALES).toEqual(['aucune', 'proposition', 'inventaire_supplementaire', 'classe', 'secteur_sauvegarde']);
    expect(STATUTS_UNESCO_LIEU).toContain('patrimoine_mondial');
    expect(PARCS_CULTURELS).toContain('touat_gourara_tidikelt');
  });
});

describe('filtres de la liste des lieux', () => {
  const repo = () => {
    const PatrimoineRepository = require('../../repositories/patrimoineRepository');
    const model = { count: jest.fn().mockResolvedValue(0), findAll: jest.fn().mockResolvedValue([]), sequelize: {} };
    const r = Object.create(PatrimoineRepository.prototype);
    Object.assign(r, { model, models: {}, _defaultIncludes: () => [], _formatLocation: (x) => x });
    return { r, model };
  };
  test('patrimoine mondial, ou protégé par la loi', async () => {
    const { r, model } = repo();
    await r.findAllSites({ protection: 'unesco' });
    expect(model.findAll.mock.calls[0][0].where.unesco).toEqual(['patrimoine_mondial', 'patrimoine_mondial_peril']);
    await r.findAllSites({ protection: 'protege' });
    expect(model.count.mock.calls[1][0].where.protection).toEqual(['inventaire_supplementaire', 'classe', 'secteur_sauvegarde']);
  });
});
