/**
 * Migration 20261244 (audit V13, lot 3) : index des filtres UNESCO / protégés, colonne inutile retirée
 * seulement si elle est vide ; rejouable, avec descente.
 */
const migration = require('../../migrations/20261244-index-protection-et-colonne-inutile');

const fausseBase = ({ index = ['PRIMARY', 'idx_lieu_protection'], colonne = true, valeurs = 0 } = {}) => {
  const etat = { index: new Set(index), colonne };
  const qi = {
    sequelize: {
      query: jest.fn(async (sql) => {
        if (sql.includes('STATISTICS')) return [[...etat.index].map((INDEX_NAME) => ({ INDEX_NAME }))];
        if (sql.includes('COLUMNS')) return [etat.colonne ? [{ 1: 1 }] : []];
        if (sql.includes('COUNT(*)')) return [[{ n: valeurs }]];
        return [[]];
      }),
    },
    addIndex: jest.fn(async (t, c, { name }) => etat.index.add(name)),
    removeIndex: jest.fn(async (t, name) => etat.index.delete(name)),
    addColumn: jest.fn(async () => { etat.colonne = true; }),
    removeColumn: jest.fn(async () => { etat.colonne = false; }),
  };
  return { qi, etat };
};
const S = { DECIMAL: () => 'DECIMAL' };

test('montée : un index par filtre (unesco ou protection en premier), ancien retiré, colonne vide retirée', async () => {
  const { qi, etat } = fausseBase();
  await migration.up(qi, S);
  expect(qi.addIndex).toHaveBeenCalledWith('lieu', ['unesco', 'statut', 'id_lieu_parent'], { name: 'idx_lieu_unesco_statut' });
  expect(qi.addIndex).toHaveBeenCalledWith('lieu', ['protection', 'statut', 'id_lieu_parent'], { name: 'idx_lieu_protection_statut' });
  expect(etat.index.has('idx_lieu_protection')).toBe(false);
  expect(qi.removeColumn).toHaveBeenCalledWith('artisanat', 'prix_eur');
  // Rejouable : rien de plus
  qi.addIndex.mockClear(); qi.removeColumn.mockClear();
  await migration.up(qi, S);
  expect(qi.addIndex).not.toHaveBeenCalled();
  expect(qi.removeColumn).not.toHaveBeenCalled();
});

test('colonne avec des valeurs : jamais retirée (aucune donnée perdue)', async () => {
  const { qi } = fausseBase({ valeurs: 3 });
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  await migration.up(qi, S);
  expect(qi.removeColumn).not.toHaveBeenCalled();
  warn.mockRestore();
});

test('descente : ancien index et colonne remis', async () => {
  const { qi, etat } = fausseBase();
  await migration.up(qi, S);
  await migration.down(qi, S);
  expect(etat.index.has('idx_lieu_protection')).toBe(true);
  expect(etat.index.has('idx_lieu_unesco_statut')).toBe(false);
  expect(etat.colonne).toBe(true);
});
