'use strict';

/**
 * Lot 5 base de données (accord de la responsable, 2026-12-14) : index des adresses de fichiers.
 *
 * « Ce fichier sert-il encore ? » (services/user/userFileCleanup.isReferencedElsewhere) cherche une adresse
 * dans une quinzaine de colonnes, aucune indexée : chaque recherche relisait la table entière. Le nettoyage
 * de la quarantaine le fait chaque heure pour chaque photo envoyée sans compte (jusqu'à 5 000), et chaque
 * suppression de photo, d'œuvre ou de compte aussi. Index sur les colonnes des tables qui grandissent ;
 * les petites tables (intervenant, organisation, qr_code, signalement) n'en ont pas besoin.
 *
 * Aucune donnée modifiée : index seulement (ajout en ligne avec MySQL 8, sans bloquer les lectures).
 * Une colonne déjà en tête d'un index, ou absente, est laissée. Rejouable, avec descente.
 */
const INDEX = [
  ['media', 'url', 'idx_media_url'],
  ['media', 'thumbnail_url', 'idx_media_thumbnail_url'],
  ['user', 'photo_url', 'idx_user_photo_url'],
  ['lieu_medias', 'url', 'idx_lieu_medias_url'],
  ['service_media', 'url', 'idx_service_media_url'],
  ['commentaire_photo', 'url', 'idx_commentaire_photo_url'],
  ['evenement', 'image_url', 'idx_evenement_image_url'],
];

async function etat(queryInterface, table, colonne, nom) {
  const q = queryInterface.sequelize;
  const [col] = await q.query(`SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table AND COLUMN_NAME = :colonne`, { replacements: { table, colonne } });
  const [idx] = await q.query(`SELECT INDEX_NAME, SEQ_IN_INDEX, COLUMN_NAME FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table`, { replacements: { table } });
  return {
    colonne: col.length > 0,
    leNotre: idx.some((i) => i.INDEX_NAME === nom),
    dejaEnTete: idx.some((i) => Number(i.SEQ_IN_INDEX) === 1 && i.COLUMN_NAME === colonne),
  };
}

module.exports = {
  async up(queryInterface) {
    for (const [table, colonne, nom] of INDEX) {
      const e = await etat(queryInterface, table, colonne, nom);
      if (e.colonne && !e.dejaEnTete) await queryInterface.addIndex(table, [colonne], { name: nom });
    }
  },

  async down(queryInterface) {
    for (const [table, colonne, nom] of INDEX) {
      if ((await etat(queryInterface, table, colonne, nom)).leNotre) await queryInterface.removeIndex(table, nom);
    }
  },
};
