'use strict';

/**
 * Audit V13 (accord de la responsable, 2026-12-06), lot 3 :
 *
 * 1. Index des filtres « Patrimoine mondial (UNESCO) » et « Sites protégés » de la page Patrimoine.
 *    L'index (protection, unesco) ne servait pas au filtre UNESCO (unesco n'était pas en premier) : MySQL
 *    lisait tous les lieux publiés, deux fois (liste et total), pour en trouver une dizaine. Remplacé par
 *    un index par filtre, avec les colonnes de la requête publique (statut, id_lieu_parent).
 *
 * 2. Colonne artisanat.prix_eur retirée : jamais écrite ni lue (le prix pour l'étranger est porté par
 *    l'œuvre, oeuvre.prix_eur). Par prudence, elle n'est retirée que si elle est vide partout.
 *
 * Aucune donnée n'est modifiée. Rejouable ; la descente remet l'ancien index et la colonne (vide).
 */
const TABLE = 'lieu';
const ANCIEN = 'idx_lieu_protection';
const NOUVEAUX = {
  idx_lieu_unesco_statut: ['unesco', 'statut', 'id_lieu_parent'],
  idx_lieu_protection_statut: ['protection', 'statut', 'id_lieu_parent'],
};

async function index(queryInterface) {
  const [lignes] = await queryInterface.sequelize.query(`SELECT DISTINCT INDEX_NAME FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${TABLE}'`);
  return new Set(lignes.map((l) => l.INDEX_NAME));
}

async function aColonne(queryInterface, table, colonne) {
  const [lignes] = await queryInterface.sequelize.query(`SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${table}' AND COLUMN_NAME = '${colonne}'`);
  return lignes.length > 0;
}

module.exports = {
  async up(queryInterface) {
    const presents = await index(queryInterface);
    for (const [nom, colonnes] of Object.entries(NOUVEAUX)) {
      if (!presents.has(nom)) await queryInterface.addIndex(TABLE, colonnes, { name: nom });
    }
    // L'ancien index est retiré seulement une fois les nouveaux en place
    if (presents.has(ANCIEN)) await queryInterface.removeIndex(TABLE, ANCIEN);

    if (await aColonne(queryInterface, 'artisanat', 'prix_eur')) {
      const [[{ n }]] = await queryInterface.sequelize.query('SELECT COUNT(*) AS n FROM artisanat WHERE prix_eur IS NOT NULL');
      if (Number(n) === 0) await queryInterface.removeColumn('artisanat', 'prix_eur');
      // eslint-disable-next-line no-console
      else console.warn(`artisanat.prix_eur gardée : ${n} valeur(s) présente(s)`);
    }
  },

  async down(queryInterface, Sequelize) {
    if (!(await aColonne(queryInterface, 'artisanat', 'prix_eur'))) {
      await queryInterface.addColumn('artisanat', 'prix_eur', { type: Sequelize.DECIMAL(10, 2), allowNull: true });
    }
    const presents = await index(queryInterface);
    if (!presents.has(ANCIEN)) await queryInterface.addIndex(TABLE, ['protection', 'unesco'], { name: ANCIEN });
    for (const nom of Object.keys(NOUVEAUX)) {
      if (presents.has(nom)) await queryInterface.removeIndex(TABLE, nom);
    }
  },
};
