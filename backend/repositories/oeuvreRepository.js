/**
 * OeuvreRepository - Repository pour les œuvres
 * Optimise les requêtes et évite les problèmes N+1
 */
const BaseRepository = require('./baseRepository');
const { Op, fn, col, literal } = require('sequelize');
const subtypeRegistry = require('../services/oeuvre/subtypes/subtypeRegistry');
const { conditionAuteurOeuvre, colonnesNom } = require('./rechercheNom');

/**
 * Catalogue des Œuvres : sans les plats. Un article de la section Gastronomie d'un lieu (la rechta…)
 * se lit dans Artisanat › Gastronomie et sur la page du lieu, pas parmi les livres, films et albums.
 */
const HORS_PLATS = literal("`Oeuvre`.`id_oeuvre` NOT IN (SELECT id_oeuvre FROM lieu_oeuvre WHERE section_patrimoine = 'gastronomie')");

class OeuvreRepository extends BaseRepository {
  constructor(models) {
    super(models.Oeuvre);
    this.models = models;
  }

  /**
   * Includes par défaut optimisés
   */
  getDefaultIncludes() {
    return [
      {
        model: this.models.User,
        as: 'Saiseur',
        // Type : le lien vers le portfolio n'est montré que pour un professionnel
        attributes: ['id_user', 'nom', 'prenom', 'photo_url', 'id_type_user']
      },
      {
        model: this.models.TypeOeuvre,
        as: 'TypeOeuvre',
        attributes: ['id_type_oeuvre', 'nom_type', 'description']
      },
      {
        model: this.models.Langue,
        as: 'Langue',
        attributes: ['id_langue', 'nom', 'code']
      },
      {
        model: this.models.Media,
        attributes: ['id_media', 'url', 'type_media', 'titre', 'is_Principale', 'thumbnail_url', 'ordre'],
        required: false
      }
    ];
  }

  /**
   * Trouve les œuvres publiées
   */
  async findPublished(options = {}) {
    return this.findAll({
      ...options,
      where: {
        ...options.where,
        statut: 'publie',
        [Op.and]: [HORS_PLATS]
      },
      include: options.include || this.getDefaultIncludes()
    });
  }

  /**
   * Trouve les œuvres en attente
   */
  async findPending(options = {}) {
    return this.findAll({
      ...options,
      where: {
        ...options.where,
        statut: 'en_attente'
      },
      include: options.include || this.getDefaultIncludes()
    });
  }

  /**
   * Trouve les œuvres par type
   */
  async findByType(typeOeuvreId, options = {}) {
    return this.findAll({
      ...options,
      where: {
        ...options.where,
        id_type_oeuvre: typeOeuvreId,
        statut: 'publie',
        [Op.and]: [HORS_PLATS]
      },
      include: options.include || this.getDefaultIncludes()
    });
  }

  /**
   * Trouve les œuvres d'un créateur
   */
  async findByCreator(userId, options = {}) {
    return this.findAll({
      ...options,
      where: {
        ...options.where,
        saisi_par: userId
      },
      include: options.include || this.getDefaultIncludes()
    });
  }

  /**
   * Trouve les œuvres par catégorie
   */
  async findByCategory(categoryId, options = {}) {
    return this.findAll({
      ...options,
      include: [
        ...this.getDefaultIncludes(),
        {
          model: this.models.Categorie,
          as: 'Categories',
          where: { id_categorie: categoryId },
          through: { attributes: [] }
        }
      ],
      where: {
        ...options.where,
        statut: 'publie',
        [Op.and]: [HORS_PLATS]
      }
    });
  }

