'use strict';

/**
 * Formulaire d'inscription propre à chaque événement (demande de la responsable, 2026-12-16) :
 * colonne evenement.config_inscription, vide pour tous les événements existants (ils gardent le
 * formulaire de leur type). Aucune donnée modifiée. Rejouable, avec descente.
 */
async function colonneExiste(queryInterface) {
  const [lignes] = await queryInterface.sequelize.query(`SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'evenement' AND COLUMN_NAME = 'config_inscription'`);
  return lignes.length > 0;
}

module.exports = {
  async up(queryInterface, Sequelize) {
    if (await colonneExiste(queryInterface)) return;
    await queryInterface.addColumn('evenement', 'config_inscription', {
      type: Sequelize.JSON,
      allowNull: true,
      defaultValue: null
    });
  },

  async down(queryInterface) {
    if (!(await colonneExiste(queryInterface))) return;
    await queryInterface.removeColumn('evenement', 'config_inscription');
  }
};
