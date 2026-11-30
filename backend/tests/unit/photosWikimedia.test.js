/**
 * Migration 20261238 : photos Wikimedia choisies par la responsable, copiées dans Cloudinary.
 */
const mockUpload = jest.fn();
jest.mock('cloudinary', () => ({ v2: { config: jest.fn(), uploader: { upload: (...a) => mockUpload(...a) } } }));
const migration = require('../../migrations/20261238-photos-wikimedia-lieux');
const DONNEES = require('../../data/photos-wikimedia-2026-11-30.json');

const qi = ({ lieux, deja = [] }) => {
  const inserees = [];
  return {
    inserees,
    bulkInsert: jest.fn(async (_t, lignes) => { inserees.push(...lignes); }),
    sequelize: {
      query: jest.fn(async (sql) => {
        if (sql.includes('information_schema')) return [[{ COLUMN_NAME: 'createdAt' }, { COLUMN_NAME: 'updatedAt' }]];
        if (sql.includes('FROM lieu WHERE')) return [lieux.map((id) => ({ id_lieu: id }))];
        if (sql.includes('FROM lieu_medias WHERE')) return [deja.map((id) => ({ id_lieu: id }))];
        return [[]];
      }),
    },
  };
};

describe('migration photos Wikimedia', () => {
  const env = { ...process.env };
  beforeEach(() => {
    mockUpload.mockReset();
    Object.assign(process.env, { CLOUDINARY_CLOUD_NAME: 'c', CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 's' });
  });
  afterAll(() => { process.env = env; });

  it('données : chaque photo a un lieu, une adresse Wikimedia, un auteur et une licence libre', () => {
    expect(DONNEES.photos.length).toBeGreaterThan(50);
    for (const p of DONNEES.photos) {
      expect(Number.isInteger(p.id_lieu)).toBe(true);
      expect(p.source).toMatch(/^https:\/\/(upload|thumb)\.wikimedia\.org\//);
      expect(p.credit.length).toBeGreaterThan(0);
      expect(['cc_by', 'cc_by_sa', 'domaine_public']).toContain(p.licence);
    }
  });

  it('copie dans Cloudinary puis ajoute la photo avec auteur et licence ; rien en double ; un échec ne bloque pas', async () => {
    const [a, b, c] = DONNEES.photos;
    mockUpload.mockImplementation(async (_src, opts) => {
      if (opts.public_id === `lieu-${b.id_lieu}`) throw new Error('réseau');
      return { secure_url: `https://res.cloudinary.com/c/image/mockUpload/v1/eventculture/lieux/wikimedia/${opts.public_id}.jpg` };
    });
    // c a déjà sa photo : passé
    const q = qi({ lieux: [a.id_lieu, b.id_lieu, c.id_lieu], deja: [c.id_lieu] });
    await migration.up(q);
    const ajoutA = q.inserees.find((l) => l.id_lieu === a.id_lieu);
    expect(ajoutA).toMatchObject({ type: 'image', credit: a.credit, licence: a.licence });
    expect(ajoutA.url).toContain('/lieux/wikimedia/lieu-');
    expect(q.inserees.find((l) => l.id_lieu === b.id_lieu)).toBeUndefined();
    expect(q.inserees.find((l) => l.id_lieu === c.id_lieu)).toBeUndefined();
  });

  it('sans Cloudinary (base de test) : rien n’est fait', async () => {
    delete process.env.CLOUDINARY_CLOUD_NAME;
    const q = qi({ lieux: [1] });
    await migration.up(q);
    expect(q.bulkInsert).not.toHaveBeenCalled();
    expect(mockUpload).not.toHaveBeenCalled();
  });
});

describe('reprise 20261239 : téléchargement identifié puis envoi à Cloudinary', () => {
  const reprise = require('../../migrations/20261239-photos-wikimedia-reprise');
  const env = { ...process.env };
  afterAll(() => { process.env = env; global.fetch = undefined; });

  it('télécharge avec un User-Agent, envoie l’image, ajoute la ligne ; passe les lieux déjà faits', async () => {
    Object.assign(process.env, { CLOUDINARY_CLOUD_NAME: 'c', CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 's' });
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    const [a, b] = DONNEES.photos;
    global.fetch = jest.fn(async () => ({ ok: true, status: 200, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => new ArrayBuffer(10) }));
    mockUpload.mockReset();
    mockUpload.mockImplementation(async (_img, opts) => ({ secure_url: `https://res.cloudinary.com/c/image/upload/v1/eventculture/lieux/wikimedia/${opts.public_id}.jpg` }));
    const q = qi({ lieux: [a.id_lieu, b.id_lieu], deja: [a.id_lieu] });
    const fin = reprise.up(q);
    await jest.runAllTimersAsync();
    await fin;
    jest.useRealTimers();
    expect(global.fetch.mock.calls[0][1].headers['User-Agent']).toMatch(/TalaDZ/);
    expect(mockUpload.mock.calls[0][0]).toMatch(/^data:image\/jpeg;base64,/);
    expect(q.inserees.map((l) => l.id_lieu)).toEqual([b.id_lieu]);
  });
});
