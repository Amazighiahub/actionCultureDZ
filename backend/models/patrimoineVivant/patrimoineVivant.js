const { DataTypes } = require('sequelize');

/**
 * Fiche « Patrimoine vivant » (patrimoine culturel immatériel), 2026-12-04. Colonnes et codes du ministère :
 * migrations/20261241-patrimoine-vivant.js ; listes fermées : constants/patrimoineVivant.js.
 */
const JSON_COLONNES = [
  'nom', 'autres_noms', 'typologie', 'parties_immaterielles', 'parties_materielles', 'domaines', 'wilayas', 'communes',
  'zones', 'description', 'histoire', 'recits', 'periode', 'langues', 'transmission', 'acces_coutumier', 'communautes',
  'changements', 'menaces_pratique', 'menaces_transmission', 'menaces_precisions', 'sauvegarde', 'importances',
  'importance_precisions', 'sources', 'documents_figures', 'participation', 'photos', 'audiovisuels',
];
const TEXTE_COLONNES = ['detenteurs', 'praticiens', 'associations', 'personnes_ressources', 'observations'];

module.exports = (sequelize) => {
  const attributs = {
    id_element: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    numero_gestionnaire: { type: DataTypes.STRING(50), allowNull: true },
    unite_etude: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'simple' },
    id_parent: { type: DataTypes.INTEGER, allowNull: true },
    rapport_principal: { type: DataTypes.STRING(20), allowNull: true },
    domaine_autre: { type: DataTypes.STRING(200), allowNull: true },
    village: { type: DataTypes.STRING(200), allowNull: true },
    adresse: { type: DataTypes.STRING(300), allowNull: true },
    latitude: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
    longitude: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
    inscription_nationale: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    annee_nationale: { type: DataTypes.SMALLINT, allowNull: true },
    unesco: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'non' },
    annee_unesco: { type: DataTypes.SMALLINT, allowNull: true },
    etat: { type: DataTypes.STRING(15), allowNull: true },
    consentement: { type: DataTypes.STRING(12), allowNull: true },
    consentement_de: { type: DataTypes.STRING(200), allowNull: true },
    consentement_document_url: { type: DataTypes.STRING(500), allowNull: true },
    restriction: { type: DataTypes.STRING(25), allowNull: false, defaultValue: 'autorisation' },
    statut: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'brouillon' },
    id_redacteur: { type: DataTypes.INTEGER, allowNull: true },
    pre_valide_par: { type: DataTypes.INTEGER, allowNull: true },
    pre_valide_le: { type: DataTypes.DATE, allowNull: true },
    pre_validation_institution: { type: DataTypes.STRING(200), allowNull: true },
    valide_par: { type: DataTypes.INTEGER, allowNull: true },
    valide_le: { type: DataTypes.DATE, allowNull: true },
    publie_le: { type: DataTypes.DATE, allowNull: true },
    id_dernier_editeur: { type: DataTypes.INTEGER, allowNull: true },
  };
  for (const c of JSON_COLONNES) attributs[c] = { type: DataTypes.JSON, allowNull: c !== 'nom' };
  for (const c of TEXTE_COLONNES) attributs[c] = { type: DataTypes.TEXT, allowNull: true };

  const PatrimoineVivant = sequelize.define('PatrimoineVivant', attributs, {
    tableName: 'patrimoine_vivant',
    timestamps: true,
  });

  PatrimoineVivant.associate = (models) => {
    PatrimoineVivant.belongsTo(models.PatrimoineVivant, { as: 'Parent', foreignKey: 'id_parent' });
    PatrimoineVivant.hasMany(models.PatrimoineVivant, { as: 'Parties', foreignKey: 'id_parent' });
    if (models.PatrimoineVivantLien) PatrimoineVivant.hasMany(models.PatrimoineVivantLien, { as: 'Liens', foreignKey: 'id_element' });
    if (models.User) {
      PatrimoineVivant.belongsTo(models.User, { as: 'Redacteur', foreignKey: 'id_redacteur' });
      PatrimoineVivant.belongsTo(models.User, { as: 'PreValidateur', foreignKey: 'pre_valide_par' });
      PatrimoineVivant.belongsTo(models.User, { as: 'Validateur', foreignKey: 'valide_par' });
      PatrimoineVivant.belongsTo(models.User, { as: 'DernierEditeur', foreignKey: 'id_dernier_editeur' });
    }
  };

  return PatrimoineVivant;
};

module.exports.JSON_COLONNES = JSON_COLONNES;
module.exports.TEXTE_COLONNES = TEXTE_COLONNES;
