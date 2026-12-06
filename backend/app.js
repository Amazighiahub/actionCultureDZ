require('dotenv').config();

// Adapter les variables d'environnement
const EnvAdapter = require('./config/envAdapter');
const config = EnvAdapter.getConfig();

// Initialisation Sentry : on laisse le logger faire les warnings
// manquants / absents (via EnvironmentValidator au boot). Ici on se contente
// d'initialiser si le DSN est present et le paquet installe ; sinon Sentry
// reste null et les handlers plus bas le skipperont.
let Sentry = null;
try {
  Sentry = require('@sentry/node');
  if (process.env.SENTRY_DSN) {
    Sentry.init({
      dsn: process.env.SENTRY_DSN,
      environment: process.env.NODE_ENV || 'development',
      tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1.0,
      integrations: [
        Sentry.httpIntegration(),
        Sentry.expressIntegration()
      ]
    });
  } else {
    Sentry = null;
  }
} catch (_e) {
  Sentry = null;
}

const express = require('express');
const { resolveTrustProxy } = require('./utils/trustProxy');
const helmet = require('helmet');
const morgan = require('morgan');
const { redactUrl } = require('./utils/maskPII');
const { retirerLienEnLigne } = require('./utils/lienEnLigne');
const compression = require('compression');
const path = require('path');
const { csrfTokenProvider, csrfVerifier } = require('./middlewares/csrfMiddleware');
const cookieParser = require('cookie-parser');

// Importation des middlewares
const corsMiddleware = require('./middlewares/corsMiddleware');
const rateLimitMiddleware = require('./middlewares/rateLimitMiddleware');
const errorMiddleware = require('./middlewares/errorMiddleware');
const createAuthMiddleware = require('./middlewares/authMiddleware');
const securityMiddleware = require('./middlewares/securityMiddleware');
const auditMiddleware = require('./middlewares/auditMiddleware');
const { httpsRedirect, hstsMiddleware } = require('./middlewares/httpsRedirect');

// ⚡ Middleware de langue (i18n)
const { languageMiddleware, setLanguageCookie } = require('./middlewares/language');
const { SUPPORTED_LANGUAGES } = require('./helpers/i18n');
const { i18nMiddleware } = require('./helpers/messages');
const { traduireReponses } = require('./utils/traductionServeur');

// Importation des routes
const initRoutes = require('./routes');

// Importation des services
const { initializeDatabase } = require('./models');
const { createDatabase } = require('./config/database');

// ✅ Service Container pour l'architecture Service/Repository
const serviceContainer = require('./services/serviceContainer');

class App {
  constructor() {
    this.app = express();
    this.models = null;
    this.authMiddleware = null;
    this.sequelize = null;
    this.config = config;
    // Infos sur les uploads — single source of truth via env
    this.uploadInfo = {
      maxFileSize: {
        image: parseInt(process.env.UPLOAD_IMAGE_MAX_SIZE) || 10 * 1024 * 1024,       // default 10MB
        video: parseInt(process.env.UPLOAD_VIDEO_MAX_SIZE) || 100 * 1024 * 1024,      // default 100MB
        audio: parseInt(process.env.UPLOAD_AUDIO_MAX_SIZE) || 50 * 1024 * 1024,       // default 50MB
        document: parseInt(process.env.UPLOAD_DOCUMENT_MAX_SIZE) || 20 * 1024 * 1024  // default 20MB
      },
      allowedTypes: {
        image: ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'],
        video: ['video/mp4', 'video/mpeg', 'video/quicktime', 'video/x-msvideo', 'video/webm'],
        audio: ['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/ogg', 'audio/aac'],
        document: ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
      }
    };
  }

  // Vérifier les variables requises
  checkRequiredEnvVars() {
    if (!this.config.database.name || !this.config.database.username) {
      throw new Error('Configuration de base de données manquante');
    }
    
    if (!this.config.jwt.secret || this.config.jwt.secret === 'your-secret-key-change-in-production') {
      if (this.config.server.environment === 'production') {
        throw new Error('JWT_SECRET doit être configuré en production');
      } else {
        console.warn('⚠️ JWT_SECRET utilise la valeur par défaut (non sécurisé)');
      }
    }
  }

