// models/misc/emailVerification.js
const { DataTypes, Op } = require('sequelize');
const { empreinteJeton, chiffrerJeton, dechiffrerJeton } = require('../../utils/jetonLien');

// Tous les jetons sont créés par randomBytes(32).toString('hex')
const FORMAT_JETON = /^[a-f0-9]{64}$/;

module.exports = (sequelize) => {
  const EmailVerification = sequelize.define('EmailVerification', {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    id_user: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: 'user',
        key: 'id_user'
      },
      onDelete: 'CASCADE'
    },
    // Empreinte sha256 du jeton, jamais le jeton lui-même (utils/jetonLien)
    token: {
      type: DataTypes.STRING(255),
      allowNull: false,
      unique: true
    },
    // Vrai : `token` est une empreinte. Faux (valeur par défaut) : ligne écrite par l'ancien code pendant la
    // mise en ligne, convertie au démarrage (rattraperJetonsEnClair)
    empreinte: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    type: {
      type: DataTypes.ENUM('email_verification', 'password_reset', 'email_change'),
      defaultValue: 'email_verification'
    },
    expires_at: {
      type: DataTypes.DATE,
      allowNull: false
    },
    used_at: {
      type: DataTypes.DATE,
      allowNull: true
    },
    metadata: {
      type: DataTypes.JSON,
      allowNull: true,
      comment: 'Données additionnelles (ex: nouvel email pour email_change)'
    },
    ip_address: {
      type: DataTypes.STRING(45),
      allowNull: true,
      comment: 'IP de création du token'
    }
  }, {
    tableName: 'email_verifications',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
    indexes: [
      { fields: ['token'], unique: true },
      { fields: ['id_user', 'type'] },
      { fields: ['expires_at'] }
    ]
  });

  EmailVerification.associate = (models) => {
    EmailVerification.belongsTo(models.User, {
      foreignKey: 'id_user',
      as: 'User'
    });
  };

  /**
   * Créer un token de vérification
   * @param {number} userId - ID de l'utilisateur
   * @param {string} type - Type de token (email_verification, password_reset, email_change)
   * @param {object} metadata - Données additionnelles (ex: { newEmail: '...' })
   * @param {string} ipAddress - Adresse IP de la requête
   * @param {number} [dureeHeures] - Durée de validité, si différente de celle du type
   *   (invitation d'un participant importé : 8 jours)
   * @returns la ligne créée ; `.token` y vaut le jeton À ENVOYER (en mémoire seulement : la base
   *   n'a que son empreinte)
   */
  EmailVerification.createVerificationToken = async function(userId, type = 'email_verification', metadata = {}, ipAddress = null, dureeHeures = null) {
    const crypto = require('crypto');
    const token = crypto.randomBytes(32).toString('hex');

    // Durée d'expiration selon le type
    const expiresInHours = {
      'email_verification': 24,
      'password_reset': 2,
      'email_change': 24
    };
    const expiresIn = dureeHeures || expiresInHours[type] || 24;

    // Invalider les anciens tokens non utilisés du même type
    await this.update(
      { used_at: new Date() },
      { where: { id_user: userId, type: type, used_at: null } }
    );

    // Invitation (renvoyable telle quelle pendant 8 jours) ou lien d'un compte jamais activé : copie
    // chiffrée, illisible sans le secret du serveur
    const meta = { ...(metadata || {}) };
    if (meta.invitation || meta.renvoyable) {
      const copie = chiffrerJeton(token);
      if (copie) meta.jeton_chiffre = copie;
    }

    const cree = await this.create({
      id_user: userId,
      token: empreinteJeton(token),
      empreinte: true,
      type: type,
      expires_at: new Date(Date.now() + expiresIn * 60 * 60 * 1000),
      metadata: Object.keys(meta).length > 0 ? meta : null,
      ip_address: ipAddress
    });
    // Jeton à mettre dans le lien : en mémoire seulement (sans marquer de changement, il n'est jamais
    // réécrit en base par un update() ultérieur)
    if (cree?.dataValues) cree.dataValues.token = token;
    else if (cree) cree.token = token;
    return cree;
  };

  /**
   * Vérifier si un utilisateur a un token actif
   * @param {number} userId - ID de l'utilisateur
   * @param {string} type - Type de token
   */
  EmailVerification.hasActiveToken = async function(userId, type = 'email_verification') {
    const count = await this.count({
      where: {
        id_user: userId,
        type: type,
        used_at: null,
        expires_at: { [Op.gt]: new Date() }
      }
    });
    return count > 0;
  };

  /**
   * Dernier lien encore valable et RENVOYABLE (invitation dont la copie chiffrée se relit), avec
   * `.token` = jeton à remettre dans le lien ; null sinon : l'appelant crée alors un nouveau lien.
   */
  EmailVerification.lienActif = async function(userId, type) {
    const lien = await this.findOne({
      where: { id_user: userId, type, used_at: null, expires_at: { [Op.gt]: new Date() } },
      order: [['id', 'DESC']]
    });
    const jeton = lien ? dechiffrerJeton(lien.metadata?.jeton_chiffre) : null;
    if (!jeton || empreinteJeton(jeton) !== lien.token) return null;
    if (lien.dataValues) lien.dataValues.token = jeton;
    else lien.token = jeton;
    return lien;
  };

  /**
   * Vérifier et utiliser un token
   * @param {string} token - Le token à vérifier
   * @param {string} type - Type de token attendu
   * @param {string} ipAddress - IP de la requête (pour logging)
   */
  EmailVerification.verifyToken = async function(token, type = 'email_verification', ipAddress = null) {
    // Seconde barrière, pour tous les appelants : seul un jeton au format exact atteint la base
    if (typeof token !== 'string' || !FORMAT_JETON.test(token)) {
      return {
        success: false,
        error: 'Token invalide ou expiré'
      };
    }

    const verification = await this.findOne({
      where: {
        token: empreinteJeton(token),
        type: type,
        used_at: null,
        expires_at: { [Op.gt]: new Date() }
      },
      include: [{
        model: sequelize.models.User,
        as: 'User'
      }]
    });

    if (!verification) {
      return {
        success: false,
        error: 'Token invalide ou expiré'
      };
    }

    if (!verification.User) {
      return {
        success: false,
        error: 'Utilisateur non trouvé'
      };
    }

    // Marquer le token comme utilisé, d'un seul coup : deux demandes simultanées avec le même lien
    // ne passent plus toutes les deux (avant : lecture puis écriture séparées)
    const [pris] = await this.update(
      { used_at: new Date() },
      { where: { id: verification.id, used_at: null } }
    );
    if (pris !== 1) {
      return {
        success: false,
        error: 'Token invalide ou expiré'
      };
    }

    // Effectuer l'action selon le type
    const user = verification.User;
    let message = 'Vérification réussie';

    if (type === 'email_verification') {
      // Statut : un visiteur en attente devient actif. Un professionnel garde son statut :
      // il est déjà « en attente » depuis l'inscription, et s'il a été validé entre-temps par
      // l'administration, vérifier son e-mail ne doit pas le remettre en attente (ni réactiver
      // un compte suspendu ou banni).
      const TYPE_USER_IDS = { VISITEUR: 1, PROFESSIONNEL: 2, ADMIN: 3 };
      const isVisiteur = user.id_type_user === TYPE_USER_IDS.VISITEUR;
      const maj = { email_verifie: true };
      if (isVisiteur && user.statut === 'en_attente_validation') maj.statut = 'actif';

      await user.update(maj);
      message = 'Email vérifié avec succès';
    } else if (type === 'email_change' && verification.metadata?.newEmail) {
      // Adresse prise par un autre compte depuis la demande : refus clair (avant : erreur 500)
      const prise = await this.sequelize.models.User.findOne({ where: { email: verification.metadata.newEmail }, attributes: ['id_user'] });
      if (prise && Number(prise.id_user) !== Number(user.id_user)) {
        return { success: false, error: 'Cette adresse est déjà utilisée par un autre compte' };
      }
      // Changer l'email
      const oldEmail = user.email;
      await user.update({
        email: verification.metadata.newEmail
      });
      message = `Email changé de ${oldEmail} à ${verification.metadata.newEmail}`;
    }

    return {
      success: true,
      message,
      user,
      verification
    };
  };

  /**
   * Liens encore en clair (écrits par l'ancien code pendant la mise en ligne, entre la migration et le
   * redémarrage) : convertis en empreinte, en une seule requête, au démarrage du serveur. SHA2 de MySQL
   * donne la même empreinte (hexadécimal minuscule) que utils/jetonLien.
   * @returns {Promise<number>} nombre de liens convertis
   */
  EmailVerification.rattraperJetonsEnClair = async function() {
    const [resultat] = await this.sequelize.query(
      'UPDATE email_verifications SET token = SHA2(token, 256), empreinte = 1 WHERE empreinte = 0'
    );
    return Number(resultat?.affectedRows || 0);
  };

  /**
   * Invalider tous les tokens d'un utilisateur
   * @param {number} userId - ID de l'utilisateur
   * @param {string} type - Type de token (optionnel, tous si non spécifié)
   */
  EmailVerification.invalidateUserTokens = async function(userId, type = null) {
    const where = { id_user: userId, used_at: null };
    if (type) {
      where.type = type;
    }

    return this.update(
      { used_at: new Date() },
      { where }
    );
  };

  /**
   * Nettoyer les tokens expirés ou utilisés
   */
  EmailVerification.cleanExpiredTokens = async function() {
    const result = await this.destroy({
      where: {
        [Op.or]: [
          { expires_at: { [Op.lt]: new Date() } },
          { used_at: { [Op.ne]: null } }
        ]
      }
    });
    return result;
  };

  // Alias pour compatibilité
  EmailVerification.cleanExpired = EmailVerification.cleanExpiredTokens;

  /**
   * Obtenir les statistiques des tokens
   */
  EmailVerification.getStats = async function() {
    const now = new Date();

    const [total, pending, expired, used] = await Promise.all([
      this.count(),
      this.count({ where: { used_at: null, expires_at: { [Op.gt]: now } } }),
      this.count({ where: { used_at: null, expires_at: { [Op.lt]: now } } }),
      this.count({ where: { used_at: { [Op.ne]: null } } })
    ]);

    // Stats par type
    const byType = await this.findAll({
      attributes: [
        'type',
        [sequelize.fn('COUNT', sequelize.col('id')), 'count']
      ],
      group: ['type'],
      raw: true
    });

    return {
      total,
      pending,
      expired,
      used,
      byType: byType.reduce((acc, item) => {
        acc[item.type] = parseInt(item.count);
        return acc;
      }, {})
    };
  };

  return EmailVerification;
};

module.exports.FORMAT_JETON = FORMAT_JETON;
