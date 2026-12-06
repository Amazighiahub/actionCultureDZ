'use strict';

/**
 * « Devenir professionnel » (2026-12-06, demande de la responsable) : un visiteur, inscrit par le formulaire
 * ou avec Google / Facebook, demande à passer professionnel. Son compte reste un compte visiteur actif
 * pendant l'attente ; seule la validation de l'équipe change son type.
 *
 * Deux colonnes vides (aucune donnée existante modifiée) : le métier demandé et la date de la demande,
 * indexée pour la liste « en attente » de l'administration. Rejouable, avec descente.
 */
const TABLE = 'user';
const INDEX = 'idx_user_demande_pro_le';

async function colonnes(queryInterface) {
  const [lignes] = await queryInterface.sequelize.query(`SELECT COLUMN_NAME FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${TABLE}'`);
  return new Set(lignes.map((l) => l.COLUMN_NAME));
}

async function aIndex(queryInterface) {
  const [lignes] = await queryInterface.sequelize.query(`SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${TABLE}' AND INDEX_NAME = '${INDEX}'`);
  return lignes.length > 0;
}

module.exports = {
  async up(queryInterface, Sequelize) {
    const deja = await colonnes(queryInterface);
    if (!deja.has('demande_pro_type')) await queryInterface.addColumn(TABLE, 'demande_pro_type', { type: Sequelize.INTEGER, allowNull: true });
    if (!deja.has('demande_pro_le')) await queryInterface.addColumn(TABLE, 'demande_pro_le', { type: Sequelize.DATE, allowNull: true });
    if (!(await aIndex(queryInterface))) await queryInterface.addIndex(TABLE, ['demande_pro_le'], { name: INDEX });
  },

  async down(queryInterface) {
    if (await aIndex(queryInterface)) await queryInterface.removeIndex(TABLE, INDEX);
    const deja = await colonnes(queryInterface);
    if (deja.has('demande_pro_le')) await queryInterface.removeColumn(TABLE, 'demande_pro_le');
    if (deja.has('demande_pro_type')) await queryInterface.removeColumn(TABLE, 'demande_pro_type');
  },
};
