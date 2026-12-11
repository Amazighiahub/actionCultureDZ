/**
 * ServiceRepository - Accès données pour les services culturels
 * Extends BaseRepository avec des méthodes spécifiques aux services
 */

const BaseRepository = require('./baseRepository');
const { PUBLIC_USER_ATTRIBUTES } = require('../constants/publicAttributes');
const { Op } = require('sequelize');
const { conditionRecherche } = require('../utils/multiLangSearchBuilder');
const { whereServicesValides } = require('../utils/servicesVisibles');

class ServiceRepository extends BaseRepository {
  constructor(models) {
    super(models.Service);
    this.models = models;
  }

  /**
   * Inclusions standard
   */
  _defaultIncludes() {
    const includes = [];

    if (this.models.Lieu) {
      includes.push({
        model: this.models.Lieu,
        attributes: ['id_lieu', 'nom', 'adresse', 'latitude', 'longitude'],
        required: false
      });
    }

    if (this.models.User) {
      includes.push({
        model: this.models.User,
        as: 'Professionnel',
        attributes: PUBLIC_USER_ATTRIBUTES,
        required: false
      });
    }

    return includes;
  }

  /**
   * Services validés avec filtres
   */
  async findValidated(options = {}) {
    const { page = 1, limit = 20, type, lieuId } = options;
    // Audit V14 S5 : propriétaire actif seulement (règle commune utils/servicesVisibles)
    const where = whereServicesValides();
    if (type) where.type_service = type;
    if (lieuId) where.id_lieu = parseInt(lieuId);

    return this.findAll({
      page: parseInt(page),
      limit: parseInt(limit),
      where,
      include: this._defaultIncludes(),
      order: [['createdAt', 'DESC']]
    });
  }

  /**
   * Annuaire public : services validés, avec leur lieu et sa wilaya (Commune › Daïra › Wilaya)
   */
  async findAnnuaire() {
    const { Lieu, Commune, Daira, Wilaya, User } = this.models;
    const include = [];
    if (Lieu) {
      include.push({
        model: Lieu, required: false, attributes: ['id_lieu', 'nom', 'adresse', 'latitude', 'longitude', 'communeId'],
        include: Commune ? [{
          model: Commune, required: false, attributes: ['id_commune', 'nom', 'commune_name_ascii', 'dairaId'],
          include: [{ model: Daira, required: false, attributes: ['id_daira', 'wilayaId'], include: [{ model: Wilaya, required: false, attributes: ['id_wilaya', 'nom', 'wilaya_name_ascii', 'codeW'] }] }]
        }] : []
      });
    }
    if (User) include.push({ model: User, as: 'Professionnel', attributes: PUBLIC_USER_ATTRIBUTES, required: false });
    return this.model.findAll({ where: whereServicesValides(), include, order: [['createdAt', 'DESC']], limit: 500 });
  }

  /**
   * Services validés pour le classement par wilaya : identifiant, type et wilaya seulement, sans limite
   * (l'annuaire s'arrête à 500 : les plus anciens sortaient du classement)
   */
  async findPourClassement() {
    const { Lieu, Commune, Daira, Wilaya } = this.models;
    const include = Lieu && Commune ? [{
      model: Lieu, required: false, attributes: ['id_lieu'],
      include: [{ model: Commune, required: false, attributes: ['id_commune'],
        include: [{ model: Daira, required: false, attributes: ['id_daira'],
          include: [{ model: Wilaya, required: false, attributes: ['id_wilaya', 'nom', 'wilaya_name_ascii'] }] }] }]
    }] : [];
    const lignes = await this.model.findAll({ where: whereServicesValides(), attributes: ['id', 'type_service'], include });
    return lignes.map((s) => {
      const p = s.get({ plain: true });
      return { id: p.id, type_service: p.type_service, wilaya: p.Lieu?.Commune?.Daira?.Wilaya || null };
    });
  }

  /**
   * Détail complet d'un service
   */
  async findWithFullDetails(id) {
    const includes = this._defaultIncludes();

    // Enrichir l'include Lieu avec Commune > Daira > Wilaya + LieuMedia
    const lieuInc = includes.find(i => i.model === this.models.Lieu);
    if (lieuInc) {
      lieuInc.include = [];
      if (this.models.Commune) {
        lieuInc.include.push({
          model: this.models.Commune,
          required: false,
          include: [{
            model: this.models.Daira,
            required: false,
            include: [{ model: this.models.Wilaya, required: false }]
          }]
        });
      }
      if (this.models.LieuMedia) {
        lieuInc.include.push({ model: this.models.LieuMedia, required: false });
      }
    }

    return this.model.findByPk(id, { include: includes });
  }

  /**
   * Services par lieu
   */
  async findByLieu(lieuId, options = {}) {
    return this.findAll({
      ...options,
      where: { ...options.where, id_lieu: parseInt(lieuId), ...whereServicesValides() },
      include: this._defaultIncludes(),
      order: [['createdAt', 'DESC']]
    });
  }

  /**
   * Services par professionnel
   */
  async findByProfessionnel(userId, options = {}) {
    return this.findAll({
      ...options,
      where: { ...options.where, id_user: userId },
      include: this._defaultIncludes(),
      order: [['createdAt', 'DESC']]
    });
  }

  /**
   * Recherche multilingue
   */
  async searchServices(query, options = {}) {
    // Recherche publique : services validés uniquement
    return this.search(query, ['nom', 'description'], {
      ...options,
      additionalWhere: { ...options.additionalWhere, ...whereServicesValides() },
      include: this._defaultIncludes(),
      // Les services ont createdAt (timestamps Sequelize), pas date_creation : le tri par défaut de
      // findAll faisait échouer la recherche (« Unknown column 'Service.date_creation' », erreur 500)
      order: options.order || [['createdAt', 'DESC']]
    });
  }

  /**
   * Services des professionnels pour la modération (équipements des sites exclus), par statut
   */
  async findForModeration({ statut, type_service, q, ...options } = {}) {
    const where = { id_user: { [Op.ne]: null } };
    if (['en_attente', 'valide', 'rejete'].includes(statut)) where.statut = statut;
    if (typeof type_service === 'string' && type_service) where.type_service = type_service;
    const recherche = conditionRecherche(this.model.sequelize, 'nom', q, 'Service');
    if (recherche) Object.assign(where, recherche);
    return this.findAll({
      ...options,
      where,
      include: this._defaultIncludes(),
      order: [['createdAt', 'DESC']]
    });
  }

  /**
   * Services en attente de validation (admin)
   */
  async findPending(options = {}) {
    return this.findAll({
      ...options,
      where: { ...options.where, statut: 'en_attente' },
      include: this._defaultIncludes(),
      order: [['createdAt', 'ASC']]
    });
  }

  /**
   * Statistiques
   */
  async getStats() {
    const now = new Date();
    const thisMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [total, validated, pending, thisMonthCount, byType] = await Promise.all([
      this.count(),
      this.count({ statut: 'valide' }),
      this.count({ statut: 'en_attente' }),
      this.count({ createdAt: { [Op.gte]: thisMonth } }),
      this.model.findAll({
        attributes: [
          'type_service',
          [this.model.sequelize.fn('COUNT', this.model.sequelize.col('id')), 'count']
        ],
        group: ['type_service'],
        raw: true,
        limit: 50
      })
    ]);

    return { total, validated, pending, thisMonth: thisMonthCount, byType };
  }
}

module.exports = ServiceRepository;
