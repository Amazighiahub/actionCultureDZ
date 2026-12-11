/**
 * AuthController - Authentification et cycle de vie du token
 *
 * Scope :
 *   register, login, logout, refreshToken,
 *   getTypes.
 *
 * Les cookies d'auth sont geres exclusivement via AuthCookieService.
 * La logique metier est deleguee a userService (DI container).
 * Le logout gere le blacklist cote Redis (fail-open) via jwtHelper.
 */

const BaseController = require('./baseController');
const { estClientNatif } = require('../utils/clientNatif');
const container = require('../services/serviceContainer');
const authCookies = require('../services/auth/authCookieService');
const { accountRateLimiter } = require('../middlewares/rateLimitMiddleware');
const logger = require('../utils/logger');

// Table des types utilisateur (expose pour l'UI register).
// Garde ici pour ne pas dependre de l'ordre d'init du container.
const TYPE_USER_IDS = {
  VISITEUR: 1, ECRIVAIN: 2, JOURNALISTE: 3, SCIENTIFIQUE: 4,
  ACTEUR: 5, ARTISTE: 6, ARTISAN: 7, REALISATEUR: 8,
  MUSICIEN: 9, PHOTOGRAPHE: 10, DANSEUR: 11, SCULPTEUR: 12, AUTRE: 13
};

class AuthController extends BaseController {
  get userService() {
    return container.userService;
  }

  /**
   * Clés de connexion : en cookies HttpOnly pour le site ; dans la réponse pour l'application mobile
   * (utils/clientNatif), qui les garde dans le coffre du téléphone. Jamais dans la réponse pour un
   * navigateur (un script injecté pourrait les lire).
   */
  _remettreCles(req, res, { token, refreshToken }) {
    if (estClientNatif(req)) return { accessToken: token, refreshToken };
    authCookies.setAuthCookies(res, { token, refreshToken });
    return {};
  }

  _translateUser(userDTO, lang = 'fr') {
    if (!userDTO) return null;
    return userDTO.toJSON(lang);
  }

  // ============================================================================
  // INSCRIPTION
  // ============================================================================

  async register(req, res) {
    try {
      const result = await this.userService.register(req.body, req.ip);

      res.status(201).json({
        success: true,
        message: req.t('auth.registerSuccess'),
        data: {
          user: this._translateUser(result.user, req.lang),
          expiresIn: authCookies.getTokenExpirySeconds(),
          ...this._remettreCles(req, res, result)
        }
      });
    } catch (error) {
      this._handleError(res, error);
    }
  }

  // ============================================================================
  // LOGIN
  // ============================================================================

  async login(req, res) {
    try {
      const { email, password } = req.body;

      if (!email || !password) {
        return res.status(400).json({
          success: false,
          error: req.t('auth.emailPasswordRequired')
        });
      }

      const result = await this.userService.login(email, password);

      await accountRateLimiter.resetAttempts(email, req.ip);
      // Cet appareil est désormais connu : un verrou dû à une attaque répartie ne l'empêchera plus de se connecter
      try { require('../middlewares/rateLimitMiddleware').marquerAppareilConnu?.(res, email); } catch { /* jamais bloquant */ }

      res.json({
        success: true,
        message: req.t('auth.loginSuccess'),
        data: {
          user: this._translateUser(result.user, req.lang),
          expiresIn: authCookies.getTokenExpirySeconds(),
          ...this._remettreCles(req, res, result)
        }
      });
    } catch (error) {
      // Seul un mauvais mot de passe (401) compte : un compte suspendu, en attente ou à
      // l'e-mail non vérifié ne doit pas se verrouiller (ni servir à verrouiller)
      if (req.body?.email && error?.statusCode === 401) {
        try {
          await accountRateLimiter.recordFailedAttempt(req.body.email, req.ip);
        } catch (limiterError) {
          // Ne masque jamais l'erreur d'origine si le limiter echoue.
          logger.warn('accountRateLimiter.recordFailedAttempt failed', {
            error: limiterError.message
          });
        }
      }
      this._handleError(res, error);
    }
  }

  // ============================================================================
  // CONNEXION AVEC GOOGLE / FACEBOOK (2026-12-05)
  // ============================================================================

  /** Identifiants publics des boutons (absents = bouton caché) */
  configSociale(req, res) {
    res.set('Cache-Control', 'public, max-age=300');
    res.json({ success: true, data: require('../services/auth/connexionSociale').configPublique() });
  }

