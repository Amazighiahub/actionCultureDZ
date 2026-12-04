const { DataTypes } = require('sequelize');

/** Lien d'une fiche « Patrimoine vivant » vers un lieu, un événement, une œuvre ou une autre fiche (2026-12-04) */
module.exports = (sequelize) => {
  const PatrimoineVivantLien = sequelize.define('PatrimoineVivantLien', {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    id_element: { type: DataTypes.INTEGER, allowNull: false },
    type_lien: { type: DataTypes.STRING(12), allowNull: false },
    id_cible: { type: DataTypes.INTEGER, allowNull: false },
    role: { type: DataTypes.STRING(150), allowNull: true },
    ordre: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  }, {
    tableName: 'patrimoine_vivant_lien',
    timestamps: false,
  });

  PatrimoineVivantLien.associate = (models) => {
    PatrimoineVivantLien.belongsTo(models.PatrimoineVivant, { foreignKey: 'id_element', onDelete: 'CASCADE' });
  };

  return PatrimoineVivantLien;
};
