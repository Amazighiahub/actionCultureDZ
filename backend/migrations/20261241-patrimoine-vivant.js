// Attention : la descente supprime les tables ci-dessous, donc toutes les fiches « Patrimoine vivant ».
'use strict';

/**
 * Patrimoine vivant (patrimoine culturel immatériel), 2026-12-04, demande de la responsable : fiche conforme au
 * Système descriptif du Ministère de la Culture (fiches N1 et N2, 30 mai 2019). Le code du champ du ministère
 * est rappelé en commentaire. Listes fermées : constants/patrimoineVivant.js.
 *
 * Deux nouvelles tables, aucune table existante modifiée. Rejouable.
 * - patrimoine_vivant : la fiche ;
 * - patrimoine_vivant_lien : liens vers les lieux, événements, œuvres et autres fiches (« Patrimoine vivant ici »
 *   sur la page d'un lieu). Un lien vers un contenu supprimé est ignoré à la lecture.
 */
const FICHE = 'patrimoine_vivant';
const LIEN = 'patrimoine_vivant_lien';

async function tables(queryInterface) {
  const [lignes] = await queryInterface.sequelize.query(`SELECT TABLE_NAME FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('${FICHE}', '${LIEN}')`);
  return new Set(lignes.map((l) => l.TABLE_NAME));
}