  async connexionSociale(req, res) {
    try {
      const { verifierJeton } = require('../services/auth/connexionSociale');
      const profil = await verifierJeton(req.body.fournisseur, req.body.jeton);
      const result = await this.userService.connexionSociale(profil, {
        accepteConditions: req.body.accepte_conditions === true || req.body.accepte_conditions === 'true',
        attesteAgeMinimum: req.body.atteste_age_minimum === true || req.body.atteste_age_minimum === 'true',
        ip: req.ip,
      });

      // Nouveau compte dont l'adresse n'est pas certifiée (Facebook) : vérification par e-mail d'abord
      if (result.verificationEnvoyee) {
        return res.status(201).json({ success: true, data: { verificationEnvoyee: true, email: result.email } });
      }
      res.status(result.nouveau ? 201 : 200).json({
        success: true,
        message: req.t(result.nouveau ? 'auth.registerSuccess' : 'auth.loginSuccess'),
        data: {
          user: this._translateUser(result.user, req.lang),
          nouveau: result.nouveau,
          expiresIn: authCookies.getTokenExpirySeconds(),
          ...this._remettreCles(req, res, result)
        }
      });
    } catch (error) {
      // Demande d'accord (nouveau compte) : étape normale, pas un échec pour la limite de connexion
      if (error?.code === 'CONDITIONS_REQUISES' || error?.code === 'CONDITIONS_A_ACCEPTER') res.locals.accordDemande = true;
      this._handleError(res, error);
    }
  }

  // ============================================================================
  // LOGOUT
  // ============================================================================

  async logout(req, res) {
    // 1) Revocation refresh token + invalidation cache session (best-effort).
    try {
      const jetonRenouvellement = req.cookies?.refresh_token
        || (estClientNatif(req) && typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : null);
      if (jetonRenouvellement) {
        await this.userService.revokeParJeton(jetonRenouvellement);
      }
      if (req.user?.id_user) {
        // Seulement cet appareil : le téléphone reste connecté quand on se déconnecte de l'ordinateur
        // (clé de l'application : en-tête Authorization)
        const acces = req.cookies?.access_token
          || (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.substring(7) : null);
        const idSession = acces ? require('jsonwebtoken').decode(acces)?.sid : undefined;
        await this.userService.revokeRefreshToken(req.user.id_user, idSession);
        const authMw = require('../middlewares/authMiddleware')(require('../models'));
        await authMw.invalidateUserCache(req.user.id_user).catch(() => {});
      }
    } catch (_) {
      // Best-effort : on continue meme si revoke/invalidate echoue.
    }

    // 2) Blacklist access token (clef = jti si present, sinon token entier
    // pour retro-compat avec les anciennes sessions en vol).
    try {
      const { getClient } = require('../utils/redisClient');
      const { buildBlacklistKey, verifyAccessToken } = require('../utils/jwtHelper');

      const token = req.cookies?.access_token
        || (req.headers.authorization?.startsWith('Bearer ')
          ? req.headers.authorization.substring(7)
          : null);

      if (token) {
        // Signature vérifiée d'abord : un faux jeton (durée infinie, identifiant énorme) ne peut plus
        // remplir la mémoire Redis. Un jeton expiré ou faux est déjà refusé partout : rien à noter.
        const decoded = verifyAccessToken(token);
        if (decoded?.exp && (!decoded.jti || /^[\w-]{8,64}$/.test(String(decoded.jti)))) {
          const ttl = Math.min(decoded.exp - Math.floor(Date.now() / 1000), 7 * 24 * 3600);
          if (ttl > 0) {
            const redis = getClient();
            if (!redis) {
              logger.warn('logout: Redis unavailable, token not blacklisted');
            } else {
              const key = buildBlacklistKey({ jti: decoded.jti, token });
              if (key) await redis.setEx(key, ttl, '1');
            }
          }
        }
      }
    } catch (blacklistErr) {
      logger.warn('logout: best-effort blacklist failed:', blacklistErr.message);
    }

    authCookies.clearAuthCookies(res);

    res.json({
      success: true,
      message: req.t('auth.logoutSuccess')
    });
  }

  // ============================================================================
  // REFRESH TOKEN
  // ============================================================================

  async refreshToken(req, res) {
    try {
      // Application mobile : la clé de renouvellement arrive dans le corps (pas de cookie)
      const incomingRefreshToken = req.cookies?.refresh_token
        || (estClientNatif(req) && typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : null);
      if (!incomingRefreshToken) {
        return res.status(401).json({ success: false, error: 'Refresh token manquant' });
      }

      const result = await this.userService.refreshToken(incomingRefreshToken);

      res.json({
        success: true,
        data: {
          user: this._translateUser(result.user, req.lang),
          expiresIn: authCookies.getTokenExpirySeconds(),
          ...this._remettreCles(req, res, result)
        }
      });
    } catch (error) {
      authCookies.clearAuthCookies(res);
      this._handleError(res, error);
    }
  }

  // ============================================================================
  // VERIFS EMAIL / METADATA INSCRIPTION
  // ============================================================================

  async getTypes(req, res) {
    const types = Object.entries(TYPE_USER_IDS).map(([key, value]) => ({
      id: value,
      key: key.toLowerCase(),
      label: key.charAt(0) + key.slice(1).toLowerCase().replace('_', ' ')
    }));
    res.json({ success: true, data: types });
  }
}

module.exports = new AuthController();