  /**
   * Recherche avancée d'œuvres
   */
  async searchAdvanced(params = {}) {
    const {
      query,
      typeOeuvre,
      langue,
      categories,
      anneeMin,
      anneeMax,
      prixMin,
      prixMax,
      page = 1,
      limit = 20,
      sortBy: rawSortBy = 'date_creation',
      sortOrder: rawSortOrder = 'DESC'
    } = params;

    const ALLOWED_SORT_FIELDS = ['date_creation', 'titre', 'prix', 'annee_creation', 'nb_vues'];
    const ALLOWED_SORT_ORDERS = ['ASC', 'DESC'];
    const sortBy = ALLOWED_SORT_FIELDS.includes(rawSortBy) ? rawSortBy : 'date_creation';
    const sortOrder = ALLOWED_SORT_ORDERS.includes((rawSortOrder || '').toUpperCase())
      ? rawSortOrder.toUpperCase() : 'DESC';

    const where = { statut: 'publie' };
    const include = [...this.getDefaultIncludes()];

    // Recherche texte
    if (query) {
      // Colonne texte_recherche (migration 20261120) : titres et descriptions dans les 5 langues,
      // comparés sans accents ni majuscules, calculés à l'écriture (plus 10 JSON_EXTRACT par œuvre et par recherche)
      const pattern = this.model.sequelize.escape(`%${this._sanitizeSearchQuery(query)}%`);
      // Ou le nom de l'auteur : un écrivain se cherche aussi par son nom
      const auteur = conditionAuteurOeuvre(this.model.sequelize, query, 'Oeuvre', await colonnesNom(this.models));
      where[Op.and] = [...(where[Op.and] || []), literal(`(\`Oeuvre\`.\`texte_recherche\` LIKE ${pattern}${auteur ? ` OR ${auteur}` : ''})`)];
    }

    // Filtres
    if (typeOeuvre) where.id_type_oeuvre = typeOeuvre;
    if (langue) where.id_langue = langue;
    if (anneeMin || anneeMax) {
      where.annee_creation = {};
      if (anneeMin) where.annee_creation[Op.gte] = anneeMin;
      if (anneeMax) where.annee_creation[Op.lte] = anneeMax;
    }
    // != null : le contrôleur passe null quand le prix n'est pas demandé ; « prix >= NULL »
    // excluait alors toutes les œuvres (la recherche ne trouvait jamais rien)
    if (prixMin != null || prixMax != null) {
      where.prix = {};
      if (prixMin != null) where.prix[Op.gte] = prixMin;
      if (prixMax != null) where.prix[Op.lte] = prixMax;
    }

    // Filtre par catégories
    if (categories && categories.length > 0) {
      include.push({
        model: this.models.Categorie,
        as: 'Categories',
        where: { id_categorie: { [Op.in]: categories } },
        through: { attributes: [] },
        required: true
      });
    }

    return this.findAll({
      page,
      limit,
      where,
      include,
      // Titre : colonne titre_tri (première langue remplie, indexée) ; le JSON brut se triait dans un ordre faux.
      // Elle est ajoutée aux colonnes lues pour que la requête englobante (pagination) puisse trier dessus.
      ...(sortBy === 'titre' ? { attributes: { include: [[literal('`Oeuvre`.`titre_tri`'), 'titre_tri']] } } : {}),
      order: [[sortBy === 'titre' ? literal('`titre_tri`') : sortBy, sortOrder]]
    });
  }