module.exports = {
  async up(queryInterface, Sequelize) {
    const { INTEGER, STRING, TEXT, JSON: JSONT, BOOLEAN, DATE, DECIMAL, SMALLINT } = Sequelize;
    const deja = await tables(queryInterface);

    if (!deja.has(FICHE)) {
      await queryInterface.createTable(FICHE, {
        id_element: { type: INTEGER, primaryKey: true, autoIncrement: true },
        numero_gestionnaire: { type: STRING(50), allowNull: true },              // NGEST
        nom: { type: JSONT, allowNull: false },                                  // DESI
        autres_noms: { type: JSONT, allowNull: true },                           // APPL
        unite_etude: { type: STRING(12), allowNull: false, defaultValue: 'simple' }, // ETUD
        id_parent: {                                                             // ECOMP
          type: INTEGER, allowNull: true,
          references: { model: FICHE, key: 'id_element' }, onDelete: 'SET NULL', onUpdate: 'CASCADE',
        },
        typologie: { type: JSONT, allowNull: true },                             // TYPO
        rapport_principal: { type: STRING(20), allowNull: true },                // recherche par grand rapport
        parties_immaterielles: { type: JSONT, allowNull: true },                 // PARTI
        parties_materielles: { type: JSONT, allowNull: true },                   // PARTM
        domaines: { type: JSONT, allowNull: true },                              // DOM
        domaine_autre: { type: STRING(200), allowNull: true },
        wilayas: { type: JSONT, allowNull: true },                               // WIL
        communes: { type: JSONT, allowNull: true },                              // DAIRA, COM
        village: { type: STRING(200), allowNull: true },                         // VILL
        adresse: { type: STRING(300), allowNull: true },                         // ADRS
        latitude: { type: DECIMAL(10, 7), allowNull: true },                     // COOR
        longitude: { type: DECIMAL(10, 7), allowNull: true },
        zones: { type: JSONT, allowNull: true },                                 // ZONE
        inscription_nationale: { type: BOOLEAN, allowNull: false, defaultValue: false }, // BDDN
        annee_nationale: { type: SMALLINT, allowNull: true },
        unesco: { type: STRING(20), allowNull: false, defaultValue: 'non' },     // UNES
        annee_unesco: { type: SMALLINT, allowNull: true },
        detenteurs: { type: TEXT, allowNull: true },                             // DETEN
        description: { type: JSONT, allowNull: true },                           // DESC
        histoire: { type: JSONT, allowNull: true },                              // HIST (documenté)
        recits: { type: JSONT, allowNull: true },                                // HIST (mythes, légendes)
        periode: { type: JSONT, allowNull: true },                               // quand la pratique a lieu (Tala DZ)
        langues: { type: JSONT, allowNull: true },                               // LANG
        transmission: { type: JSONT, allowNull: true },                          // TRANS
        acces_coutumier: { type: JSONT, allowNull: true },                       // RITE
        communautes: { type: JSONT, allowNull: true },                           // GROUP
        praticiens: { type: TEXT, allowNull: true },                             // PRAT
        associations: { type: TEXT, allowNull: true },                           // ASSO
        etat: { type: STRING(15), allowNull: true },                             // ETAT
        changements: { type: JSONT, allowNull: true },                           // CHANG
        menaces_pratique: { type: JSONT, allowNull: true },                      // MENP
        menaces_transmission: { type: JSONT, allowNull: true },                  // MENV
        menaces_precisions: { type: JSONT, allowNull: true },
        sauvegarde: { type: JSONT, allowNull: true },                            // SAUV
        importances: { type: JSONT, allowNull: true },                           // JIMP
        importance_precisions: { type: JSONT, allowNull: true },
        sources: { type: JSONT, allowNull: true },                               // BIBLIO
        documents_figures: { type: JSONT, allowNull: true },                     // DOC
        participation: { type: JSONT, allowNull: true },                         // PARCO
        consentement: { type: STRING(12), allowNull: true },                     // CONCO
        consentement_de: { type: STRING(200), allowNull: true },
        consentement_document_url: { type: STRING(500), allowNull: true },
        restriction: { type: STRING(25), allowNull: false, defaultValue: 'autorisation' }, // RESTR
        personnes_ressources: { type: TEXT, allowNull: true },                   // PERES (jamais public)
        photos: { type: JSONT, allowNull: true },                                // PHOT, APHOT
        audiovisuels: { type: JSONT, allowNull: true },                          // AUDIO
        observations: { type: TEXT, allowNull: true },                           // OBS (jamais public)
        statut: { type: STRING(12), allowNull: false, defaultValue: 'brouillon' },
        id_redacteur: { type: INTEGER, allowNull: true, references: { model: 'user', key: 'id_user' }, onDelete: 'SET NULL', onUpdate: 'CASCADE' }, // RFICH
        pre_valide_par: { type: INTEGER, allowNull: true, references: { model: 'user', key: 'id_user' }, onDelete: 'SET NULL', onUpdate: 'CASCADE' }, // PVALI
        pre_valide_le: { type: DATE, allowNull: true },
        pre_validation_institution: { type: STRING(200), allowNull: true },
        valide_par: { type: INTEGER, allowNull: true, references: { model: 'user', key: 'id_user' }, onDelete: 'SET NULL', onUpdate: 'CASCADE' }, // VALI
        valide_le: { type: DATE, allowNull: true },
        publie_le: { type: DATE, allowNull: true },                              // WEB
        id_dernier_editeur: { type: INTEGER, allowNull: true, references: { model: 'user', key: 'id_user' }, onDelete: 'SET NULL', onUpdate: 'CASCADE' }, // DMAJ
        createdAt: { type: DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
        updatedAt: { type: DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      });
      await queryInterface.addIndex(FICHE, ['statut', 'restriction', 'rapport_principal'], { name: 'idx_pv_public_rapport' });
      await queryInterface.addIndex(FICHE, ['statut', 'etat'], { name: 'idx_pv_etat' });
      await queryInterface.addIndex(FICHE, ['id_parent'], { name: 'idx_pv_parent' });
    }

    if (!deja.has(LIEN)) {
      await queryInterface.createTable(LIEN, {
        id: { type: INTEGER, primaryKey: true, autoIncrement: true },
        id_element: {
          type: INTEGER, allowNull: false,
          references: { model: FICHE, key: 'id_element' }, onDelete: 'CASCADE', onUpdate: 'CASCADE',
        },
        type_lien: { type: STRING(12), allowNull: false },   // lieu, evenement, oeuvre, element
        id_cible: { type: INTEGER, allowNull: false },
        role: { type: STRING(150), allowNull: true },        // « lieu de la pratique », « mausolée du saint »…
        ordre: { type: INTEGER, allowNull: false, defaultValue: 0 },
      });
      await queryInterface.addIndex(LIEN, ['id_element', 'type_lien', 'id_cible'], { name: 'uniq_pv_lien', unique: true });
      // « Patrimoine vivant ici » : fiches liées à un lieu, un événement, une œuvre
      await queryInterface.addIndex(LIEN, ['type_lien', 'id_cible'], { name: 'idx_pv_lien_cible' });
    }
  },

  async down(queryInterface) {
    const deja = await tables(queryInterface);
    if (deja.has(LIEN)) await queryInterface.dropTable(LIEN);
    if (deja.has(FICHE)) await queryInterface.dropTable(FICHE);
  },
};
