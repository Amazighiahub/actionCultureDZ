// Attention : la descente supprime les colonnes ci-dessous, donc le statut de protection saisi pour les lieux.
'use strict';

/**
 * Statut de protection d'un lieu (2026-12-04, demande de la responsable) : protection nationale (loi 98-04),
 * date et référence du texte (décret, arrêté, Journal officiel), patrimoine mondial de l'UNESCO, parc culturel.
 * Listes : constants/patrimoineTypes.js. Colonnes ajoutées vides : aucune donnée existante n'est modifiée.
 * Rejouable.
 */
const TABLE = 'lieu';
const INDEX = 'idx_lieu_protection';

const colonnes = (Sequelize) => ({
  protection: { type: Sequelize.STRING(25), allowNull: true },
  protection_date: { type: Sequelize.DATEONLY, allowNull: true },
  protection_reference: { type: Sequelize.STRING(200), allowNull: true },
  unesco: { type: Sequelize.STRING(25), allowNull: true },
  unesco_annee: { type: Sequelize.SMALLINT, allowNull: true },
  parc_culturel: { type: Sequelize.STRING(30), allowNull: true },
});

async function existantes(queryInterface) {
  const [lignes] = await queryInterface.sequelize.query(`SELECT COLUMN_NAME FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${TABLE}'`);
  return new Set(lignes.map((l) => l.COLUMN_NAME));
}

async function aIndex(queryInterface) {
  const [lignes] = await queryInterface.sequelize.query(`SELECT DISTINCT INDEX_NAME FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${TABLE}' AND INDEX_NAME = '${INDEX}'`);
  return lignes.length > 0;
}

module.exports = {
  async up(queryInterface, Sequelize) {
    const deja = await existantes(queryInterface);
    for (const [nom, def] of Object.entries(colonnes(Sequelize))) {
      if (!deja.has(nom)) await queryInterface.addColumn(TABLE, nom, def);
    }
    // Filtres « classés » et « patrimoine mondial » de la liste des lieux
    if (!(await aIndex(queryInterface))) await queryInterface.addIndex(TABLE, ['protection', 'unesco'], { name: INDEX });
  },

  async down(queryInterface, Sequelize) {
    if (await aIndex(queryInterface)) await queryInterface.removeIndex(TABLE, INDEX);
    const deja = await existantes(queryInterface);
    for (const nom of Object.keys(colonnes(Sequelize))) {
      if (deja.has(nom)) await queryInterface.removeColumn(TABLE, nom);
    }
  },
};