  // Initialisation des middlewares de base
  initializeMiddlewares() {
    // IP réelle des clients derrière nginx (voir utils/trustProxy.js)
    this.app.set('trust proxy', resolveTrustProxy(process.env.TRUSTED_PROXY_IP));
    // Lien d'un événement en ligne : retiré de toutes les réponses JSON (voir utils/lienEnLigne.js)
    this.app.set('json replacer', retirerLienEnLigne);

    // Redirection HTTPS et HSTS en production
    // Adresse stable de l'application mobile : /api/v1/… = /api/… (avant tout le reste : limites, CORS,
    // routes voient le même chemin). En production, nginx la convertit déjà (avant ses propres limites) ;
    // ceci sert sans nginx (local, tests). Si le site change un jour une réponse, /api/v1 pourra garder l'ancienne.
    this.app.use((req, res, next) => {
      if (req.url === '/api/v1' || req.url.startsWith('/api/v1/') || req.url.startsWith('/api/v1?')) {
        req.url = '/api' + req.url.slice('/api/v1'.length);
        // Aussi l'adresse d'origine : plusieurs règles la lisent (e-mail non vérifié, désabonnement, cache)
        req.originalUrl = req.url;
      }
      next();
    });
    this.app.use(httpsRedirect);
    this.app.use(hstsMiddleware);

    // Correlation ID + request timing (must be early in the chain)
    const requestContext = require('./middlewares/requestContext');
    this.app.use(requestContext);

    // Sécurité avec Helmet — CSP statique pour API JSON (pas de nonce par requête)
    this.app.use(helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          imgSrc: ["'self'", "data:", "https:"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          fontSrc: ["'self'", "https:", "data:"],
          connectSrc: ["'self'", process.env.FRONTEND_URL || "http://localhost:3000", process.env.FRONTEND_URL ? `wss://${new URL(process.env.FRONTEND_URL).host}` : "ws://localhost:3001"],
          frameAncestors: ["'none'"],
        },
      },
      hsts: {
        maxAge: 31536000,
        includeSubDomains: true,
        preload: true
      }
    }));

    // CORS
    this.app.use(corsMiddleware);
    
    this.app.use((req, res, next) => {
      if (req.path === '/.well-known/appspecific/com.chrome.devtools.json' ||
          req.path === '/favicon.ico') {
        return res.status(404).end();
      }
      next();
    });

    // Compression gzip — skip small responses (< 1KB), optimize for JSON API
    this.app.use(compression({
      filter: (req, res) => {
        if (req.headers['x-no-compression']) {
          return false;
        }
        return compression.filter(req, res);
      },
      level: 6,
      threshold: 1024 // Skip responses < 1KB (gzip overhead > gain)
    }));

    // Logging
    if (this.config.server.environment === 'development') {
      this.app.use(morgan('dev'));
    } else {
      // :safe-url : URL sans les jetons (vérification email, désinscription...) pour ne pas les conserver dans les logs
      morgan.token('safe-url', (req) => redactUrl(req.originalUrl || req.url));
      morgan.token('safe-referrer', (req) => redactUrl(req.headers.referer || req.headers.referrer) || '-');
      this.app.use(morgan(':remote-addr - :remote-user [:date[clf]] ":method :safe-url HTTP/:http-version" :status :res[content-length] ":safe-referrer" ":user-agent" - :response-time ms'));
    }

    // Cookie Parser (nécessaire pour langue)
    this.app.use(cookieParser());

    // ⚡ Middleware de détection de langue (i18n)
    // Détecte automatiquement via: ?lang=ar, cookie, header X-Language, Accept-Language
    this.app.use(languageMiddleware);
    this.app.use(i18nMiddleware);
    // Messages français des services, DTO et contrôleurs traduits à l'envoi (audit V11 FRM-5)
    this.app.use(traduireReponses);

    // CSRF — Double Submit Cookie (set token on every response)
    this.app.use(csrfTokenProvider);

    // Headers de performance pour les réponses API
    // NOTE: ne PAS forcer Content-Type ici — res.json() le définit automatiquement
    // Forcer application/json clobberait les res.sendFile/res.download/exports binaires
    this.app.use('/api', (req, res, next) => {
      // Vary pour CDN/proxies (langue + encoding)
      res.set('Vary', 'Accept-Encoding, Accept-Language, X-Language');
      // Empêcher le cache sur les mutations, et sur les réponses d'un compte connecté (profil,
      // notifications, export…) : sur un ordinateur partagé, le navigateur ne les garde plus
      if (req.method !== 'GET') {
        res.set('Cache-Control', 'no-store');
      } else if (req.cookies?.access_token) {
        res.set('Cache-Control', 'private, no-store');
      }
      next();
    });

    // Taille des requêtes selon l'usage : 5 Mo pour les contenus riches (articles en blocs, fiches,
    // programmes), 1 Mo ailleurs (connexion, inscription, newsletter, commentaires…). Avant : 5 Mo partout,
    // lus et nettoyés avant toute limite de fréquence, de quoi occuper le serveur avec de faux envois.
    const CONTENUS_RICHES = /^\/api\/(oeuvres|article-blocks|patrimoine|evenements|programmes|parcours|organisations|dashboard)(\/|$)/;
    const jsonRiche = express.json({ limit: '5mb' });
    const jsonCourant = express.json({ limit: '1mb' });
    const formRiche = express.urlencoded({ extended: true, limit: '5mb' });
    const formCourant = express.urlencoded({ extended: true, limit: '1mb' });
    this.app.use((req, res, next) => (CONTENUS_RICHES.test(req.path) ? jsonRiche : jsonCourant)(req, res, next));
    this.app.use((err, req, res, next) => {
      if (err.type === 'entity.parse.failed') {
        return res.status(400).json({
          success: false,
          error: 'Invalid JSON in request body'
        });
      }
      next(err);
    });
    this.app.use((req, res, next) => (CONTENUS_RICHES.test(req.path) ? formRiche : formCourant)(req, res, next));

    // Sanitization des entrées
    this.app.use(securityMiddleware.sanitizeInput);

    // Configuration améliorée pour servir les fichiers statiques
    const staticOptions = {
      maxAge: this.config.server.environment === 'production' ? '7d' : 0,
      etag: true,
      lastModified: true,
      index: false,
      dotfiles: 'ignore',
      setHeaders: (res, path, stat) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        // CORS est géré par le corsMiddleware global — ne pas écraser avec '*'
        
        if (path.match(/\.(jpg|jpeg|png|gif|webp)$/i)) {
          res.setHeader('Cache-Control', 'public, max-age=604800');
        } else if (path.match(/\.(mp4|webm|ogg)$/i)) {
          res.setHeader('Cache-Control', 'public, max-age=604800');
        } else if (path.match(/\.(pdf|doc|docx)$/i)) {
          res.setHeader('Cache-Control', 'public, max-age=86400');
        } else if (path.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      }
    };

    this.app.use('/uploads/private', (req, res) => {
      return res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Accès refusé' }
      });
    });

    // Logger les accès aux fichiers en développement (AVANT static, sinon static répond direct)
    if (this.config.server.environment === 'development') {
      this.app.use('/uploads', (req, res, next) => {
        console.log(`📁 Accès fichier: ${req.path}`);
        next();
      });
    }

    // Servir le dossier uploads
    this.app.use('/uploads', express.static(path.join(__dirname, this.config.upload.baseDir || 'uploads'), staticOptions));

    this.app.use('/public', express.static(path.join(__dirname, 'public'), staticOptions));

    // NOTE: auditMiddleware.logUnauthorizedAccess is registered in initialize()
    // after the database is ready, so AuditLog is available when it runs.
    
    if (this.config.server.environment === 'development') {
      this.app.use((req, res, next) => {
        console.log(`${req.method} ${req.path} - ${req.ip}`);
        next();
      });
    }

    // Headers de sécurité supplémentaires
    // Security headers sont gérés par Helmet (lignes 94-111)
  }

  // Initialiser la structure des dossiers uploads
  async initializeUploadStructure() {
    const fs = require('fs').promises;
    const uploadBase = path.join(__dirname, this.config.upload.baseDir || 'uploads');
    
    const structure = [
      'images',
      'videos', 
      'audios',
      'documents',
      'private/images',
      'private/videos',
      'private/audios',
      'private/documents',
      'oeuvres/images',
      'oeuvres/videos',
      'oeuvres/audios',
      'oeuvres/documents',
      'profiles',
      'temp'
    ];
    
    try {
      for (const dir of structure) {
        const dirPath = path.join(uploadBase, dir);
        await fs.mkdir(dirPath, { recursive: true });
      }
      console.log('✅ Structure des dossiers uploads créée');
    } catch (error) {
      console.error('⚠️ Erreur création structure uploads:', error);
    }
  }

  // Initialisation de la base de données
  async initializeDatabase() {
    try {
      console.log('🔌 Connexion à la base de données...');
      
      // Étape 1 : Créer la base de données si nécessaire
      try {
        const { createDatabase } = require('./config/database');
        if (typeof createDatabase === 'function') {
          await createDatabase(process.env.NODE_ENV || 'development');
          console.log('✅ Base de données vérifiée/créée');
        }
      } catch (err) {
        console.log('ℹ️ Base de données probablement existante');
      }
      
      // Étape 2 : Charger les modèles
      const db = require('./models');
      
      if (!db || !db.sequelize) {
        throw new Error('Sequelize non chargé correctement dans models/index.js');
      }
      
      // Étape 3 : Tester la connexion
      await db.sequelize.authenticate();
      console.log('✅ Connexion à MySQL établie avec succès');
      
      // Étape 4 : Synchroniser si demandé
      if (process.env.DB_SYNC === 'true') {
        await db.sequelize.sync({ alter: false });
        console.log('✅ Modèles synchronisés');
      }
      
      // Liens e-mail écrits en clair par l'ancien code pendant la mise en ligne : convertis avant de répondre
      try {
        const n = await db.EmailVerification?.rattraperJetonsEnClair?.();
        if (n) console.log(`🔐 ${n} lien(s) e-mail converti(s) en empreinte`);
      } catch (err) {
        console.warn('⚠️ Conversion des liens e-mail en empreinte impossible :', err.message);
      }

      // Étape 5 : Insérer les données par défaut si nécessaire
      if (process.env.DB_SEED === 'true' && db.insertDefaultData) {
        console.log('🌱 Insertion des données par défaut...');
        await db.insertDefaultData(db);
        console.log('✅ Données par défaut insérées');
      }
      
      // Stocker la référence
      this.db = db;
      this.models = db; 
      this.sequelize = db.sequelize;

      // Initialiser le viewCounter avec les modèles pour le flush batch
      const viewCounter = require('./utils/viewCounter');
      viewCounter.setModels(db);
      // Colonnes calculées des comptes d'inscriptions (audit V11 BDD-6) : sans elles, ancien calcul
      require('./utils/comptesEvenement').detecterColonnePersonnes(db.EvenementUser).catch(() => {});
      
      const createAuthMiddleware = require('./middlewares/authMiddleware');
      if (createAuthMiddleware && this.models.User) {
        this.authMiddleware = createAuthMiddleware(this.models);
        console.log('✅ Middleware d\'authentification initialisé');
      } else {
        this.authMiddleware = {
          authenticate: (req, res) => {
            console.error('🚨 Middleware auth non initialisé - accès refusé');
            return res.status(503).json({
              success: false,
              error: 'Service d\'authentification temporairement indisponible',
              code: 'AUTH_SERVICE_UNAVAILABLE'
            });
          },
          optionalAuth: (req, res, next) => next(),
          isAuthenticated: (req, res) => {
            console.error('🚨 Middleware auth non initialisé - accès refusé');
            return res.status(503).json({
              success: false,
              error: 'Service d\'authentification temporairement indisponible',
              code: 'AUTH_SERVICE_UNAVAILABLE'
            });
          },
          requireValidatedProfessional: (req, res) => {
            console.error('🚨 Middleware auth non initialisé - accès refusé');
            return res.status(503).json({
              success: false,
              error: 'Service d\'authentification temporairement indisponible',
              code: 'AUTH_SERVICE_UNAVAILABLE'
            });
          },
          requireOwnership: () => (req, res) => {
            console.error('🚨 Middleware auth non initialisé - accès refusé');
            return res.status(503).json({
              success: false,
              error: 'Service d\'authentification temporairement indisponible',
              code: 'AUTH_SERVICE_UNAVAILABLE'
            });
          },
          requireRole: () => (req, res) => {
            console.error('🚨 Middleware auth non initialisé - accès refusé');
            return res.status(503).json({
              success: false,
              error: 'Service d\'authentification temporairement indisponible',
              code: 'AUTH_SERVICE_UNAVAILABLE'
            });
          },
          requireAdmin: (req, res) => {
            console.error('🚨 Middleware auth non initialisé - accès refusé');
            return res.status(503).json({
              success: false,
              error: 'Service d\'authentification temporairement indisponible',
              code: 'AUTH_SERVICE_UNAVAILABLE'
            });
          },
          isAdmin: (req, res) => {
            console.error('🚨 Middleware auth non initialisé - accès refusé');
            return res.status(503).json({
              success: false,
              error: 'Service d\'authentification temporairement indisponible',
              code: 'AUTH_SERVICE_UNAVAILABLE'
            });
          }
        };
        console.error('🚨 Middleware d\'authentification indisponible - mode fail-closed activé');
      }
      
      // Afficher les modèles chargés
      const modelNames = Object.keys(db).filter(key => 
        key !== 'sequelize' && 
        key !== 'Sequelize' && 
        typeof db[key] === 'function'
      );
      
      console.log(`📊 ${modelNames.length} modèles disponibles`);
      console.log(`📋 Modèles: ${modelNames.slice(0, 10).join(', ')}${modelNames.length > 10 ? '...' : ''}`);

      // ✅ Initialiser le ServiceContainer avec les modèles
      serviceContainer.initialize(db);
      console.log('✅ ServiceContainer initialisé');

      return true;
      
    } catch (error) {
      console.error('❌ Erreur lors de l\'initialisation de la base de données:', error.message);
      
      if (error.code === 'ECONNREFUSED') {
        console.log('\n⚠️ MySQL n\'est pas accessible. Vérifiez que MySQL est démarré.');
      } else if (error.code === 'ER_ACCESS_DENIED_ERROR') {
        console.log('\n⚠️ Accès refusé. Vérifiez vos identifiants MySQL.');
      } else if (error.code === 'ER_BAD_DB_ERROR') {
        console.log('\n⚠️ Base de données introuvable. Créez-la manuellement :');
        console.log('mysql -u root -p');
        console.log('CREATE DATABASE actionculture;');
      }
      
      throw error;
    }
  }

  // Initialisation des rate limiters
  initializeRateLimiters() {
    // Rate limiting par endpoint (un seul limiter approprié par route)
    this.app.use('/api/users/login', rateLimitMiddleware.endpointLimiters.login);
    this.app.use('/api/users/register', rateLimitMiddleware.endpointLimiters.register);
    // Connexion avec Google / Facebook : limite des échecs comme la connexion (la page de réglages est
    // exemptée) ; une création de compte (accord donné) compte aussi comme une inscription (audit V13)
    this.app.post('/api/users/connexion-sociale', rateLimitMiddleware.endpointLimiters.connexionSociale,
      (req, res, next) => (req.body?.accepte_conditions ? rateLimitMiddleware.endpointLimiters.register(req, res, next) : next()));
    this.app.use('/api/email-verification/request-password-reset', rateLimitMiddleware.endpointLimiters.forgotPassword);
    this.app.use('/api/email-verification/reset-password', rateLimitMiddleware.endpointLimiters.forgotPassword);

    // Account lockout protection (brute force par compte email)
    this.app.use('/api/users/login', rateLimitMiddleware.accountRateLimiter.checkAccountLock);

    // Créations : la limite (createContentLimiter) est posée dans chaque route, après
    // authenticate, pour compter par personne. Montée ici, avant l'identification, elle
    // comptait par IP toutes les écritures (inscriptions comprises) : 20/h pour tout un
    // Wi-Fi de salon ou un opérateur mobile.
    
    // Actions sensibles : limites posées sur chaque route (dashboardRoutes, professionnelRoutes,
    // userRoutes) ; ici, elles comptaient chaque action deux fois.

    // Rate limiting général
    this.app.use('/api/', ...rateLimitMiddleware.general);

    // Request timeout (skips uploads)
    const createTimeoutMiddleware = require('./middlewares/timeoutMiddleware');
    this.app.use('/api/dashboard/', createTimeoutMiddleware(120000)); // 2 min for admin actions
    this.app.use('/api/', createTimeoutMiddleware(30000)); // 30s for normal API

    console.log('✅ Rate limiters et timeout initialisés');
  }

  // Initialisation des routes
  initializeRoutes() {
    if (!this.models) {
      throw new Error('Les modèles doivent être initialisés avant les routes');
    }
    if (!this.authMiddleware) {
      throw new Error('Le middleware d\'authentification doit être initialisé avant les routes');
    }

    // 🗺️ Sitemap.xml dynamique (SEO)
    const initSitemapRoutes = require('./routes/sitemapRoutes');
    this.app.use('/sitemap.xml', initSitemapRoutes(this.models));

    // Aperçus des pages de détail pour les réseaux sociaux (nginx y envoie leurs robots)
    const initOgRoutes = require('./routes/ogRoutes');
    this.app.use('/api/og', initOgRoutes(this.models));
    // Fichier de vérification IndexNow : prouve à Bing que les signalements viennent bien du site
    this.app.get('/api/indexnow/:fichier', (req, res) => {
      const { CLE } = require('./services/indexNow');
      if (req.params.fichier !== `${CLE}.txt`) return res.status(404).end();
      res.type('text/plain').send(CLE);
    });

    // ⚡ Route pour obtenir les langues supportées (i18n)
    this.app.get('/api/languages', (req, res) => {
      res.json({
        success: true,
        languages: [
          { code: 'fr', label: 'Français', dir: 'ltr' },
          { code: 'ar', label: 'العربية', dir: 'rtl' },
          { code: 'en', label: 'English', dir: 'ltr' },
          { code: 'tz-ltn', label: 'Tamaziɣt', dir: 'ltr' },
          { code: 'tz-tfng', label: 'ⵜⴰⵎⴰⵣⵉⵖⵜ', dir: 'ltr' }
        ],
        current: req.lang,
        dir: req.dir,
        supported: SUPPORTED_LANGUAGES
      });
    });

    // ⚡ Route pour changer la langue (stockée en cookie)
    this.app.post('/api/set-language', setLanguageCookie, (req, res) => {
      res.json({ 
        success: true, 
        lang: req.lang,
        dir: req.dir,
        message: `Langue changée en ${req.lang}`
      });
    });

    // Route de santé — vérifie DB + Redis
    this.app.get('/health', async (req, res) => {
      const checks = { db: false, redis: false };
      const start = Date.now();

      // Check database
      try {
        if (this.sequelize) {
          await this.sequelize.authenticate();
          checks.db = true;
        }
      } catch (e) {
        checks.db = false;
      }

      // Check Redis
      try {
        const redis = this._getRedisClient();
        if (redis) {
          await redis.ping();
          checks.redis = true;
        } else {
          // Client créé mais Redis injoignable : panne signalée (avant, « non configuré » et 200)
          const { etat } = require('./utils/redisClient');
          checks.redis = etat() === 'reconnexion' ? false : 'not_configured';
        }
      } catch (e) {
        checks.redis = false;
      }

      const allHealthy = checks.db === true && checks.redis !== false;
      const isProduction = process.env.NODE_ENV === 'production';

      res.status(allHealthy ? 200 : 503).json({
        status: allHealthy ? 'healthy' : 'degraded',
        timestamp: new Date().toISOString(),
        ...(isProduction ? {} : {
          version: '1.0.0',
          responseTimeMs: Date.now() - start,
          checks,
          uptime: process.uptime(),
          memory: process.memoryUsage(),
          environment: this.config.server.environment,
          lang: req.lang,
        })
      });
    });

    // Route racine
    this.app.get('/', (req, res) => {
      const isProduction = process.env.NODE_ENV === 'production';
      res.json({
        message: 'API Action Culture',
        status: 'running',
        lang: req.lang,
        dir: req.dir,
        ...(isProduction ? {} : {
          version: '1.0.0',
          documentation: '/api',
          health: '/health',
          languages: '/api/languages',
          environment: this.config.server.environment,
          uploads: {
            public: 'POST /api/upload/image/public',
            private: 'POST /api/upload/image',
            config: {
              max_size: {
                image: `${Math.round(this.config.upload.maxSizes.image / 1048576)}MB`,
                document: `${Math.round(this.config.upload.maxSizes.document / 1048576)}MB`,
                video: `${Math.round(this.config.upload.maxSizes.video / 1048576)}MB`
              }
            }
          }
        })
      });
    });

    // CSRF — verify token on mutating API requests (POST, PUT, PATCH, DELETE)
    // Exempt tracking routes (non-destructive view counting)
    this.app.use('/api', (req, res, next) => {
      if (req.path.startsWith('/tracking/') && req.path.includes('/view')) {
        return next();
      }
      // Désinscription one-click (RFC 8058) : POST envoyé par la messagerie, sans jeton CSRF ;
      // protégé par la signature HMAC du lien.
      if (['/users/newsletter/unsubscribe', '/users/annonces/unsubscribe', '/newsletter/desabonner'].includes(req.path)) {
        return next();
      }
      return csrfVerifier(req, res, next);
    });

    // Routes API principales (utilise ServiceContainer en interne)
    this.app.use('/api', initRoutes(this.models, this.authMiddleware));

    // Route pour les métriques si activées
    if (this.config.features.metrics) {
      this.app.get('/metrics', 
        this.authMiddleware.authenticate, 
        this.authMiddleware.isAdmin, 
        (req, res) => {
          const metrics = {
            uptime: process.uptime(),
            memory: process.memoryUsage(),
            cpu: process.cpuUsage(),
            timestamp: Date.now(),
            pid: process.pid,
            nodeVersion: process.version
          };
          res.json(metrics);
        }
      );
    }

    console.log('✅ Routes initialisées');
    console.log(`  📍 Port configuré: ${this.config.server.port}`);
    console.log(`  📍 URL de base: ${this.config.server.baseUrl}`);
    console.log(`  🌍 Routes i18n: /api/languages, /api/set-language`);
  }

  // Helper pour obtenir le client Redis (singleton partagé)
  _getRedisClient() {
    const { getClient } = require('./utils/redisClient');
    return getClient();
  }

  // Initialisation de la gestion d'erreurs
  initializeErrorHandling() {
    const logger = require('./utils/logger');

    // Serialise proprement une "raison" de rejet ou une erreur.
    // - instance Error: on extrait message/stack/name/code (non-enumerables)
    // - string/number/bool: affiche tel quel
    // - objet: essaie JSON.stringify mais fallback String() si cyclique
    // - null/undefined: chaine explicite pour eviter "reason: {}"
    const serializeReason = (reason) => {
      if (reason === null || reason === undefined) {
        return { message: `<${reason === null ? 'null' : 'undefined'} reason>` };
      }
      if (reason instanceof Error) {
        return {
          message: reason.message,
          name: reason.name,
          stack: reason.stack,
          code: reason.code
        };
      }
      if (typeof reason === 'object') {
        try {
          return { message: 'Non-Error rejection', value: JSON.stringify(reason).slice(0, 500) };
        } catch (_e) {
          return { message: 'Non-Error rejection (unserializable)', value: String(reason).slice(0, 200) };
        }
      }
      return { message: String(reason) };
    };

    // Gestionnaire pour les promesses rejetées
    process.on('unhandledRejection', (reason, _promise) => {
      const meta = serializeReason(reason);
      // _promise est tjrs un objet Promise natif : on ajoute juste un marqueur
      meta.origin = 'unhandledRejection';
      logger.error(`Unhandled Rejection: ${meta.message}`, meta);
      if (Sentry) {
        try { Sentry.captureException(reason instanceof Error ? reason : new Error(meta.message), { extra: meta }); } catch (_e) {}
      }
    });

    // Gestionnaire pour les exceptions non capturees.
    // Une uncaughtException laisse l'etat du process incertain ; on logue
    // puis on coupe proprement via gracefulShutdown(1).
    process.on('uncaughtException', (error) => {
      const meta = serializeReason(error);
      meta.origin = 'uncaughtException';
      logger.error(`Uncaught Exception: ${meta.message}`, meta);
      if (Sentry) {
        try { Sentry.captureException(error, { extra: meta }); } catch (_e) {}
      }
      this.gracefulShutdown(1);
    });

    // Sentry error handler (must be before other error handlers)
    if (Sentry) this.app.use(Sentry.expressErrorHandler());

    // Middleware 404
    this.app.use(errorMiddleware.notFound);

    // Gestionnaire d'erreurs global
    this.app.use(errorMiddleware.errorHandler);

    console.log('✅ Gestion d\'erreurs initialisée');
  }

  // Fermeture gracieuse
  async gracefulShutdown(code = 0) {
    console.log('🛑 Arrêt gracieux de l\'application...');

    try {
      // Arrêter les crons + queue email AVANT de fermer la DB
      // (sinon un job en cours pourrait échouer sur connexion fermée)
      try {
        await serviceContainer.shutdownBackgroundServices();
        console.log('✅ Services background arrêtés');
      } catch (_) { /* best-effort */ }

      // Flush les vues bufferisées avant de fermer la DB
      try {
        const viewCounter = require('./utils/viewCounter');
        await viewCounter.shutdown();
        console.log('✅ ViewCounter flush terminé');
      } catch (_) { /* best-effort */ }

      if (this.sequelize) {
        await this.sequelize.close();
        console.log('✅ Connexion à la base de données fermée');
      }

      console.log('👋 Application arrêtée proprement');
      process.exit(code);
    } catch (error) {
      console.error('❌ Erreur lors de l\'arrêt:', error);
      process.exit(1);
    }
  }

  // Tâches planifiées
  // Le nettoyage du journal d'audit et celui des fichiers temporaires sont planifiés par cronService,
  // sous son verrou distribué et à l'heure d'Algérie (avant : deux cron.schedule ici, sans verrou ni
  // fuseau, et un doublon du nettoyage des fichiers temporaires ; audit V11 BDD-19). Il ne reste ici
  // qu'à lui passer les réglages de l'application ; les tâches démarrent avec bootBackgroundServices.
  async startScheduledTasks() {
    if (!this.config.features.scheduledTasks) {
      console.log('⏰ Tâches planifiées désactivées');
      return;
    }

    require('./services/cronService').configurer({
      auditLogs: this.config.features.auditLogs,
      auditLogRetentionDays: this.config.maintenance.auditLogRetentionDays
    });
  }

  // Initialisation complète
  async initialize() {
    try {
      console.log('🚀 Initialisation de l\'application Action Culture...');
      console.log('📋 Environnement:', this.config.server.environment);
      console.log('🔧 Port:', this.config.server.port);
      
      // Vérifier les variables critiques
      this.checkRequiredEnvVars();
      
      // Initialiser dans l'ordre
      this.initializeMiddlewares();
      await this.initializeDatabase();

      // Re-initialize audit middleware now that models are loaded
      auditMiddleware.initialize(this.models);

      // Register logUnauthorizedAccess here (after DB init) so AuditLog is available
      this.app.use(auditMiddleware.logUnauthorizedAccess);
      
      // Initialiser la structure des uploads
      await this.initializeUploadStructure();
      
      this.initializeRateLimiters();
      this.initializeRoutes();
      this.initializeErrorHandling();

      // Réglages des tâches de maintenance (journal d'audit, fichiers temporaires) pour cronService
      await this.startScheduledTasks();

      // Démarrer les services background (queue email Bull + crons métier)
      // Contrôlé par ENABLE_SCHEDULED_TASKS et ENABLE_EMAIL_QUEUE
      if (this.config.features.scheduledTasks) {
        await serviceContainer.bootBackgroundServices({
          enableCrons: process.env.ENABLE_CRONS !== 'false',
          enableQueue: process.env.ENABLE_EMAIL_QUEUE !== 'false'
        });
      } else {
        console.log('⏰ Services background désactivés (ENABLE_SCHEDULED_TASKS=false)');
      }

      console.log('🎉 Application initialisée avec succès !');
      console.log('🌍 Support multilingue: FR, AR, EN, TZ-LTN, TZ-TFNG');
      return this.app;
    } catch (error) {
      console.error('❌ Erreur lors de l\'initialisation de l\'application:', error);
      throw error;
    }
  }

  // Méthodes utilitaires
  getApp() {
    return this.app;
  }

  getModels() {
    return this.models;
  }

  getSequelize() {
    return this.sequelize;
  }

  getAuthMiddleware() {
    return this.authMiddleware;
  }

  getConfig() {
    return this.config;
  }

  async closeDatabase() {
    if (this.sequelize) {
      await this.sequelize.close();
      console.log('🔌 Connexion à la base de données fermée');
    }
  }
}

// Gérer les signaux si exécuté directement
if (require.main === module) {
  const app = new App();
  
  ['SIGINT', 'SIGTERM'].forEach(signal => {
    process.on(signal, () => {
      console.log(`\n${signal} reçu`);
      app.gracefulShutdown(0);
    });
  });
}

module.exports = App;