// Connexion ouverte sur un appareil : le téléphone et l'ordinateur ont chacun la leur.
// Seule l'empreinte du jeton est gardée, jamais le jeton lui-même.
const { DataTypes } = require('sequelize');

module.exports = (sequelize) => {
  const SessionConnexion = sequelize.define('SessionConnexion', {
    id_session: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    id_user: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'user', key: 'id_user' } },
    jeton_hash: { type: DataTypes.STRING(64), allowNull: false, unique: true },
    // Jeton précédent, accepté quelques minutes : la réponse a pu se perdre sur un réseau mobile
    jeton_precedent_hash: { type: DataTypes.STRING(64), allowNull: true },
    precedent_jusqua: { type: DataTypes.DATE, allowNull: true },
    expire_le: { type: DataTypes.DATE, allowNull: false },
    date_creation: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  }, {
    tableName: 'session_connexion',
    timestamps: false,
    indexes: [{ fields: ['id_user'] }, { fields: ['jeton_precedent_hash'] }, { fields: ['expire_le'] }],
  });

  /**
   * Seule façon de fermer des connexions : les supprime ET note leur numéro (sid) pour que les jetons
   * d'accès déjà remis soient refusés tout de suite (utils/sessionCache). Dans une transaction, la note
   * est posée après la validation (une annulation ne déconnecte personne).
   * @returns {Promise<number>} nombre de connexions fermées
   */
  SessionConnexion.couper = async function (where, options = {}) {
    const { noterSessionsCoupees } = require('../../utils/sessionCache');
    const lignes = await this.findAll({ where, attributes: ['id_session'], raw: true, ...options });
    const ids = lignes.map((l) => l.id_session);
    if (!ids.length) return 0;
    await this.destroy({ where: { id_session: ids }, ...options });
    if (options.transaction?.afterCommit) {
      options.transaction.afterCommit(() => noterSessionsCoupees(ids).catch(() => {}));
    } else {
      await noterSessionsCoupees(ids);
    }
    return ids.length;
  };

  SessionConnexion.associate = (models) => {
    SessionConnexion.belongsTo(models.User, { foreignKey: 'id_user', as: 'Utilisateur', onDelete: 'CASCADE' });
  };

  return SessionConnexion;
};
