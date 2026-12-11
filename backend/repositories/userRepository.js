/**
 * UserRepository - Repository pour les utilisateurs
 * Étend BaseRepository avec des méthodes spécifiques aux utilisateurs
 */
const BaseRepository = require('./baseRepository');
const { Op, fn, col } = require('sequelize');
const { buildMultiLangSearch } = require('../utils/multiLangSearchBuilder');
const crypto = require('crypto');

// Compte réservé « Utilisateur supprimé » (voir _getDeletedUserSentinel)
const DELETED_USER_EMAIL = 'deleted-user@invalid.local';
const { PUBLIC_USER_PROFILE_ATTRIBUTES, PROFESSIONAL_TYPE_IDS, stripPrivateContact } = require('../constants/publicAttributes');
const { conditionNom, colonnesNom } = require('./rechercheNom');
const { triParNom } = require('../utils/triParNom');
const { STATUTS_EVENEMENT_PUBLICS } = require('../services/liensExternes');


class UserRepository extends BaseRepository {
  constructor(models) {
    super(models.User);
    this.models = models;
  }

  /**
   * Trouve un utilisateur par email
   * @param {string} email
   * @param {Object} [options]
   * @param {boolean} [options.includeRoles] - Charge aussi les rôles (nécessaire pour
   *   détecter un admin lors du login, par exemple)
   */
  async findByEmail(email, options = {}) {
    // Un tableau deviendrait « email IN (…) » et pourrait désigner un autre compte
    if (typeof email !== 'string') return null;
    const { includeRoles, includeAuth, ...rest } = options;
    const finalOptions = { ...rest };

    if (includeRoles && this.models.Role) {
      finalOptions.include = [
        ...(finalOptions.include || []),
        {
          model: this.models.Role,
          as: 'Roles',
          through: { attributes: [] },
          required: false
        }
      ];
    }

    // includeAuth: true → bypass defaultScope pour avoir password + refresh_token
    if (includeAuth) {
      return this.model.unscoped().findOne({ where: { email }, ...finalOptions });
    }
    return this.findOne({ email }, finalOptions);
  }

  /**
   * Connexion avec Google / Facebook : compte relié à cet identifiant du fournisseur, avec ses rôles.
   * @param {'google_id'|'facebook_id'} colonne
   */
  async findByFournisseur(colonne, idFournisseur) {
    if (!['google_id', 'facebook_id'].includes(colonne) || typeof idFournisseur !== 'string' || !idFournisseur) return null;
    const include = this.models.Role ? [{ model: this.models.Role, as: 'Roles', through: { attributes: [] }, required: false }] : [];
    return this.model.unscoped().findOne({ where: { [colonne]: idFournisseur }, include });
  }

  /**
   * Trouve les utilisateurs en attente de validation
   */
  async findPendingValidation(options = {}) {
    return this.findAll({
      ...options,
      where: {
        ...options.where,
        statut: 'en_attente_validation'
      },
      order: [['date_creation', 'ASC']]
    });
  }

  /**
   * Trouve les utilisateurs actifs
   */
  async findActive(options = {}) {
    return this.findAll({
      ...options,
      where: {
        ...options.where,
        statut: 'actif'
      }
    });
  }

  /**
   * Trouve les utilisateurs par type
   */
  async findByType(typeUser, options = {}) {
    return this.findAll({
      ...options,
      where: {
        ...options.where,
        id_type_user: typeUser
      }
    });
  }

