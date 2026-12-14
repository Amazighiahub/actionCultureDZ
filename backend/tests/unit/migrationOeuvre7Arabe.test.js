/**
 * Livre n° 7 « من ذاكرة جدي » passé du tamazight à l'arabe (accord de la responsable, 2026-12-14) :
 * seulement s'il s'agit bien de ce livre, encore en tamazight ; descente possible.
 */
const migration = require('../../migrations/20261246-oeuvre-7-en-arabe');

const fausseBase = (oeuvre) => {
  const langues = { tm: 1, ar: 3 };
  const updates = [];
  const query = jest.fn(async (sql, { replacements }) => {
    if (sql.startsWith('SELECT id_langue')) return [[{ id_langue: langues[replacements.code] }]];
    if (sql.startsWith('SELECT titre')) return [oeuvre ? [{ ...oeuvre }] : []];
    if (sql.startsWith('UPDATE')) { updates.push(replacements); if (oeuvre && oeuvre.id_langue === replacements.de) oeuvre.id_langue = replacements.vers; return [[]]; }
    throw new Error(sql);
  });
  return { qi: { sequelize: { query } }, updates, oeuvre };
};

test('le livre en tamazight passe en arabe, puis revient à la descente', async () => {
  const b = fausseBase({ titre: JSON.stringify({ ar: 'من ذاكرة جدي' }).replace(/[؀-ۿ]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')), id_langue: 1 });
  await migration.up(b.qi);
  expect(b.oeuvre.id_langue).toBe(3);
  await migration.up(b.qi); // rejouée : rien de plus
  expect(b.updates).toHaveLength(1);
  await migration.down(b.qi);
  expect(b.oeuvre.id_langue).toBe(1);
});

test('une autre œuvre n° 7, ou absente : rien n’est changé', async () => {
  const autre = fausseBase({ titre: { fr: 'Autre livre' }, id_langue: 1 });
  await migration.up(autre.qi);
  expect(autre.updates).toHaveLength(0);
  const vide = fausseBase(null);
  await migration.up(vide.qi);
  expect(vide.updates).toHaveLength(0);
});
