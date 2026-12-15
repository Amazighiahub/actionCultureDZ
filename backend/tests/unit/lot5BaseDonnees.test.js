/**
 * Lot 5 base de données (accord de la responsable, 2026-12-14) :
 * - index des adresses de fichiers (« ce fichier sert-il encore ? ») ;
 * - un livre déjà présent sous le même ISBN (toutes formes) n'est pas saisi une seconde fois.
 */
const LivreSubService = require('../../services/oeuvre/subtypes/livreSubService');
const { cleIsbn } = require('../../utils/isbn');
const migration = require('../../migrations/20261247-index-adresses-fichiers');

describe('ISBN : forme commune', () => {
  it('tirets, espaces, ISBN-10 et ISBN-13 du même livre donnent la même clé', () => {
    expect(cleIsbn('978-2-07-036024-6')).toBe('9782070360246');
    expect(cleIsbn('2-07-036024-8')).toBe('9782070360246');
    expect(cleIsbn('pas un isbn')).toBeNull();
  });

  it('l’import de catalogue utilise la même règle (pas de copie)', () => {
    const fs = require('fs');
    const src = fs.readFileSync(require.resolve('../../services/organisations/importCatalogue.js'), 'utf8');
    expect(src).toMatch(/require\('\.\.\/\.\.\/utils\/isbn'\)/);
    expect(src).not.toMatch(/function cleIsbn/);
  });
});

describe('livre déjà présent sous le même ISBN', () => {
  const service = ({ livres = [], oeuvre = null } = {}) => {
    const create = jest.fn(async (d) => d);
    const update = jest.fn(async () => true);
    const models = {
      Livre: {
        findAll: jest.fn(async () => livres),
        findOne: jest.fn(async () => null),
        create,
      },
      Oeuvre: { findByPk: jest.fn(async () => oeuvre) },
    };
    const svc = new LivreSubService(models);
    svc.logger = { info: jest.fn(), warn: jest.fn() };
    return { svc, models, create, update };
  };

  it('même livre saisi sous son ancien ISBN-10 : refusé, avec le titre s’il est public', async () => {
    const { svc, create } = service({ livres: [{ id_oeuvre: 3, isbn: '978-2-07-036024-6' }], oeuvre: { titre: { fr: 'Nedjma' }, statut: 'publie' } });
    await expect(svc.createForOeuvre(9, { isbn: '2-07-036024-8' })).rejects.toMatchObject({
      statusCode: 409, code: 'ISBN_EXISTANT', message: expect.stringContaining('Nedjma'),
    });
    expect(create).not.toHaveBeenCalled();
  });

  it('livre en brouillon d’un autre compte : refusé sans révéler son titre', async () => {
    const { svc } = service({ livres: [{ id_oeuvre: 3, isbn: '9782070360246' }], oeuvre: { titre: { fr: 'Secret' }, statut: 'brouillon' } });
    const err = await svc.createForOeuvre(9, { isbn: '978 2 07 036024 6' }).catch((e) => e);
    expect(err.statusCode).toBe(409);
    expect(err.message).not.toContain('Secret');
  });

  it('ISBN nouveau, ou absent : enregistré', async () => {
    const { svc, create } = service({ livres: [{ id_oeuvre: 3, isbn: '9782070360246' }] });
    await svc.createForOeuvre(9, { isbn: '9789947000000' });
    await svc.createForOeuvre(10, { nb_pages: 120 });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('modification qui garde le même ISBN : jamais bloquée (même si un doublon ancien existe)', async () => {
    const { svc, models } = service({ livres: [{ id_oeuvre: 3, isbn: '9782070360246' }] });
    const existant = { isbn: '978-2-07-036024-6', update: jest.fn(async () => true) };
    models.Livre.findOne.mockResolvedValue(existant);
    await svc.updateForOeuvre(9, { isbn: '9782070360246', nb_pages: 200 });
    expect(existant.update).toHaveBeenCalled();
    expect(models.Livre.findAll).not.toHaveBeenCalled();
  });

  it('modification vers l’ISBN d’un autre livre : refusée', async () => {
    const { svc, models } = service({ livres: [{ id_oeuvre: 3, isbn: '9782070360246' }], oeuvre: { titre: { fr: 'Nedjma' }, statut: 'publie' } });
    const existant = { isbn: '9789947000000', update: jest.fn(async () => true) };
    models.Livre.findOne.mockResolvedValue(existant);
    await expect(svc.updateForOeuvre(9, { isbn: '2070360248' })).rejects.toMatchObject({ statusCode: 409 });
    expect(existant.update).not.toHaveBeenCalled();
  });
});

describe('migration : index des adresses de fichiers', () => {
  const fausseBase = ({ colonnes = true, enTete = [] } = {}) => {
    const ajoutes = [];
    const retires = [];
    const query = jest.fn(async (sql, { replacements }) => {
      if (sql.includes('information_schema.COLUMNS')) return [colonnes ? [{ 1: 1 }] : []];
      const lignes = [
        ...enTete.filter((e) => e.table === replacements.table).map((e) => ({ INDEX_NAME: e.nom, SEQ_IN_INDEX: 1, COLUMN_NAME: e.colonne })),
        ...ajoutes.filter((a) => a.table === replacements.table).map((a) => ({ INDEX_NAME: a.nom, SEQ_IN_INDEX: 1, COLUMN_NAME: a.colonne })),
      ];
      return [lignes];
    });
    return {
      qi: {
        sequelize: { query },
        addIndex: jest.fn(async (table, [colonne], { name }) => { ajoutes.push({ table, colonne, nom: name }); }),
        removeIndex: jest.fn(async (table, nom) => { retires.push(nom); const i = ajoutes.findIndex((a) => a.nom === nom); if (i >= 0) ajoutes.splice(i, 1); }),
      },
      ajoutes, retires,
    };
  };

  it('ajoute les index, rejouable sans doublon, descente propre', async () => {
    const b = fausseBase();
    await migration.up(b.qi);
    expect(b.ajoutes.map((a) => `${a.table}.${a.colonne}`)).toEqual(expect.arrayContaining(['media.url', 'user.photo_url', 'lieu_medias.url', 'service_media.url']));
    const n = b.ajoutes.length;
    await migration.up(b.qi);
    expect(b.ajoutes).toHaveLength(n);
    await migration.down(b.qi);
    expect(b.ajoutes).toHaveLength(0);
  });

  it('colonne déjà indexée ou absente : laissée', async () => {
    const b = fausseBase({ enTete: [{ table: 'media', colonne: 'url', nom: 'autre_index' }] });
    await migration.up(b.qi);
    expect(b.ajoutes.find((a) => a.table === 'media' && a.colonne === 'url')).toBeUndefined();
    await migration.down(b.qi);
    expect(b.retires).not.toContain('autre_index');
    const sansColonne = fausseBase({ colonnes: false });
    await migration.up(sansColonne.qi);
    expect(sansColonne.ajoutes).toHaveLength(0);
  });
});