  /**
   * Trouve les professionnels validés
   */
  /**
   * Filtres (page Professionnels) : chaque groupe accepte plusieurs choix (l'un OU l'autre), les groupes
   * se cumulent. types : métiers ; typesOrganisation : types d'organisation (validée, rattachement actif) ;
   * propose : 'oeuvres' (publiées), 'evenements' (publics), 'services' (validés), mêmes règles que le portfolio.
   */
  async findValidatedProfessionals({ q, type, types, wilaya, typesOrganisation, propose, ...options } = {}) {
    // Route publique : uniquement le profil public, contact selon les préférences
    const entiers = (v) => [...new Set(String(v ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    // Un type qui n'est pas un métier (visiteur, administrateur) ne filtre rien et n'ouvre rien
    const metiers = entiers(types ?? type).filter((id) => PROFESSIONAL_TYPE_IDS.includes(id));
    const organisations = entiers(typesOrganisation).slice(0, 30);
    const offres = [...new Set(String(propose ?? '').split(','))].filter((o) => ['oeuvres', 'evenements', 'services'].includes(o));
    const wilayaDemandee = Number(wilaya);
    const sequelize = this.model.sequelize;
    // « poétesse », « céramiste » : les métiers saisis par le professionnel sont cherchés aussi
    const recherche = (await colonnesNom(this.models)).user ? '`User`.`nom_recherche`' : null;
    const nom = conditionNom(sequelize, q, { nom: '`User`.`nom`', prenom: '`User`.`prenom`', recherche, autres: ['CAST(`User`.`specialites` AS CHAR)'] });

    const moi = '`User`.`id_user`';
    const conditions = [];
    if (nom) conditions.push(sequelize.literal(`(${nom})`));
    // Identifiants déjà réduits à des entiers : pas d'injection possible
    if (organisations.length) {
      conditions.push(sequelize.literal(`EXISTS (SELECT 1 FROM userorganisation uo
        JOIN organisation o ON o.id_organisation = uo.id_organisation
        WHERE uo.id_user = ${moi} AND uo.actif = 1 AND o.statut = 'valide'
          AND o.id_type_organisation IN (${organisations.join(',')}))`));
    }
    const sousRequetes = {
      oeuvres: `EXISTS (SELECT 1 FROM oeuvre o WHERE o.statut = 'publie' AND (o.saisi_par = ${moi}
        OR EXISTS (SELECT 1 FROM oeuvre_user ou WHERE ou.id_oeuvre = o.id_oeuvre AND ou.id_user = ${moi})))`,
      evenements: `EXISTS (SELECT 1 FROM evenement e WHERE e.id_user = ${moi}
        AND e.statut IN (${STATUTS_EVENEMENT_PUBLICS.map((s) => sequelize.escape(s)).join(',')}))`,
      services: `EXISTS (SELECT 1 FROM services s WHERE s.id_user = ${moi} AND s.statut = 'valide')`,
    };
    if (offres.length) conditions.push(sequelize.literal(`(${offres.map((o) => sousRequetes[o]).join(' OR ')})`));

    const result = await this.findAll({
      ...options,
      attributes: PUBLIC_USER_PROFILE_ATTRIBUTES,
      where: {
        id_type_user: metiers.length ? { [Op.in]: metiers } : { [Op.in]: PROFESSIONAL_TYPE_IDS },
        statut: 'actif',
        profil_public: true,
        accepte_conditions: true,
        ...(Number.isInteger(wilayaDemandee) && wilayaDemandee > 0 ? { wilaya_residence: wilayaDemandee } : {}),
        ...(conditions.length ? { [Op.and]: conditions } : {})
      }
    });
    result.data.forEach(stripPrivateContact);
    return result;
  }

  /**
   * Professionnel validé (compte actif) au profil public : identité minimale, ou null.
   * Sert au QR code du portfolio (un profil privé n'a pas de page publique vers laquelle mener).
   */
  async findPublicProfessional(userId) {
    return this.model.findOne({
      where: { id_user: userId, statut: 'actif', id_type_user: { [Op.in]: PROFESSIONAL_TYPE_IDS }, profil_public: true },
      attributes: ['id_user', 'nom', 'prenom'],
      raw: true
    });
  }

  /**
   * Portfolio public d'un professionnel : profil + contenus PUBLIÉS uniquement.
   * Tout professionnel validé (compte actif) au profil public a un portfolio public. Renvoie null pour
   * un visiteur, un compte en attente ou suspendu, un administrateur, ou un profil rendu privé
   * (comme l'annuaire et la recherche), sauf `inclurePrive` : la personne elle-même ou l'équipe.
   * @param {number} userId
   * @param {{ inclurePrive?: boolean }} [options]
   * @returns {Promise<object|null>}
   */
  async findPublicPortfolio(userId, { inclurePrive = false } = {}) {
    const { Commune, Daira, Wilaya, TypeUser, Oeuvre, OeuvreUser, Media, TypeOeuvre, Artisanat, Evenement, Service } = this.models;
    const LIMIT = 60;

    const user = await this.model.findOne({
      where: {
        id_user: userId,
        statut: 'actif',
        id_type_user: { [Op.in]: PROFESSIONAL_TYPE_IDS },
        ...(inclurePrive ? {} : { profil_public: true })
      },
      attributes: PUBLIC_USER_PROFILE_ATTRIBUTES,
      include: [
        ...(TypeUser ? [{ model: TypeUser, as: 'TypeUser', attributes: ['id_type_user', 'nom_type'], required: false }] : []),
        ...(Commune ? [{
          model: Commune,
          as: 'Commune',
          // Noms latins aussi : en français et en anglais, la commune s'affichait en arabe (2026-11-27)
          attributes: ['id_commune', 'nom', 'commune_name_ascii'],
          required: false,
          include: Daira ? [{
            model: Daira,
            attributes: ['id_daira', 'nom'],
            include: Wilaya ? [{ model: Wilaya, attributes: ['id_wilaya', 'nom', 'wilaya_name_ascii'] }] : []
          }] : []
        }] : [])
      ]
    });
    if (!user) return null;
    stripPrivateContact(user);

    // Œuvres dont il est l'auteur (saisie) ou un contributeur déclaré
    const contributions = OeuvreUser
      ? (await OeuvreUser.findAll({ where: { id_user: userId }, attributes: ['id_oeuvre'], raw: true })).map((r) => r.id_oeuvre)
      : [];
    const firstMedia = Media
      ? [{ model: Media, attributes: ['id_media', 'url', 'type_media', 'id_oeuvre'], required: false, separate: true, order: [['id_media', 'ASC']] }]
      : [];

    const [oeuvres, artisanats, evenements, services] = await Promise.all([
      Oeuvre ? Oeuvre.findAll({
        where: {
          statut: 'publie',
          id_type_oeuvre: { [Op.ne]: 7 }, // l'artisanat a son propre onglet
          [Op.or]: [{ saisi_par: userId }, ...(contributions.length ? [{ id_oeuvre: { [Op.in]: contributions } }] : [])]
        },
        attributes: ['id_oeuvre', 'titre', 'id_type_oeuvre', 'annee_creation', 'date_creation'],
        include: [
          ...(TypeOeuvre ? [{ model: TypeOeuvre, attributes: ['id_type_oeuvre', 'nom_type'], required: false }] : []),
          ...firstMedia
        ],
        order: [['date_creation', 'DESC']],
        limit: LIMIT
      }) : [],
      Artisanat && Oeuvre ? Artisanat.findAll({
        attributes: ['id_artisanat', 'prix'],
        include: [{
          model: Oeuvre,
          where: { statut: 'publie', saisi_par: userId },
          required: true,
          attributes: ['id_oeuvre', 'titre', 'date_creation'],
          include: firstMedia
        }],
        order: [[Oeuvre, 'date_creation', 'DESC']],
        limit: LIMIT
      }) : [],
      Evenement ? Evenement.findAll({
        where: { id_user: userId, statut: { [Op.in]: STATUTS_EVENEMENT_PUBLICS } },
        attributes: ['id_evenement', 'nom_evenement', 'date_debut', 'date_fin', 'image_url', 'statut'],
        order: [['date_debut', 'DESC']],
        limit: LIMIT
      }) : [],
      Service ? Service.findAll({
        where: { id_user: userId, statut: 'valide' },
        attributes: ['id', 'nom', 'type_service', 'description', 'photo_url'],
        limit: LIMIT
      }) : []
    ]);

    const plain = (rows) => rows.map((r) => (r.get ? r.get({ plain: true }) : r));
    return {
      profil: user.get ? user.get({ plain: true }) : user,
      oeuvres: plain(oeuvres),
      artisanats: plain(artisanats),
      evenements: plain(evenements),
      services: plain(services),
      // Articles de presse, YouTube, Instagram, TikTok, Facebook
      liens: this.models.LienExterne ? await require('../services/liensExternes').liensDuPortfolio(this.models, userId) : []
    };
  }

  /**
   * Professionnels proches d'une commune (ou d'une wilaya), classés par proximité :
   * même commune, puis même daïra, puis même wilaya. Profils publics et actifs uniquement.
   * @param {object} params
   * @param {number} [params.communeId]
   * @param {number} [params.wilayaId] - utilisé si aucune commune n'est fournie
   * @param {number[]} [params.types] - métiers (id_type_user) à garder
   * @param {number} [params.excludeUserId]
   * @param {number} [params.limit]
   * @returns {Promise<Array<object>>} objets simples avec un champ `proximite`
   */
  async findNearbyProfessionals({ communeId, wilayaId, types, excludeUserId, limit = 30 } = {}) {
    const { Commune, Daira } = this.models;
    let dairaId = null;
    let targetWilaya = wilayaId || null;
    if (communeId && Commune) {
      const commune = await Commune.findByPk(communeId, {
        attributes: ['id_commune', 'dairaId'],
        include: Daira ? [{ model: Daira, attributes: ['id_daira', 'wilayaId'] }] : []
      });
      if (!commune) return [];
      dairaId = commune.dairaId;
      targetWilaya = commune.Daira?.wilayaId || targetWilaya;
    }
    if (!communeId && !targetWilaya) return [];

    const typeIds = Array.isArray(types) && types.length
      ? types.filter(t => PROFESSIONAL_TYPE_IDS.includes(t))
      : PROFESSIONAL_TYPE_IDS;
    if (!typeIds.length) return [];

    const zone = [];
    if (communeId) zone.push({ id_commune: communeId });
    if (dairaId) zone.push({ '$Commune.dairaId$': dairaId });
    if (targetWilaya) zone.push({ wilaya_residence: targetWilaya });

    const rows = await this.model.findAll({
      where: {
        statut: 'actif',
        profil_public: true,
        id_type_user: { [Op.in]: typeIds },
        ...(excludeUserId ? { id_user: { [Op.ne]: excludeUserId } } : {}),
        [Op.or]: zone
      },
      attributes: PUBLIC_USER_PROFILE_ATTRIBUTES,
      include: Commune ? [{ model: Commune, as: 'Commune', attributes: ['id_commune', 'nom', 'dairaId'], required: false }] : [],
      limit: 200
    });

    const rank = (u) => {
      if (communeId && Number(u.id_commune) === Number(communeId)) return 0;
      if (dairaId && Number(u.Commune?.dairaId) === Number(dairaId)) return 1;
      return 2;
    };
    const LABELS = ['commune', 'daira', 'wilaya'];
    return rows
      .map(stripPrivateContact)
      .map(u => {
        const plain = u.get ? u.get({ plain: true }) : u;
        return { ...plain, proximite: LABELS[rank(plain)] };
      })
      .sort((a, b) => LABELS.indexOf(a.proximite) - LABELS.indexOf(b.proximite))
      .slice(0, Math.min(Math.max(parseInt(limit, 10) || 30, 1), 50));
  }

  /**
   * Recherche d'utilisateurs
   */
  async searchUsers(query, options = {}, { includePrivate = false } = {}) {
    // Échapper les wildcards LIKE pour éviter la manipulation de résultats
    const escaped = query.replace(/[%_\\]/g, '\\$&');
    // Nom et prénom (texte par langue) : sans majuscules ni accents (avant : « karim » ne trouvait pas « Karim »)
    const criteria = [
      ...buildMultiLangSearch(this.model.sequelize, 'nom', escaped, 'User'),
      ...buildMultiLangSearch(this.model.sequelize, 'prenom', escaped, 'User'),
      { entreprise: { [Op.like]: `%${escaped}%` } }
    ];
    // Recherche par email et comptes non actifs : réservés à l'administration
    if (includePrivate) criteria.push({ email: { [Op.like]: `%${escaped}%` } });

    const result = await this.findAll({
      ...options,
      ...(includePrivate ? {} : { attributes: PUBLIC_USER_PROFILE_ATTRIBUTES }),
      where: {
        [Op.or]: criteria,
        // Un profil privé ou une personne importée qui n'a rien accepté n'apparaît pas dans la recherche
        ...(includePrivate ? {} : { statut: 'actif', profil_public: true, accepte_conditions: true }),
        ...options.where
      }
    });
    if (!includePrivate) result.data.forEach(stripPrivateContact);
    return result;
  }

  /**
   * Obtient un utilisateur avec ses rôles
   */
  async findWithRoles(userId) {
    return this.findById(userId, {
      include: [{
        model: this.models.Role,
        as: 'Roles',
        through: { attributes: [] }
      }]
    });
  }

  /**
   * Obtient un utilisateur avec ses œuvres
   */
  async findWithOeuvres(userId, options = {}) {
    return this.findById(userId, {
      include: [{
        model: this.models.Oeuvre,
        as: 'Oeuvres',
        limit: options.oeuvresLimit || 10,
        order: [['date_creation', 'DESC']]
      }]
    });
  }

  /**
   * Obtient un utilisateur avec ses événements
   */
  async findWithEvenements(userId, options = {}) {
    return this.findById(userId, {
      include: [{
        model: this.models.Evenement,
        as: 'EvenementsOrganises',
        limit: options.evenementsLimit || 10,
        order: [['date_debut', 'DESC']]
      }]
    });
  }

  /**
   * Trouve un utilisateur par refresh token
   */
  async findByIdWithAuth(userId) {
    return this.model.unscoped().findByPk(userId);
  }

  async findByRefreshToken(refreshToken, options = {}) {
    const { transaction, lock } = options;
    // unscoped() car refresh_token est exclu par defaultScope
    return this.model.unscoped().findOne({
      where: { refresh_token: refreshToken },
      ...(transaction ? { transaction } : {}),
      ...(lock ? { lock } : {})
    });
  }

  /**
   * Met à jour la dernière connexion
   */
  async updateLastLogin(userId) {
    return this.update(userId, {
      derniere_connexion: new Date()
    });
  }

  /**
   * Valide un utilisateur
   */
  async validate(userId, validatorId) {
    return this.update(userId, {
      statut: 'actif',
      date_validation: new Date(),
      id_user_validate: validatorId
    });
  }

  /**
   * Refuse un utilisateur
   */
  async reject(userId, validatorId, motif) {
    return this.update(userId, {
      statut: 'rejete',
      date_validation: new Date(),
      id_user_validate: validatorId,
      raison_rejet: motif
    });
  }

  /**
   * Suspend un utilisateur
   * @param {number} userId
   * @param {number} adminId - Admin à l'origine de la suspension
   * @param {number} duree - Durée en jours (0 ou null = indéfinie)
   * @param {string} motif - Motif obligatoire (tracé pour audit)
   */
  async suspend(userId, adminId, duree, motif) {
    const now = new Date();
    const suspensionJusquAu = duree && duree > 0
      ? new Date(now.getTime() + duree * 24 * 60 * 60 * 1000)
      : null;

    // Sinon, un cookie volé redevient utilisable à la réactivation du compte
    await this.models.SessionConnexion?.couper({ id_user: userId });

    return this.update(userId, {
      statut: 'suspendu',
      suspension_motif: motif,
      suspension_jusqu_au: suspensionJusquAu,
      suspendu_par: adminId,
      suspendu_le: now
    });
  }

  /**
   * Réactive un utilisateur (conserve le motif pour historique, mais efface la date de fin)
   */
  async reactivate(userId, adminId) {
    return this.update(userId, {
      statut: 'actif',
      suspension_jusqu_au: null,
      suspendu_par: adminId,
      suspendu_le: new Date()
    });
  }

  /**
   * Liste paginée des utilisateurs avec filtres (dashboard admin)
   * @param {Object} options - { where, page, limit }
   * @returns {Promise<Object>} { data, pagination }
   */
  async findAllFiltered(options = {}) {
    const { where = {}, page = 1, limit = 20 } = options;
    return this.findAll({
      where,
      page,
      limit,
      attributes: ['id_user', 'nom', 'prenom', 'email', 'telephone', 'photo_url',
        'entreprise', 'id_type_user', 'statut', 'wilaya_residence',
        'date_creation', 'derniere_connexion', 'email_verifie', 'demande_pro_type', 'demande_pro_le'],
      include: [{ model: this.models.TypeUser, as: 'TypeUser', attributes: ['id_type_user', 'nom_type'], required: false }],
      order: [['date_creation', 'DESC']]
    });
  }

  /**
   * Recherche rapide d'utilisateurs par champ spécifique (dashboard)
   * @param {Object} whereClause - clause where construite par le service
   * @param {number} limit
   * @returns {Promise<Array>}
   */
  async searchFiltered(whereClause, limit = 20) {
    // Nom JSON trié sans accents ni majuscules (audit V11 BDD-15) : le JSON brut se triait dans un ordre faux
    const { order } = await triParNom(this.model, { colonne: null });
    return this.model.findAll({
      where: whereClause,
      attributes: ['id_user', 'nom', 'prenom', 'email', 'photo_url',
        'entreprise', 'id_type_user', 'statut', 'date_creation'],
      limit,
      order
    });
  }

  /**
   * Utilisateurs en attente de validation (non-visiteurs) paginés
   * @param {Object} options - { page, limit }
   * @returns {Promise<Object>} { data, pagination }
   */
  async findPendingNonVisiteurs(options = {}) {
    const { page = 1, limit = 10 } = options;
    return this.findAll({
      // Comptes professionnels à valider, et visiteurs qui demandent à devenir professionnels (2026-12-06)
      where: {
        [Op.or]: [
          { id_type_user: { [Op.ne]: 1 }, statut: 'en_attente_validation' },
          // Compte actif seulement : un compte suspendu ne peut pas être validé (audit V14 M9)
          { demande_pro_le: { [Op.ne]: null }, statut: 'actif' }
        ]
      },
      page,
      limit,
      attributes: ['id_user', 'nom', 'prenom', 'email', 'photo_url',
        'entreprise', 'id_type_user', 'statut', 'wilaya_residence',
        'date_creation', 'email_verifie', 'demande_pro_type', 'demande_pro_le'],
      // Par date de la demande (sinon d'inscription) : la demande d'un compte ancien n'est plus cachée
      // en bas de la liste (audit V14 M4)
      order: [[fn('COALESCE', col('demande_pro_le'), col('date_creation')), 'DESC']]
    });
  }

  /**
   * Trouve un utilisateur avec ses rôles (attributs limités pour dashboard)
   * @param {number} userId
   * @returns {Promise<Object>}
   */
  async findDetailsWithRoles(userId) {
    return this.findById(userId, {
      attributes: ['id_user', 'nom', 'prenom', 'email', 'telephone', 'photo_url',
        'entreprise', 'bio', 'id_type_user', 'statut', 'wilaya_residence',
        'date_creation', 'derniere_connexion', 'email_verifie', 'date_validation'],
      include: [{
        model: this.models.Role,
        as: 'Roles',
        through: { attributes: [] },
        attributes: ['id_role', 'nom_role']
      }]
    });
  }

  /**
   * Export paginé des utilisateurs avec rôles
   * @param {Object} options - { where, pageSize, maxResults }
   * @returns {Promise<Array>}
   */
  async findForExport(options = {}) {
    const { where = {}, pageSize = 200, maxResults = 2000 } = options;
    const allUsers = [];
    let offset = 0;

    while (allUsers.length < maxResults) {
      const batch = await this.model.findAll({
        where,
        attributes: ['id_user', 'nom', 'prenom', 'email', 'telephone', 'entreprise',
          'id_type_user', 'statut', 'wilaya_residence', 'date_creation', 'derniere_connexion'],
        include: [{
          model: this.models.Role,
          as: 'Roles',
          attributes: ['id_role', 'nom_role'],
          through: { attributes: [] }
        }],
        order: [['date_creation', 'DESC']],
        limit: pageSize,
        offset,
        subQuery: false
      });
      if (batch.length === 0) break;
      allUsers.push(...batch);
      offset += pageSize;
      if (batch.length < pageSize) break;
    }

    return allUsers.length > maxResults ? allUsers.slice(0, maxResults) : allUsers;
  }

  /**
   * Compte réservé auquel sont rattachés les contenus qui exigent un auteur
   * (événements, commentaires, parcours) quand leur auteur supprime son compte.
   * Créé à la volée s'il n'existe pas ; inactif, il ne peut pas se connecter.
   */
  async _getDeletedUserSentinel(transaction) {
    const User = this.model.unscoped();
    let sentinel = await User.findOne({ where: { email: DELETED_USER_EMAIL }, transaction });
    if (!sentinel) {
      sentinel = await User.create({
        email: DELETED_USER_EMAIL,
        // mot de passe aléatoire jamais communiqué : connexion impossible
        password: crypto.randomBytes(32).toString('hex'),
        nom: { fr: 'Utilisateur', ar: 'مستخدم' },
        prenom: { fr: 'supprimé', ar: 'محذوف' },
        id_type_user: 1,
        accepte_conditions: true,
        profil_public: false
      }, { transaction });
    }
    if (sentinel.statut !== 'inactif') {
      await sentinel.update({ statut: 'inactif' }, { transaction });
    }
    return sentinel;
  }

  /**
   * Suppression définitive d'un compte (RGPD art. 17) :
   * - supprime les données personnelles et les liens propres à la personne ;
   * - rattache au compte « Utilisateur supprimé » les contenus qui exigent un auteur ;
   * - détache (NULL) les autres références.
   * Tout ou rien (transaction). Les fichiers (photo, justificatifs) sont renvoyés
   * pour être supprimés APRÈS la transaction par l'appelant.
   * @returns {Promise<{deleted: boolean, type: string, files: string[]}>}
   */
  async hardDeleteUser(userId, options = {}) {
    const { adminId = null, userEmail, userType } = options;
    const m = this.models;
    // validate:false : on écrit des valeurs connues ; les validateurs de modèle
    // (ex. Commentaire) exigent des champs absents d'un update partiel.
    const UPDATE = { validate: false, hooks: false };

    return this.withTransaction(async (transaction) => {
      const tx = { transaction };
      // Même ordre de verrous que les commandes : œuvres, puis compte (sinon interblocage possible avec
      // une commande passée au même moment)
      const verrou = transaction?.LOCK ? { lock: transaction.LOCK.UPDATE } : {};
      if (m.Oeuvre?.findAll) await m.Oeuvre.findAll({ where: { saisi_par: userId }, attributes: ['id_oeuvre'], ...verrou, transaction });
      const user = await this.model.unscoped().findByPk(userId, {
        attributes: ['id_user', 'email', 'photo_url', 'documents_fournis'],
        ...verrou,
        transaction
      });
      // Suppression par la personne elle-même : une commande arrivée entre la vérification et maintenant bloque encore
      if (user && !adminId && m.Commande) {
        const enCours = await require('../services/commandes').commandesEnCours(m, userId, transaction);
        if (enCours > 0) {
          const e = new Error('Vous avez des commandes à régler : voyez « Mes commandes » avant de supprimer votre compte.');
          e.statusCode = 409;
          throw e;
        }
      }
      if (!user) return { deleted: false, type: 'hard', files: [] };
      if (user.email === DELETED_USER_EMAIL) {
        throw new Error('Le compte « Utilisateur supprimé » ne peut pas être supprimé');
      }

      const sentinel = await this._getDeletedUserSentinel(transaction);
      const SENTINEL_ID = sentinel.id_user;
      const reassign = async (Model, column) => {
        if (Model) await Model.update({ [column]: SENTINEL_ID }, { where: { [column]: userId }, ...tx, ...UPDATE });
      };
      const detach = async (Model, column) => {
        if (Model) await Model.update({ [column]: null }, { where: { [column]: userId }, ...tx, ...UPDATE });
      };
      const destroy = async (Model, where) => {
        if (Model) await Model.destroy({ where, ...tx });
      };

      // 1. Données et liens propres à la personne : supprimés
      await destroy(m.UserRole, { id_user: userId });
      await destroy(m.UserOrganisation, { id_user: userId });
      await destroy(m.OeuvreUser, { id_user: userId });
      await destroy(m.EvenementUser, { id_user: userId });
      await destroy(m.Favori, { id_user: userId });
      await destroy(m.Notification, { id_user: userId });
      await destroy(m.PushAbonnement, { id_user: userId });
      await destroy(m.SuiviProfessionnel, { id_user: userId });
      await destroy(m.SuiviProfessionnel, { id_professionnel: userId });
      await destroy(m.EmailVerification, { id_user: userId });
      // index uniques (oeuvre, user) / (entité, signalant) : suppression plutôt que réattribution
      await destroy(m.CritiqueEvaluation, { id_user: userId });
      // Notes des sites : retirées, puis moyenne et nombre recalculés (avant : la moyenne
      // gardait la note d'un compte qui n'existe plus)
      const lieuxNotes = m.LieuNotation
        ? (await m.LieuNotation.findAll({ attributes: ['id_lieu'], where: { id_user: userId }, ...tx })).map(n => n.id_lieu)
        : [];
      await destroy(m.LieuNotation, { id_user: userId });
      for (const idLieu of new Set(lieuxNotes)) {
        if (!m.DetailLieu) break;
        const stats = await m.LieuNotation.findOne({
          attributes: [[fn('AVG', col('note')), 'moyenne'], [fn('COUNT', col('id_lieu_notation')), 'total']],
          where: { id_lieu: idLieu }, raw: true, ...tx
        });
        await m.DetailLieu.update({
          noteMoyenne: Math.round(Number(stats?.moyenne || 0) * 10) / 10,
          nb_notations: Number(stats?.total || 0)
        }, { where: { id_lieu: idLieu }, ...tx });
      }
      await destroy(m.Signalement, { id_user_signalant: userId });
      await destroy(m.Signalement, { type_entite: 'user', id_entite: userId });
      // Photos jointes à ses avis : retirées (l'avis, lui, est rattaché plus bas au compte
      // « Utilisateur supprimé ») ; les fichiers sont effacés après la transaction avec les autres
      const photosAvis = m.CommentairePhoto?.findAll
        ? (await m.CommentairePhoto.findAll({ attributes: ['url'], where: { id_user: userId }, raw: true, ...tx })).map(p => p.url)
        : [];
      await destroy(m.CommentairePhoto, { id_user: userId });
      await detach(m.CommentairePhoto, 'id_moderateur');

      // Avis sur un service déjà noté par « Utilisateur supprimé » : un seul avis par compte et
      // par service (index unique, migration 20261114) → celui-ci est retiré au lieu d'être réattribué
      if (m.Commentaire?.rawAttributes?.id_service) {
        const AVIS_ACTIF = { commentaire_parent_id: null, statut: ['publie', 'en_attente'] };
        const dejaNotes = (await m.Commentaire.findAll({
          attributes: ['id_service'],
          where: { id_user: SENTINEL_ID, id_service: { [Op.ne]: null }, ...AVIS_ACTIF },
          ...tx
        })).map(c => c.id_service);
        if (dejaNotes.length) {
          await m.Commentaire.update({ statut: 'supprime' }, {
            where: { id_user: userId, id_service: dejaNotes, ...AVIS_ACTIF }, ...tx, ...UPDATE
          });
        }
      }

      // Coordonnées de la personne : elles ne restent pas sur ses événements, ni dans la newsletter
      if (m.Evenement) {
        await m.Evenement.update({ contact_email: null, contact_telephone: null },
          { where: { id_user: userId }, ...tx, ...UPDATE });
      }
      if (m.NewsletterAbonne) await m.NewsletterAbonne.destroy({ where: { email: user.email }, ...tx });

      // Commandes : gardées pour l'autre partie (montant, date, état), sans l'adresse, le téléphone
      // ni le message de la personne qui part ; rattachées au compte « Utilisateur supprimé »
      // (avant : la suppression en cascade effaçait l'historique des acheteurs et des vendeurs)
      if (m.Commande) {
        // Sauf les commandes payées pas encore envoyées : le vendeur en a besoin pour expédier
        await m.Commande.update({ adresse: null, telephone: null, message: null },
          { where: { id_acheteur: userId, statut: { [Op.ne]: 'payee' } }, ...tx, ...UPDATE });
        await m.Commande.update({ moyens_paiement: null },
          { where: { id_vendeur: userId }, ...tx, ...UPDATE });
        await reassign(m.Commande, 'id_acheteur');
        await reassign(m.Commande, 'id_vendeur');
      }

      // 2. Contenus qui exigent un auteur : rattachés au compte « Utilisateur supprimé »
      await reassign(m.Evenement, 'id_user');
      await reassign(m.Commentaire, 'id_user');
      await reassign(m.Parcours, 'id_createur');

      // 3. Autres références : détachées
      await detach(m.AuditLog, 'id_admin');
      await detach(m.Oeuvre, 'saisi_par');
      await detach(m.Oeuvre, 'validateur_id');
      await detach(m.Signalement, 'id_moderateur');
      await detach(m.EvenementUser, 'valide_par');
      await detach(m.EvenementOeuvre, 'id_presentateur');
      await detach(m.DetailLieu, 'id_dernier_contributeur');
      await detach(m.Lieu, 'id_createur');
      await detach(m.LieuIntervenant, 'id_contributeur');
      await detach(m.LieuOeuvre, 'id_contributeur');
      await detach(m.IntervenantArticle, 'id_contributeur');
      await detach(m.ArticleRevision, 'id_auteur');
      await detach(m.ArticleRevision, 'id_decideur');
      // Services de la personne : coordonnées effacées et service retiré du public, puis rattaché au compte
      // « Utilisateur supprimé » (détaché, un service sans compte reste affiché comme un ancien service ;
      // téléphone et e-mail restaient en ligne malgré l'effacement demandé)
      if (m.Service) {
        await m.Service.update({ telephone: null, email: null, site_web: null, statut: 'rejete' },
          { where: { id_user: userId }, ...tx, ...UPDATE });
      }
      await reassign(m.Service, 'id_user');
      await detach(m.Vue, 'id_user');
      await detach(m.QRScan, 'id_user');
      await detach(m.UserOrganisation, 'id_superviseur');
      await detach(this.model, 'id_user_validate');
      // Fiche intervenant liée au compte : on retire le lien et les coordonnées personnelles
      if (m.Intervenant) {
        await m.Intervenant.update(
          { id_user: null, email: null, telephone: null },
          { where: { id_user: userId }, ...tx, ...UPDATE }
        );
      }

      // 4. Trace d'audit (sans l'email en clair : empreinte SHA-256)
      if (m.AuditLog) {
        await m.AuditLog.create({
          id_admin: adminId || null,
          action: adminId ? 'DELETE_USER' : 'SELF_DELETE_USER',
          entity_type: 'user',
          entity_id: userId,
          details: {
            method: 'hard_delete',
            email_sha256: crypto.createHash('sha256').update(String(userEmail || user.email || '')).digest('hex'),
            user_type: userType ?? null,
            deleted_at: new Date().toISOString()
          },
          date_action: new Date()
        }, tx);
      }

      // 5. Suppression du compte
      await this.model.unscoped().destroy({ where: { id_user: userId }, ...tx });

      let documents = user.documents_fournis;
      if (typeof documents === 'string') {
        try { documents = JSON.parse(documents); } catch { documents = []; }
      }
      const files = [user.photo_url, ...(Array.isArray(documents) ? documents : []), ...photosAvis]
        .map(f => (typeof f === 'string' ? f : f?.url))
        .filter(Boolean);

      return { deleted: true, type: 'hard', files };
    });
  }

  /**
   * Artisans (non-visiteurs) par wilaya avec type et wilaya inclus
   * @param {number} wilayaId
   * @returns {Promise<Array>}
   */
  async findArtisansByWilaya(wilayaId, options = {}) {
    const { limit = 100, offset = 0 } = options;
    const includes = [];
    if (this.models.TypeUser) {
      includes.push({ model: this.models.TypeUser, as: 'TypeUser', attributes: ['id_type_user', 'nom_type'], required: false });
    }
    if (this.models.Wilaya) {
      includes.push({ model: this.models.Wilaya, as: 'Wilaya', attributes: ['id_wilaya', 'nom', 'codeW'], required: false });
    }

    // Route publique : professionnels actifs uniquement (jamais les admins),
    // contact selon les préférences de confidentialité
    const artisans = await this.model.findAll({
      where: {
        wilaya_residence: parseInt(wilayaId),
        id_type_user: { [Op.in]: PROFESSIONAL_TYPE_IDS },
        statut: 'actif',
        profil_public: true,
        accepte_conditions: true
      },
      attributes: PUBLIC_USER_PROFILE_ATTRIBUTES,
      include: includes,
      limit,
      offset
    });
    return artisans.map(stripPrivateContact);
  }

  /**
   * Statistiques utilisateurs
   */
  async getStats() {
    const [
      total,
      pendingCount,
      activeCount,
      suspendedCount,
      byType
    ] = await Promise.all([
      this.count(),
      this.count({ statut: 'en_attente_validation' }),
      this.count({ statut: 'actif' }),
      this.count({ statut: 'suspendu' }),
      this.model.findAll({
        attributes: [
          'id_type_user',
          [this.model.sequelize.fn('COUNT', this.model.sequelize.col('id_user')), 'count']
        ],
        group: ['id_type_user'],
        raw: true,
        limit: 50
      })
    ]);

    return {
      total,
      pending: pendingCount,
      active: activeCount,
      suspended: suspendedCount,
      byType: byType.reduce((acc, item) => {
        acc[item.id_type_user] = parseInt(item.count);
        return acc;
      }, {})
    };
  }
}

module.exports = UserRepository;
module.exports.DELETED_USER_EMAIL = DELETED_USER_EMAIL;
