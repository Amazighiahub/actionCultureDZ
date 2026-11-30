// Attention : la descente supprime les colonnes ci-dessous (devises, prix en euros, liens d'achat).
'use strict';

/**
 * Paiement depuis l'étranger (2026-11-28) : un prix en euros fixé par le professionnel, à côté du
 * prix en dinars, et des liens d'achat vers d'autres sites (Amazon, site de l'éditeur…).
 * - evenementusers.devise, commande.devise : devise du montant dû ('DZD' ou 'EUR') ;
 * - oeuvre.prix_eur, artisanat.prix_eur : prix pour l'étranger (facultatif) ;
 * - oeuvre.liens_achat : [{ libelle, url }] (5 au plus) ; oeuvre.vente_sur_site : commande sur
 *   Tala DZ proposée (vrai par défaut, comme aujourd'hui).
 * Colonnes ajoutées vides ou à leur valeur actuelle (DZD, vente sur le site) : aucune donnée existante
 * n'est modifiée. Rejouable.
 */
const COLONNES = (Sequelize) => ({
  evenementusers: {
    devise: { type: Sequelize.STRING(3), allowNull: false, defaultValue: 'DZD' }
  },
  commande: {
    devise: { type: Sequelize.STRING(3), allowNull: false, defaultValue: 'DZD' }
  },
  oeuvre: {
    prix_eur: { type: Sequelize.DECIMAL(10, 2), allowNull: true },
    liens_achat: { type: Sequelize.JSON, allowNull: true },
    vente_sur_site: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true }
  },
  artisanat: {
    prix_eur: { type: Sequelize.DECIMAL(10, 2), allowNull: true }
  }
});

async function existantes(queryInterface, table) {
  const [lignes] = await queryInterface.sequelize.query(`SELECT COLUMN_NAME FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${table}'`);
  return new Set(lignes.map((l) => l.COLUMN_NAME));
}

module.exports = {
  async up(queryInterface, Sequelize) {
    for (const [table, colonnes] of Object.entries(COLONNES(Sequelize))) {
      const deja = await existantes(queryInterface, table);
      for (const [nom, def] of Object.entries(colonnes)) {
        if (!deja.has(nom)) await queryInterface.addColumn(table, nom, def);
      }
    }
  },

  async down(queryInterface, Sequelize) {
    for (const [table, colonnes] of Object.entries(COLONNES(Sequelize))) {
      const deja = await existantes(queryInterface, table);
      for (const nom of Object.keys(colonnes)) {
        if (deja.has(nom)) await queryInterface.removeColumn(table, nom);
      }
    }
  }
};
