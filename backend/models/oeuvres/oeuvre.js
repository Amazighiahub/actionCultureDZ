// models/Oeuvre.js - ⚡ MODIFIÉ POUR I18N
const { DataTypes, Op } = require('sequelize');

module.exports = (sequelize) => {
  const Oeuvre = sequelize.define('Oeuvre', {
    id_oeuvre: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    // ⚡ MODIFIÉ POUR I18N
    titre: {
      type: DataTypes.JSON,
      allowNull: false,
      defaultValue: { fr: '' },
      comment: 'Titre en plusieurs langues { fr: "Le Petit Prince", ar: "الأمير الصغير", en: "The Little Prince" }'
    },
    id_type_oeuvre: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: 'type_oeuvre',
        key: 'id_type_oeuvre'
      }
    },
    id_langue: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: 'langue',
        key: 'id_langue'
      },
      comment: 'Langue originale de l\'oeuvre'
    },
    annee_creation: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    // ⚡ MODIFIÉ POUR I18N
    description: {
      type: DataTypes.JSON,
      allowNull: true,
      defaultValue: {},
      comment: 'Description en plusieurs langues'
    },
    prix: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: true,
      validate: { min: 0 }
    },
    // Prix pour l'étranger, en euros, fixé par le professionnel (facultatif)
    prix_eur: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: true,
      validate: { min: 0 }
    },
    // Où l'acheter ailleurs : [{ libelle, url }] (5 au plus, adresses http(s) vérifiées)
    liens_achat: {
      type: DataTypes.JSON,
      allowNull: true
    },
    // Commande directe sur Tala DZ proposée (sinon : seulement les liens d'achat)
    vente_sur_site: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true
    },
    saisi_par: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: 'user',
        key: 'id_user'
      }
    },
    id_oeuvre_originale: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: 'oeuvre',
        key: 'id_oeuvre'
      }
    },
    // « Ne pas mettre à l'accueil » : photo écartée par l'équipe (migration 20261225)
    exclu_accueil: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    statut: {
      type: DataTypes.ENUM('brouillon', 'en_attente', 'publie', 'rejete', 'archive', 'supprime'),
      allowNull: false,
      defaultValue: 'brouillon',
      index: true
    },
    date_soumission: {
      type: DataTypes.DATE,
      allowNull: true
    },
    date_validation: {
      type: DataTypes.DATE,
      allowNull: true
    },
    validateur_id: {
      type: DataTypes.INTEGER,
      references: {
        model: 'user',
        key: 'id_user'
      }
    },
    raison_rejet: {
      type: DataTypes.TEXT
    },
    est_mis_en_avant: {
      type: DataTypes.BOOLEAN,
      defaultValue: false,
      allowNull: false
    },
    nb_vues: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
      allowNull: false
    },
    // Section Tamazight (migration 20261236, règles : constants/tamazight.js)
    variante_amazighe: { type: DataTypes.STRING(20), allowNull: true, comment: 'kabyle, chaoui, mozabite…' },
    ecrit_par_humain: { type: DataTypes.BOOLEAN, allowNull: true, comment: 'Texte écrit par une personne (pas une traduction automatique)' },
    partage_ouvert: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, comment: 'Accord de l’auteur pour le partage sous licence ouverte' },
    partage_ouvert_le: { type: DataTypes.DATE, allowNull: true },
    licence: { type: DataTypes.STRING(20), allowNull: true, comment: 'cc_by_sa quand le partage ouvert est accepté' },
    donnees_ouvertes_valide: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, comment: 'Relu par un modérateur pour la page Données ouvertes' },
    donnees_ouvertes_par: { type: DataTypes.INTEGER, allowNull: true },
    donnees_ouvertes_le: { type: DataTypes.DATE, allowNull: true }
  }, {
    tableName: 'oeuvre',
    timestamps: true,
    createdAt: 'date_creation',
    updatedAt: 'date_modification',
    indexes: [
      {
        unique: true,
        fields: ['id_langue', 'id_oeuvre_originale']
      },
      { fields: ['statut'] },
      { fields: ['saisi_par'] },
      { fields: ['date_creation'] },
      { fields: ['id_type_oeuvre'] },
      { fields: ['nb_vues'] },
      { fields: ['validateur_id'] },
      { fields: ['est_mis_en_avant'] }
    ]
  });

  // Associations
  Oeuvre.associate = (models) => {
    Oeuvre.belongsTo(models.TypeOeuvre, { foreignKey: 'id_type_oeuvre', onDelete: 'RESTRICT' });
    Oeuvre.belongsTo(models.Langue, { foreignKey: 'id_langue', onDelete: 'RESTRICT' });
    Oeuvre.belongsTo(models.User, { as: 'Saiseur', foreignKey: 'saisi_par', onDelete: 'SET NULL' });
    Oeuvre.belongsTo(models.User, { as: 'Validateur', foreignKey: 'validateur_id', onDelete: 'SET NULL' });
    Oeuvre.belongsTo(models.Oeuvre, { as: 'OeuvreOriginale', foreignKey: 'id_oeuvre_originale', onDelete: 'SET NULL' });
    Oeuvre.hasMany(models.OeuvreIntervenant, { foreignKey: 'id_oeuvre', onDelete: 'CASCADE' });

    Oeuvre.hasMany(models.Oeuvre, {
      as: 'Traductions',
      foreignKey: 'id_oeuvre_originale',
      onDelete: 'SET NULL'
    });
    
    Oeuvre.belongsToMany(models.User, { 
      through: models.OeuvreUser, 
      foreignKey: 'id_oeuvre',
      as: 'Users'
    });
    
    Oeuvre.belongsToMany(models.Editeur, { 
      through: models.OeuvreEditeur, 
      foreignKey: 'id_oeuvre' 
    });
    
    Oeuvre.belongsToMany(models.Categorie, { 
      through: models.OeuvreCategorie, 
      foreignKey: 'id_oeuvre' 
    });
    
    Oeuvre.belongsToMany(models.TagMotCle, { 
      through: models.OeuvreTag, 
      foreignKey: 'id_oeuvre',
      as: 'Tags'
    });
    
    Oeuvre.belongsToMany(models.Evenement, { 
      through: models.EvenementOeuvre, 
      foreignKey: 'id_oeuvre' 
    });
    
    Oeuvre.hasOne(models.Livre, { foreignKey: 'id_oeuvre', onDelete: 'CASCADE' });
    Oeuvre.hasOne(models.Film, { foreignKey: 'id_oeuvre', onDelete: 'CASCADE' });
    Oeuvre.hasOne(models.AlbumMusical, { foreignKey: 'id_oeuvre', onDelete: 'CASCADE' });
    Oeuvre.hasOne(models.Article, { foreignKey: 'id_oeuvre', onDelete: 'CASCADE' });
    Oeuvre.hasOne(models.ArticleScientifique, { foreignKey: 'id_oeuvre', onDelete: 'CASCADE' });
    Oeuvre.hasOne(models.Artisanat, { foreignKey: 'id_oeuvre', onDelete: 'CASCADE' });
    Oeuvre.hasOne(models.OeuvreArt, { foreignKey: 'id_oeuvre', onDelete: 'CASCADE' });

    Oeuvre.hasMany(models.Media, { foreignKey: 'id_oeuvre', onDelete: 'CASCADE' });
    Oeuvre.hasMany(models.CritiqueEvaluation, { foreignKey: 'id_oeuvre', onDelete: 'CASCADE' });
  };

  Oeuvre.prototype.estUneTraduction = function() {
    return this.id_oeuvre_originale !== null;
  };

  Oeuvre.prototype.getTraductions = async function() {
    if (this.estUneTraduction()) {
      return await Oeuvre.findAll({
        where: {
          id_oeuvre_originale: this.id_oeuvre_originale,
          id_oeuvre: { [Op.ne]: this.id_oeuvre }
        },
        include: [{ model: sequelize.models.Langue }]
      });
    } else {
      return await Oeuvre.findAll({
        where: { id_oeuvre_originale: this.id_oeuvre },
        include: [{ model: sequelize.models.Langue }]
      });
    }
  };

  // Hooks
  Oeuvre.addHook('beforeCreate', (oeuvre) => {
    if (!['brouillon', 'en_attente'].includes(oeuvre.statut)) {
      oeuvre.statut = 'brouillon';
    }
    if (oeuvre.statut === 'en_attente' && !oeuvre.date_soumission) {
      oeuvre.date_soumission = new Date();
    }
  });

  // Un article ne se vend pas : pas de prix (un prix saisi par erreur s'affichait sur la liste des œuvres)
  Oeuvre.addHook('beforeSave', (oeuvre) => {
    if ([4, 5].includes(Number(oeuvre.id_type_oeuvre)) && oeuvre.prix !== null && oeuvre.prix !== undefined) {
      oeuvre.prix = null;
    }
  });

  Oeuvre.beforeUpdate(async (oeuvre, options) => {
    if (oeuvre.id_oeuvre_originale === oeuvre.id_oeuvre) {
      throw new Error("Une œuvre ne peut pas être sa propre traduction");
    }
  });

  Oeuvre.afterDestroy(async (oeuvre, options) => {
    const { Favori, Vue, Signalement } = sequelize.models;
    const id = oeuvre.id_oeuvre;
    // Dans la transaction de la suppression : si elle est annulée, favoris, vues et signalements restent
    const tx = options?.transaction ? { transaction: options.transaction } : {};
    if (Favori) await Favori.destroy({ where: { type_entite: 'oeuvre', id_entite: id }, ...tx });
    if (Vue) await Vue.destroy({ where: { type_entite: 'oeuvre', id_entite: id }, ...tx });
    if (Signalement) await Signalement.destroy({ where: { type_entite: 'oeuvre', id_entite: id }, ...tx });
  });

  return Oeuvre;
};
