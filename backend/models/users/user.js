const { DataTypes } = require('sequelize');
const { texteLisible } = require('../../helpers/i18n');

module.exports = (sequelize) => {
  const User = sequelize.define('User', {
    // =============================================================================
    // IDENTIFIANTS DE BASE
    // =============================================================================
    id_user: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    
    // ⚡ MODIFIÉ POUR I18N - Noms en JSON
    nom: {
      type: DataTypes.JSON,
      allowNull: false,
      defaultValue: { fr: '', ar: '' },
      comment: 'Nom en plusieurs langues { fr: "...", ar: "...", en: "...", "tz-ltn": "...", "tz-tfng": "..." }'
    },
    prenom: {
      type: DataTypes.JSON,
      allowNull: false,
      defaultValue: { fr: '', ar: '' },
      comment: 'Prénom en plusieurs langues'
    },
    
    email: {
      type: DataTypes.STRING(255),
      allowNull: false,
      unique: true,
      validate: {
        isEmail: true
      }
    },
    password: {
      type: DataTypes.STRING(250),
      allowNull: false
    },

    // =============================================================================
    // INFORMATIONS PERSONNELLES
    // =============================================================================
    id_type_user: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
      index: true,
      references: {
        model: 'type_user',
        key: 'id_type_user'
      },
      comment: 'Référence au type d\'utilisateur'
    },
    date_naissance: {
      type: DataTypes.DATEONLY,
      allowNull: true
    },
    sexe: {
      type: DataTypes.ENUM('M', 'F'),
      allowNull: true,
      comment: 'Sexe de l\'utilisateur (M=Masculin, F=Féminin)'
    },
    telephone: {
      type: DataTypes.STRING(20),
      allowNull: true
    },
    photo_url: {
      type: DataTypes.STRING(255),
      allowNull: true
    },
    
    // ⚡ MODIFIÉ POUR I18N - Biographie en JSON
    biographie: {
      type: DataTypes.JSON,
      allowNull: true,
      defaultValue: {},
      comment: 'Biographie en plusieurs langues'
    },

    // =============================================================================
    // LOCALISATION
    // =============================================================================
    wilaya_residence: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: 'wilayas',
        key: 'id_wilaya'
      },
      comment: 'Wilaya de résidence de l\'utilisateur'
    },
    id_commune: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: 'communes',
        key: 'id_commune'
      },
      comment: 'Commune de résidence (daïra et wilaya s\'en déduisent)'
    },
    adresse: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: 'Adresse complète de l\'utilisateur'
    },

    // =============================================================================
    // STATUTS ET VALIDATION (fusionné: statut_validation supprimé - voir migration 20260312)
    // =============================================================================
    statut: {
      type: DataTypes.ENUM('actif', 'en_attente_validation', 'inactif', 'suspendu', 'banni', 'rejete'),
      defaultValue: 'en_attente_validation',
      allowNull: false,
      comment: 'État global du compte. Pro validé = actif, en attente = en_attente_validation, rejeté = rejete'
    },
    date_validation: {
      type: DataTypes.DATE,
      allowNull: true,
      comment: 'Date de validation du statut professionnel'
    },
    id_user_validate: {
      type: DataTypes.INTEGER,
      allowNull: true,
      index: true,
      references: {
        model: 'user',
        key: 'id_user'
      },
      comment: 'ID de l\'utilisateur qui a validé ce compte'
    },

    // =============================================================================
    // PRÉFÉRENCES
    // =============================================================================
    accepte_newsletter: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      comment: 'Indique si l\'utilisateur accepte de recevoir la newsletter'
    },
    accepte_conditions: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      comment: 'Acceptation des conditions d\'utilisation'
    },
    date_acceptation_conditions: {
      type: DataTypes.DATE,
      allowNull: true,
      comment: 'Date et heure de l\'acceptation des conditions (preuve RGPD Art. 7)'
    },
    ip_acceptation_conditions: {
      type: DataTypes.STRING(45),
      allowNull: true,
      comment: 'Adresse IP lors de l\'acceptation des conditions (preuve RGPD Art. 7)'
    },
    langue_preferee: {
      type: DataTypes.STRING(10),
      defaultValue: 'fr',
      comment: 'Code langue préférée (ex: fr, ar, en, tz-ltn, tz-tfng)'
    },
    theme_prefere: {
      type: DataTypes.ENUM('light', 'dark', 'auto'),
      defaultValue: 'auto',
      comment: 'Thème d\'interface préféré'
    },

    // =============================================================================
    // MÉTADONNÉES
    // =============================================================================
    derniere_connexion: {
      type: DataTypes.DATE,
      allowNull: true
    },
    ip_inscription: {
      type: DataTypes.STRING(45),
      allowNull: true,
      comment: 'Adresse IP lors de l\'inscription'
    },

    // =============================================================================
    // STATISTIQUES UTILISATEUR
    // =============================================================================
    nombre_oeuvres: {
      type: DataTypes.INTEGER,
      defaultValue: 0
    },
    nombre_evenements: {
      type: DataTypes.INTEGER,
      defaultValue: 0
    },
    nombre_favoris: {
      type: DataTypes.INTEGER,
      defaultValue: 0
    },
    nombre_commentaires: {
      type: DataTypes.INTEGER,
      defaultValue: 0
    },
    score_reputation: {
      type: DataTypes.INTEGER,
      defaultValue: 0
    },

    // =============================================================================
    // INFORMATIONS DE SÉCURITÉ
    // =============================================================================
    email_verifie: {
      type: DataTypes.BOOLEAN,
      defaultValue: false
    },
    // Connexion avec Google / Facebook (migration 20261243) : identifiant de la personne chez le fournisseur
    google_id: { type: DataTypes.STRING(64), allowNull: true, unique: 'uq_user_google_id' },
    facebook_id: { type: DataTypes.STRING(64), allowNull: true, unique: 'uq_user_facebook_id' },
    // « Devenir professionnel » (2026-12-06) : métier demandé par un visiteur et date de la demande ;
    // le compte reste visiteur actif jusqu'à la décision de l'équipe (migration 20261245)
    demande_pro_type: { type: DataTypes.INTEGER, allowNull: true },
    demande_pro_le: { type: DataTypes.DATE, allowNull: true },
    telephone_verifie: {
      type: DataTypes.BOOLEAN,
      defaultValue: false
    },
    double_authentification: {
      type: DataTypes.BOOLEAN,
      defaultValue: false
    },
    rappel_verification_envoye: {
      type: DataTypes.BOOLEAN,
      defaultValue: false,
      comment: 'Rappel de vérification email envoyé (cron)'
    },
    notifications_evenements: {
      type: DataTypes.BOOLEAN,
      defaultValue: true,
      comment: 'Accepte les notifications liées aux événements'
    },
    notifications_favoris: {
      type: DataTypes.BOOLEAN,
      defaultValue: true,
      comment: 'Accepte les notifications liées aux favoris'
    },

    // =============================================================================
    // PARAMÈTRES DE CONFIDENTIALITÉ
    // =============================================================================
    profil_public: {
      type: DataTypes.BOOLEAN,
      defaultValue: true
    },
    email_public: {
      type: DataTypes.BOOLEAN,
      defaultValue: false
    },
    telephone_public: {
      type: DataTypes.BOOLEAN,
      defaultValue: false
    },

    // =============================================================================
    // INFORMATIONS PROFESSIONNELLES
    // =============================================================================
    entreprise: {
      type: DataTypes.STRING(255),
      allowNull: true
    },
    siret: {
      type: DataTypes.STRING(14),
      allowNull: true
    },
    specialites: {
      type: DataTypes.JSON,
      allowNull: true,
      defaultValue: [],
      comment: 'Liste des spécialités du professionnel'
    },
    site_web: {
      type: DataTypes.STRING(255),
      allowNull: true,
      validate: {
        isUrl: true
      }
    },
    reseaux_sociaux: {
      type: DataTypes.JSON,
      allowNull: true,
      defaultValue: {},
      comment: 'URLs des réseaux sociaux {facebook, instagram, twitter, linkedin, youtube}'
    },
    articles_presse: {
      type: DataTypes.JSON,
      allowNull: true,
      comment: 'Articles de presse [{titre, media, url, date}] affichés sur le portfolio public'
    },
    // Comment le professionnel veut être payé (services/paiementDirect.js) : jamais public,
    // montré seulement à ses participants et acheteurs
    moyens_paiement: {
      type: DataTypes.JSON,
      allowNull: true
    },

    // =============================================================================
    // VÉRIFICATIONS ET CERTIFICATIONS
    // =============================================================================
    certifications: {
      type: DataTypes.JSON,
      allowNull: true,
      defaultValue: [],
      comment: 'Liste des certifications obtenues'
    },
    documents_fournis: {
      type: DataTypes.JSON,
      allowNull: true,
      defaultValue: [],
      comment: 'URLs des documents justificatifs fournis'
    },
    raison_rejet: {
      type: DataTypes.TEXT,
      allowNull: true,
      comment: 'Raison du rejet de validation professionnel'
    },

    // =============================================================================
    // AUDIT SUSPENSION / MODÉRATION
    // =============================================================================
    suspension_motif: {
      type: DataTypes.TEXT,
      allowNull: true,
      comment: 'Motif de la suspension du compte (audit modération)'
    },
    suspension_jusqu_au: {
      type: DataTypes.DATE,
      allowNull: true,
      comment: 'Date de fin de suspension (NULL = indéfinie). Le cron peut réactiver automatiquement'
    },
    suspendu_par: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: 'user',
        key: 'id_user'
      },
      comment: 'ID de l\'admin ayant suspendu ou réactivé le compte'
    },
    suspendu_le: {
      type: DataTypes.DATE,
      allowNull: true,
      comment: 'Date de la dernière action de suspension/réactivation'
    },

    // =============================================================================
    // PARAMÈTRES DE NOTIFICATION
    // =============================================================================
    notifications_email: {
      type: DataTypes.BOOLEAN,
      defaultValue: true
    },
    notifications_push: {
      type: DataTypes.BOOLEAN,
      defaultValue: true
    },
    notifications_newsletter: {
      type: DataTypes.BOOLEAN,
      defaultValue: true
    },
    notifications_commentaires: {
      type: DataTypes.BOOLEAN,
      defaultValue: true
    },

    // =============================================================================
    // REFRESH TOKEN
    // =============================================================================
    refresh_token: {
      type: DataTypes.STRING(500),
      allowNull: true
    },
    refresh_token_expires: {
      type: DataTypes.DATE,
      allowNull: true
    },

    // =============================================================================
    // SÉCURITÉ MOT DE PASSE
    // =============================================================================
    password_changed_at: {
      type: DataTypes.DATE,
      allowNull: true,
      comment: 'Date du dernier changement de mot de passe (invalidation JWT)'
    }
  }, {
    tableName: 'user',
    timestamps: true,
    createdAt: 'date_creation',
    updatedAt: 'date_modification',

    defaultScope: {
      attributes: {
        exclude: ['password', 'refresh_token', 'refresh_token_expires',
                  'ip_inscription', 'ip_acceptation_conditions',
                  // Coordonnées de paiement : lues seulement par services/paiementDirect.js
                  'moyens_paiement',
                  // Identifiants Google / Facebook : lus seulement par la connexion sociale
                  'google_id', 'facebook_id']
      }
    },

    indexes: [
      {
        name: 'id_index_email',
        fields: ['email'],
        unique: true
      },
      {
        fields: ['id_type_user']
      },
      {
        fields: ['statut']
      },
      {
        fields: ['wilaya_residence']
      },
      {
        fields: ['date_creation']
      },
      {
        fields: ['derniere_connexion']
      },
      {
        fields: ['id_user_validate']
      },
      {
        // Index sur refresh_token pour:
        // 1. Performance (lookup O(log n) au lieu de full table scan)
        // 2. Mitigation timing attack (temps de réponse constant via B-tree)
        name: 'idx_user_refresh_token',
        fields: ['refresh_token']
      }
    ],
    
    hooks: {
      beforeCreate: async (user) => {
        if (user.id_type_user === 1) {
          user.statut = 'actif';
        } else {
          user.statut = 'en_attente_validation';
        }
        
        if (!user.accepte_conditions) {
          throw new Error('Vous devez accepter les conditions d\'utilisation');
        }

        // Le hachage du mot de passe est géré exclusivement par userService
        // (register, changePassword). Ne PAS hacher ici pour éviter un double hash.
      },
      
      beforeUpdate: async (user) => {
        if (user.changed('statut') && user.statut === 'actif') {
          user.date_validation = new Date();
        }

        if (user.changed('password')) {
          user.password_changed_at = new Date();
        }

        // Le hachage du mot de passe est géré exclusivement par userService.changePassword().
        // Ne PAS hacher ici pour éviter un double hash.
      }
    }
  });

  // =============================================================================
  // ASSOCIATIONS
  // =============================================================================
  User.associate = (models) => {
    if (models.Commune) {
      User.belongsTo(models.Commune, { foreignKey: 'id_commune', as: 'Commune', onDelete: 'SET NULL' });
    }
    User.belongsTo(models.TypeUser, {
      foreignKey: 'id_type_user',
      as: 'TypeUser',
      onDelete: 'RESTRICT'
    });

    User.belongsTo(models.User, {
      foreignKey: 'id_user_validate',
      as: 'Validateur',
      onDelete: 'SET NULL'
    });

    User.hasMany(models.User, {
      foreignKey: 'id_user_validate',
      as: 'UsersValides',
      onDelete: 'SET NULL'
    });
    
    User.belongsToMany(models.Role, { 
      through: models.UserRole, 
      foreignKey: 'id_user',
      as: 'Roles'
    });
    
    // otherKey : sans lui, Sequelize joignait sur une colonne « OrganisationIdOrganisation »
    // toujours vide, et la liste des organisations d'un membre restait vide
    User.belongsToMany(models.Organisation, { 
      through: models.UserOrganisation, 
      foreignKey: 'id_user',
      otherKey: 'id_organisation',
      as: 'Organisations'
    });
    
    User.belongsToMany(models.Oeuvre, { 
      through: models.OeuvreUser, 
      foreignKey: 'id_user',
      as: 'Oeuvres'
    });
    
    User.belongsToMany(models.Evenement, { 
      through: models.EvenementUser, 
      foreignKey: 'id_user',
      as: 'Evenements'
    });
    
    User.belongsTo(models.Wilaya, { 
      foreignKey: 'wilaya_residence',
      as: 'Wilaya',
      onDelete: 'SET NULL',
      onUpdate: 'CASCADE'
    });
    
    User.hasMany(models.Oeuvre, { 
      as: 'OeuvresSaisies', 
      foreignKey: 'saisi_par',
      onDelete: 'SET NULL'
    });
    
    User.hasMany(models.Oeuvre, {
      as: 'OeuvresValidees',
      foreignKey: 'validateur_id',
      onDelete: 'SET NULL'
    });

    User.hasMany(models.Evenement, {
      foreignKey: 'id_user',
      as: 'EvenementsOrganises',
      onDelete: 'RESTRICT'
    });
    
    User.hasMany(models.Commentaire, { 
      foreignKey: 'id_user',
      as: 'Commentaires',
      onDelete: 'CASCADE'
    });
    
    User.hasMany(models.CritiqueEvaluation, {
      foreignKey: 'id_user',
      as: 'Critiques',
      onDelete: 'CASCADE'
    });

    // Programme ↔ Intervenant (not User) via ProgrammeIntervenant
    // User accesses programmes through Intervenant.id_user

    User.hasMany(models.Favori, { 
      foreignKey: 'id_user',
      as: 'Favoris',
      onDelete: 'CASCADE'
    });
  };

  // =============================================================================
  // MÉTHODES D'INSTANCE
  // =============================================================================
  
  User.prototype.toPublicJSON = function(lang = 'fr') {
    const values = this.toJSON();

    const PRIVATE_FIELDS = [
      'password', 'refresh_token', 'refresh_token_expires', 'password_changed_at',
      'ip_inscription', 'ip_acceptation_conditions',
      'raison_rejet', 'documents_fournis', 'suspension_motif',
      'suspendu_par', 'suspendu_le', 'rappel_verification_envoye'
    ];
    PRIVATE_FIELDS.forEach(f => delete values[f]);

    // Traduire les champs
    values.nom_display = `${texteLisible(this.prenom, lang)} ${texteLisible(this.nom, lang)}`.trim();
    values.biographie_display = texteLisible(this.biographie, lang);
    
    if (!values.profil_public) {
      delete values.email;
      delete values.telephone;
      delete values.adresse;
      delete values.date_naissance;
    }
    
    if (!values.email_public) delete values.email;
    if (!values.telephone_public) delete values.telephone;
    
    return values;
  };

  return User;
};