  /**
   * Trouve une œuvre avec tous ses détails
   * Split en 2 requêtes parallèles pour réduire le produit cartésien SQL
   */
  async findWithFullDetails(oeuvreId) {
    /*
     * Une liste par requête, toutes en parallèle (analyse V12, P2) : jointes ensemble, médias ×
     * mots-clés × contributeurs × catégories × éditeurs donnaient jusqu'à des milliers de lignes
     * pour une seule fiche (10 × 8 × 5 × 3 × 2 = 2 400), dédoublonnées ensuite en mémoire.
     * Médias (hasMany) : `separate` ; listes par table de liaison : une petite requête chacune.
     */
    const defauts = this.getDefaultIncludes().map((inc) => (inc.model === this.models.Media ? { ...inc, separate: true } : inc));
    const listes = [
      {
        model: this.models.TagMotCle,
        as: 'Tags',
        attributes: ['id_tag', 'nom'],
        through: { attributes: [] }
      },
      {
        model: this.models.User,
        as: 'Users',
        attributes: ['id_user', 'nom', 'prenom', 'photo_url'],
        through: { attributes: ['id_type_user', 'role_principal', 'personnage', 'description_role', 'ordre_apparition'] }
      }
    ];

    if (this.models.Categorie) {
      listes.push({
        model: this.models.Categorie,
        attributes: ['id_categorie', 'nom', 'description'],
        through: { attributes: [] }
      });
    }

    if (this.models.Editeur) {
      listes.push({
        model: this.models.Editeur,
        attributes: ['id_editeur', 'nom', 'description', 'id_organisation'],
        through: { attributes: ['role_editeur', 'date_edition'] },
        // Page publique de la maison d'édition (lien « Publié par »), si elle est vérifiée
        include: this.models.Organisation
          ? [{ model: this.models.Organisation, attributes: ['id_organisation', 'statut'], required: false }]
          : [],
        required: false
      });
    }

    // Groupe 2 : intervenants + sous-type (requêtes séparées, en parallèle)
    const secondaryPromises = [];

    if (this.models.OeuvreIntervenant) {
      secondaryPromises.push(
        this.models.OeuvreIntervenant.findAll({
          where: { id_oeuvre: oeuvreId },
          attributes: [
            'id', 'id_oeuvre', 'id_intervenant', 'id_type_user',
            'personnage', 'ordre_apparition', 'role_principal', 'description_role'
          ],
          include: [
            {
              model: this.models.Intervenant,
              as: 'Intervenant',
              attributes: ['id_intervenant', 'nom', 'prenom', 'specialites', 'photo_url', 'biographie'],
              required: false
            },
            { model: this.models.TypeUser, as: 'TypeUser', attributes: ['id_type_user', 'nom_type'], required: false }
          ],
          order: [['ordre_apparition', 'ASC'], ['id', 'ASC']]
        }).catch(() => [])
      );
    } else {
      secondaryPromises.push(Promise.resolve([]));
    }

    // Fiche + chaque liste + intervenants, en parallèle
    const lireListe = (include) => this.model.findByPk(oeuvreId, { attributes: ['id_oeuvre'], include: [include] });
    const [oeuvre, intervenants, ...parListe] = await Promise.all([
      this.findById(oeuvreId, { include: defauts }),
      ...secondaryPromises,
      ...listes.map(lireListe)
    ]);

    if (!oeuvre) return null;

    const result = oeuvre.get ? oeuvre.get({ plain: true }) : { ...oeuvre };
    // Chaque liste reprend sa place dans la fiche (Tags, Users, Categories, Editeurs…)
    for (const ligne of parListe) {
      const plain = ligne?.get ? ligne.get({ plain: true }) : ligne;
      if (!plain) continue;
      for (const [cle, valeur] of Object.entries(plain)) {
        if (cle !== 'id_oeuvre') result[cle] = valeur;
      }
    }

    // TypeUser sur la liaison oeuvre_user (le front lit OeuvreUser.TypeUser)
    if (Array.isArray(result.Users) && result.Users.length && this.models.TypeUser) {
      const typeIds = [
        ...new Set(
          result.Users.map((u) => u.OeuvreUser && u.OeuvreUser.id_type_user).filter(Boolean)
        )
      ];
      if (typeIds.length) {
        const typeRows = await this.models.TypeUser.findAll({
          where: { id_type_user: { [Op.in]: typeIds } },
          attributes: ['id_type_user', 'nom_type']
        });
        const typeMap = new Map(typeRows.map((t) => [t.id_type_user, t.get({ plain: true })]));
        for (const u of result.Users) {
          if (u.OeuvreUser && u.OeuvreUser.id_type_user) {
            u.OeuvreUser.TypeUser = typeMap.get(u.OeuvreUser.id_type_user) || null;
          }
        }
      }
    }

    // Attacher les intervenants (convertir en plain objects pour éviter les refs circulaires)
    result.OeuvreIntervenants = Array.isArray(intervenants)
      ? intervenants.map(i => i.get ? i.get({ plain: true }) : i)
      : [];

    // Sous-type spécifique + clés attendues par le front (Livre, Film, …)
    const subtype = await this._findSubtype(oeuvreId, result.id_type_oeuvre);
    if (subtype) {
      const plainSubtype = subtype.get ? subtype.get({ plain: true }) : subtype;
      result.subtype = plainSubtype;
      const key = this._subtypeAssociationKey(result.id_type_oeuvre);
      if (key) {
        result[key] = plainSubtype;
      }
      await this._attachGenreForSubtype(result, plainSubtype);
    }

    return result;
  }

  /**
   * Nom d'association Sequelize (hasOne) pour le sous-type
   * Utilise le registre centralisé (source de vérité unique)
   */
  _subtypeAssociationKey(typeId) {
    return subtypeRegistry.getAssociationKey(typeId);
  }

  /**
   * Remplit result.Genres (tableau) si id_genre présent sur le sous-type
   */
  async _attachGenreForSubtype(result, plainSubtype) {
    if (!plainSubtype || !plainSubtype.id_genre || !this.models.Genre) return;
    try {
      const genre = await this.models.Genre.findByPk(plainSubtype.id_genre, {
        attributes: ['id_genre', 'nom', 'description']
      });
      if (genre) {
        const g = genre.get ? genre.get({ plain: true }) : genre;
        result.Genres = [g];
        result.Genre = g;
      }
    } catch (_) {
      /* ignore */
    }
  }

