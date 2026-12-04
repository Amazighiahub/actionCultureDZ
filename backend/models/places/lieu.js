// models/Lieu.js - ⚡ MODIFIÉ POUR I18N
const { DataTypes } = require('sequelize');
const { TYPES_PATRIMOINE } = require('../../constants/patrimoineTypes');

module.exports = (sequelize) => {
  const Lieu = sequelize.define('Lieu', {
    id_lieu: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    typeLieu: {
      type: DataTypes.ENUM('Wilaya', 'Daira', 'Commune'),
      allowNull: false,
      comment: 'Division administrative du lieu'
    },
    // ⚡ NOUVEAU - Type de patrimoine pour adapter l'affichage
    typePatrimoine: {
      type: DataTypes.ENUM(...TYPES_PATRIMOINE), // liste et sens : constants/patrimoineTypes.js
      allowNull: false,
      defaultValue: 'monument',
      index: true,
      comment: 'Type de patrimoine pour adapter les fonctionnalités affichées'
    },
    communeId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: 'communes',
        key: 'id_commune'
      }
    },
    localiteId: {
      type: DataTypes.INTEGER,
      references: {
        model: 'localite',
        key: 'id_localite'
      }
    },
    // ⚡ MODIFIÉ POUR I18N
    nom: {
      type: DataTypes.JSON,
      allowNull: false,
      defaultValue: { fr: '' },
      comment: 'Nom du lieu en plusieurs langues { fr: "Casbah d\'Alger", ar: "قصبة الجزائر", en: "Casbah of Algiers" }'
    },
    // ⚡ MODIFIÉ POUR I18N
    adresse: {
      type: DataTypes.JSON,
      allowNull: false,
      defaultValue: { fr: '' },
      comment: 'Adresse en plusieurs langues'
    },
    latitude: {
      type: DataTypes.DECIMAL(10, 8),
      allowNull: false,
      validate: {
        min: -90,
        max: 90
      }
    },
    longitude: {
      type: DataTypes.DECIMAL(11, 8),
      allowNull: false,
      validate: {
        min: -180,
        max: 180
      }
    },
    id_createur: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: 'user',
        key: 'id_user'
      },
      comment: 'Utilisateur qui a créé ce lieu (pour notifications de contributions)'
    },
    // « Ne pas mettre à l'accueil » : photo écartée par l'équipe (migration 20261225)
    exclu_accueil: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    statut: {
      type: DataTypes.ENUM('brouillon', 'publie', 'archive'),
      allowNull: false,
      defaultValue: 'publie',
      comment: 'Statut de publication du lieu'
    },
    // Points de visite : un lieu peut appartenir à un autre (Timgad › Musée › Salle 3)
    id_lieu_parent: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: 'lieu',
        key: 'id_lieu'
      },
      comment: 'Site auquel appartient ce point de visite (null = lieu principal)'
    },
    ordre_visite: {
      type: DataTypes.INTEGER,
      allowNull: true,
      comment: 'Ordre du point dans la visite de son site'
    },
    repere: {
      type: DataTypes.JSON,
      allowNull: true,
      comment: 'Repère d\'un point intérieur sans GPS propre { fr: "1er étage, salle 3" }'
    },
    // Statut de protection (2026-12-04) : listes dans constants/patrimoineTypes.js
    protection: { type: DataTypes.STRING(25), allowNull: true },
    protection_date: { type: DataTypes.DATEONLY, allowNull: true },
    protection_reference: { type: DataTypes.STRING(200), allowNull: true },
    unesco: { type: DataTypes.STRING(25), allowNull: true },
    unesco_annee: { type: DataTypes.SMALLINT, allowNull: true },
    parc_culturel: { type: DataTypes.STRING(30), allowNull: true }
  }, {
    tableName: 'lieu',
    timestamps: true,
    indexes: [
      {
        fields: ['latitude', 'longitude']
      },
      {
        fields: ['communeId']
      },
      {
        fields: ['localiteId']
      },
      {
        fields: ['typePatrimoine']
      },
      {
        fields: ['typeLieu']
      },
      {
        fields: ['createdAt']
      },
      {
        name: 'idx_lieu_parent',
        fields: ['id_lieu_parent']
      }
    ]
  });

  // Associations
  Lieu.associate = (models) => {
    Lieu.belongsTo(models.Commune, { foreignKey: 'communeId', onDelete: 'RESTRICT' });
    Lieu.belongsTo(models.Localite, { foreignKey: 'localiteId', onDelete: 'SET NULL' });
    Lieu.belongsTo(models.User, { as: 'Createur', foreignKey: 'id_createur', onDelete: 'SET NULL' });

    // Points de visite (site › point › sous-point)
    Lieu.belongsTo(models.Lieu, { as: 'Parent', foreignKey: 'id_lieu_parent', onDelete: 'SET NULL' });
    Lieu.hasMany(models.Lieu, { as: 'SousLieux', foreignKey: 'id_lieu_parent', onDelete: 'SET NULL' });
    
    Lieu.hasOne(models.DetailLieu, { foreignKey: 'id_lieu', onDelete: 'CASCADE' });
    Lieu.hasMany(models.Service, { foreignKey: 'id_lieu', onDelete: 'CASCADE' });
    Lieu.hasMany(models.LieuMedia, { foreignKey: 'id_lieu', onDelete: 'CASCADE' });
    Lieu.hasMany(models.QRCode, { foreignKey: 'id_lieu', onDelete: 'CASCADE' });
    
    Lieu.hasMany(models.Evenement, { foreignKey: 'id_lieu', onDelete: 'SET NULL' });
    Lieu.hasMany(models.Programme, { foreignKey: 'id_lieu', onDelete: 'SET NULL' });
    
    Lieu.belongsToMany(models.Parcours, {
      through: models.ParcoursLieu,
      foreignKey: 'id_lieu',
      otherKey: 'id_parcours'
    });

    Lieu.hasMany(models.ParcoursLieu, {
      foreignKey: 'id_lieu',
      as: 'ParcoursLieux',
      onDelete: 'CASCADE'
    });

    if (models.LieuIntervenant) {
      Lieu.hasMany(models.LieuIntervenant, {
        foreignKey: 'id_lieu',
        as: 'LieuIntervenants',
        onDelete: 'CASCADE'
      });

      Lieu.belongsToMany(models.Intervenant, {
        through: models.LieuIntervenant,
        foreignKey: 'id_lieu',
        otherKey: 'id_intervenant',
        as: 'Intervenants'
      });
    }
  };

  Lieu.afterDestroy(async (lieu, options) => {
    const { Favori, Vue, Signalement } = sequelize.models;
    const id = lieu.id_lieu;
    // Dans la transaction de la suppression : si elle est annulée, favoris, vues et signalements restent
    const tx = options?.transaction ? { transaction: options.transaction } : {};
    if (Favori) await Favori.destroy({ where: { type_entite: 'lieu', id_entite: id }, ...tx });
    if (Vue) await Vue.destroy({ where: { type_entite: 'lieu', id_entite: id }, ...tx });
    if (Signalement) await Signalement.destroy({ where: { type_entite: 'lieu', id_entite: id }, ...tx });
  });

  return Lieu;
};
