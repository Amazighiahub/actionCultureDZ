// controllers/dashboard/moderationMethods.js
// Moderation and admin action methods for DashboardController

const container = require('../../services/serviceContainer');
const { erreurHttp } = require('../../utils/erreurHttp');

const moderationMethods = {

  async getPendingOeuvres(req, res) {
    try {
      const { page = 1, limit = 10 } = req.query;
      const data = await container.moderationService.getPendingOeuvres({ page, limit });
      res.json({ success: true, data });
    } catch (error) {
      this._handleError(res, error);
    }
  },

  async getModerationQueue(req, res) {
    try {
      const { page = 1, limit = 10, type } = req.query;
      const data = await container.moderationService.getSignalementsModerationQueue({ page, limit, type });
      res.json({ success: true, data });
    } catch (error) {
      this._handleError(res, error);
    }
  },

  async getReportedContent(req, res) {
    try {
      const signalements = await container.moderationService.getReportedContent();
      res.json({ success: true, data: signalements });
    } catch (error) {
      this._handleError(res, error);
    }
  },

  async performAdminAction(req, res) {
    try {
      const { action, entityType, entityId, data = {} } = req.body;
      let result;

      switch (action) {
        case 'validate_user':
          result = await this.validateUserAction(entityId, {
            valide: data.validated !== undefined ? data.validated : data.valide,
            validateur_id: req.user.id_user,
            raison: data.reason || data.raison
          }, req);
          break;
        case 'validate_oeuvre':
          // Le validateur est toujours le compte connecté (jamais une valeur envoyée par le navigateur)
          result = await this.validateOeuvreAction(entityId, { ...data, validateur_id: req.user.id_user });
          // Invalider le cache du service oeuvre pour que le listing public se rafraîchisse
          try { container.oeuvreService.cache.invalidate(); } catch (_) { /* cache optionnel */ }
          break;
        case 'moderate_signalement':
          result = await this.moderateSignalementAction(entityId, data, req.user.id_user, req);
          break;
        case 'suspend_user':
          result = await this.suspendUserAction(entityId, data, req);
          break;
        case 'bulk_moderate':
          result = await this.bulkModerateAction(data, req.user.id_user);
          break;
        default:
          return res.status(400).json({ success: false, error: req.t ? req.t('validation.invalidAction') : 'Action invalide' });
      }

      await this.clearCache(entityType);
      res.json({ success: true, message: result.message || req.t('admin.actionSuccess', { action }), data: result.data || result });
    } catch (error) {
      // Erreurs attendues (refus sans motif, œuvre déjà traitée…) : leur code et leur message ;
      // les autres : erreur 500 journalisée, sans détail technique
      this._handleError(res, error);
    }
  },

  async validateUserAction(userId, data, req) {
    const result = await container.userManagementService.validateUserAction(userId, data);
    await this.clearCache('user');
    await this.clearCache('overview');
    if (req) {
      const valide = data.valide !== undefined ? data.valide : data.validated;
      result.message = valide ? req.t('admin.userValidated') : req.t('admin.userRejected');
    }
    return result;
  },

  async validateUser(req, res) {
    try {
      const { userId, id } = req.params;
      const targetUserId = userId || id;
      const { validated, valide, reason, raison } = req.body;
      const result = await this.validateUserAction(targetUserId, {
        valide: validated !== undefined ? validated : valide,
        validateur_id: req.user.id_user,
        raison: reason || raison
      }, req);
      res.json({ success: true, message: result.message, data: result.data });
    } catch (error) {
      // Refus prévu (4xx) : son message ; erreur imprévue : 500 masquée en production, journalisée
      this._handleError(res, error);
    }
  },

  async validateOeuvreAction(oeuvreId, data) {
    return container.moderationService.validateOeuvreAction(oeuvreId, data);
  },

  async moderateSignalementAction(signalementId, data, moderatorId, req) {
    const signalement = await container.signalementService.traiterSignalement(
      signalementId,
      { action_prise: data.action, notes_moderation: data.notes },
      moderatorId
    );
    // Contenu retiré : il ne doit plus rester dans les listes publiques en cache
    if (data.action === 'suppression_contenu') {
      try { container.oeuvreService.cache.invalidate(); } catch (_) { /* cache optionnel */ }
      try { container.evenementService.cache.invalidate(); } catch (_) { /* cache optionnel */ }
    }
    // Compte suspendu ou banni : ses événements à venir et leurs inscrits, pour décider d'annuler ou non
    const evenementsAVenir = await container.signalementService.evenementsDeLaSanction(signalement, data.action);
    const brut = typeof signalement?.toJSON === 'function' ? signalement.toJSON() : signalement;
    return { message: req ? req.t('admin.reportProcessed') : 'Signalement traité', data: { ...brut, evenements_a_venir: evenementsAVenir } };
  },

  async suspendUserAction(userId, data, req) {
    const result = await container.userManagementService.suspendUserAction(userId, data);
    if (req) result.message = req.t('admin.userSuspended');
    return result;
  },

  async bulkModerateAction(data, moderatorId) {
    const { signalements = [], action, notes } = data;
    if (!Array.isArray(signalements) || signalements.length > 100) {
      throw erreurHttp('100 signalements au plus par envoi', 400);
    }
    const results = [];
    for (const signalementId of signalements) {
      try {
        const result = await container.signalementService.traiterSignalement(
          signalementId,
          { action_prise: action, notes_moderation: notes },
          moderatorId
        );
        results.push({ id: signalementId, success: true, result });
      } catch (error) {
        // Message d'un refus prévu seulement, pas un texte technique
        results.push({ id: signalementId, success: false, error: error.statusCode && error.statusCode < 500 ? error.message : 'Erreur serveur' });
      }
    }
    return { message: `${results.filter(r => r.success).length} signalements traités`, data: results };
  }
};

module.exports = moderationMethods;
