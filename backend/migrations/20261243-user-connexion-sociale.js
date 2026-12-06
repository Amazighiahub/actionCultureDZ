// Attention : la descente supprime les colonnes ci-dessous, donc les liens entre les comptes et Google / Facebook.
'use strict';

/**
 * Connexion avec Google ou Facebook (2026-12-05, demande de la responsable) : identifiant de la personne chez
 * chaque fournisseur, unique. Colonnes ajoutées vides : aucune donnée existante n'est modifiée. Rejouable.
 */
const TABLE = 'user';
const COLONNES = { google_id: 'uq_user_google_id', facebook_id: 'uq_user_facebook_id' };

async function existantes(queryInterface) {
  const [lignes] = await queryInterface.sequelize.query(`SELECT COLUMN_NAME FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${TABLE}'`);
  return new Set(lignes.map((l) => l.COLUMN_NAME));
}

async function index(queryInterface) {
  const [lignes] = await queryInterface.sequelize.query(`SELECT DISTINCT INDEX_NAME FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${TABLE}'`);
  return new Set(lignes.map((l) => l.INDEX_NAME));
}

module.exports = {
  async up(queryInterface, Sequelize) {
    const deja = await existantes(queryInterface);
    for (const colonne of Object.keys(COLONNES)) {
      if (!deja.has(colonne)) await queryInterface.addColumn(TABLE, colonne, { type: Sequelize.STRING(64), allowNull: true });
    }
    const idx = await index(queryInterface);
    for (const [colonne, nom] of Object.entries(COLONNES)) {
      if (!idx.has(nom)) await queryInterface.addIndex(TABLE, [colonne], { name: nom, unique: true });
    }
  },

  async down(queryInterface) {
    const idx = await index(queryInterface);
    for (const nom of Object.values(COLONNES)) {
      if (idx.has(nom)) await queryInterface.removeIndex(TABLE, nom);
    }
    const deja = await existantes(queryInterface);
    for (const colonne of Object.keys(COLONNES)) {
      if (deja.has(colonne)) await queryInterface.removeColumn(TABLE, colonne);
    }
  },
};