  /**
   * Charge le sous-type spécifique d'une œuvre (Livre, Film, etc.)
   * Utilise le registre centralisé (source de vérité unique)
   * @private
   */
  async _findSubtype(oeuvreId, typeId) {
    const modelName = subtypeRegistry.getModelName(typeId);
    if (!modelName || !this.models[modelName]) return null;
    try {
      return await this.models[modelName].findOne({ where: { id_oeuvre: oeuvreId } });
    } catch (_) {
      return null;
    }
  }

  /**
   * Incrémente le compteur de vues (bufferisé via Redis, flush toutes les 30s)
   */
  async incrementViews(oeuvreId) {
    const viewCounter = require('../utils/viewCounter');
    return viewCounter.increment('oeuvre', oeuvreId);
  }

  /**
   * Obtient les œuvres populaires
   */
  async findPopular(limit = 10) {
    return this.model.findAll({
      where: { statut: 'publie' },
      include: this.getDefaultIncludes(),
      order: [['nb_vues', 'DESC'], ['date_creation', 'DESC']],
      limit
    });
  }

  /**
   * Obtient les œuvres récentes
   */
  async findRecent(limit = 10) {
    return this.model.findAll({
      where: { statut: 'publie' },
      include: this.getDefaultIncludes(),
      order: [['date_creation', 'DESC']],
      limit
    });
  }

  /**
   * Œuvres similaires
   */
  async findSimilar(oeuvreId, limit = 5) {
    const oeuvre = await this.findById(oeuvreId);
    if (!oeuvre) return [];

    const candidates = await this.model.findAll({
      where: {
        id_oeuvre: { [Op.ne]: oeuvreId },
        statut: 'publie',
        id_type_oeuvre: oeuvre.id_type_oeuvre
      },
      include: this.getDefaultIncludes(),
      order: [['nb_vues', 'DESC']],
      limit
    });

    return candidates;
  }

  /**
   * Valide une œuvre
   */
  async validate(oeuvreId, validatorId, options = {}) {
    return this.update(oeuvreId, {
      statut: 'publie',
      date_validation: new Date(),
      validateur_id: validatorId,
      // Motif d'un refus précédent : plus d'actualité une fois l'œuvre publiée
      raison_rejet: null
    }, options);
  }

  /**
   * Refuse une œuvre
   */
  async reject(oeuvreId, validatorId, motif, options = {}) {
    return this.update(oeuvreId, {
      statut: 'rejete',
      date_validation: new Date(),
      validateur_id: validatorId,
      raison_rejet: motif
    }, options);
  }

  /**
   * Statistiques œuvres
   */
  /**
   * @param {{ publiques?: boolean }} [options] publiques : œuvres publiées seulement (route publique
   *   /statistics : ni brouillons, ni en attente, ni refusées) ; sinon tous les statuts (administration)
   */
  async getStats({ publiques = false } = {}) {
    // Un seul passage sur la table au lieu de 4 COUNT lancés en parallèle (4 connexions du pool), puis
    // la répartition par type : une connexion à la fois (audit V11 BDD-18)
    const ligne = await this.model.findOne({
      attributes: [
        [fn('COUNT', col('id_oeuvre')), 'total'],
        [literal('SUM(`statut` = \'publie\')'), 'published'],
        [literal('SUM(`statut` = \'en_attente\')'), 'pending'],
        [literal('SUM(`statut` = \'rejete\')'), 'rejected']
      ],
      where: publiques ? { statut: 'publie' } : {},
      raw: true
    });
    const nombre = (v) => Number(v) || 0;

    const byType = await this.model.findAll({
      attributes: [
        'id_type_oeuvre',
        [fn('COUNT', col('id_oeuvre')), 'count']
      ],
      where: { statut: 'publie' },
      group: ['id_type_oeuvre'],
      raw: true,
      limit: 50
    });

    const total = nombre(ligne?.total);
    const published = nombre(ligne?.published);
    // Public : ce que le site montre ; les œuvres en attente ou refusées ne sont pas exposées
    if (publiques) return { total, published, byType };
    return { total, published, pending: nombre(ligne?.pending), rejected: nombre(ligne?.rejected), byType };
  }
}

module.exports = OeuvreRepository;
