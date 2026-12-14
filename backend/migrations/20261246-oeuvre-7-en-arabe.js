'use strict';

/**
 * Livre « من ذاكرة جدي » (œuvre n° 7) : écrit en arabe (confirmé par la responsable le 2026-12-14), mais
 * enregistré en tamazight par l'ancien choix par défaut id_langue = 1 ; il apparaissait sur /tamazight.
 * Les tableaux 55, 57, 58, 60 et 63 restent en tamazight / tifinagh (œuvres sur la culture amazighe, voulu).
 *
 * Une seule ligne changée, et seulement si c'est bien ce livre (même titre, encore en tamazight) : sans
 * effet sur une autre base où le n° 7 serait une autre œuvre. Rejouable, avec descente.
 */
const ID_OEUVRE = 7;
const TITRE = 'من ذاكرة جدي';

async function idLangue(queryInterface, code) {
  const [l] = await queryInterface.sequelize.query('SELECT id_langue FROM langue WHERE code = :code LIMIT 1', { replacements: { code } });
  return l[0]?.id_langue ?? null;
}

async function estCeLivre(queryInterface, langueAttendue) {
  const [l] = await queryInterface.sequelize.query('SELECT titre, id_langue FROM oeuvre WHERE id_oeuvre = :id', { replacements: { id: ID_OEUVRE } });
  if (!l[0] || Number(l[0].id_langue) !== Number(langueAttendue)) return false;
  // Titre multilingue : objet, ou texte JSON (caractères arabes parfois écrits \uXXXX)
  let titre = l[0].titre;
  if (typeof titre === 'string') { try { titre = JSON.parse(titre); } catch { /* texte simple */ } }
  return (typeof titre === 'string' ? titre : JSON.stringify(titre || '')).includes(TITRE);
}

async function changer(queryInterface, deCode, versCode) {
  const de = await idLangue(queryInterface, deCode);
  const vers = await idLangue(queryInterface, versCode);
  if (!de || !vers || !(await estCeLivre(queryInterface, de))) return;
  await queryInterface.sequelize.query('UPDATE oeuvre SET id_langue = :vers WHERE id_oeuvre = :id AND id_langue = :de', {
    replacements: { vers, de, id: ID_OEUVRE },
  });
}

module.exports = {
  async up(queryInterface) {
    await changer(queryInterface, 'tm', 'ar');
  },
  async down(queryInterface) {
    await changer(queryInterface, 'ar', 'tm');
  },
};
