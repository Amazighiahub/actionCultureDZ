/**
 * Boutons « Continuer avec Google » et « Continuer avec Facebook » (2026-12-05, demande de la responsable).
 *
 * Le fournisseur donne une preuve d'identité (Google : jeton d'identité ; Facebook : jeton d'accès) que le
 * serveur vérifie lui-même. Les boutons n'apparaissent que si le serveur est réglé (identifiants publics lus
 * sur /users/connexion-sociale/config) : rien à reconstruire quand la responsable ajoute un fournisseur.
 * Nouveau compte : la personne accepte d'abord les conditions et atteste avoir 13 ans ou plus (même règle
 * que le formulaire d'inscription), puis la même preuve est renvoyée.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useAuth } from '@/hooks/useAuth';
import { authService } from '@/services/auth.service';

type Fournisseur = 'google' | 'facebook';

interface GoogleId {
  initialize: (o: { client_id: string; callback: (r: { credential?: string }) => void; ux_mode?: 'popup'; auto_select?: boolean; cancel_on_tap_outside?: boolean }) => void;
  renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
}
interface FacebookSdk {
  init: (o: { appId: string; cookie?: boolean; xfbml?: boolean; version: string }) => void;
  login: (cb: (r: { authResponse?: { accessToken?: string } | null }) => void, o?: { scope?: string }) => void;
}
declare global {
  interface Window { google?: { accounts?: { id?: GoogleId } }; FB?: FacebookSdk }
}

/** Charge un script externe une seule fois */
const scripts = new Map<string, Promise<void>>();
function chargerScript(src: string): Promise<void> {
  if (!scripts.has(src)) {
    scripts.set(src, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.defer = true;
      s.onload = () => resolve();
      s.onerror = () => { scripts.delete(src); reject(new Error(src)); };
      document.head.appendChild(s);
    }));
  }
  return scripts.get(src)!;
}

const langueGoogle = (l: string) => (l.startsWith('ar') ? 'ar' : l === 'en' ? 'en' : 'fr');
const langueFacebook = (l: string) => (l.startsWith('ar') ? 'ar_AR' : l === 'en' ? 'en_US' : 'fr_FR');

/**
 * Navigateur intégré à Facebook, Messenger ou Instagram : Google y refuse la connexion (« disallowed_useragent »).
 * Beaucoup de visiteurs arrivent par un lien partagé sur Facebook : on leur dit d'ouvrir la page dans leur
 * navigateur (audit V14 C1).
 */
export const navigateurIntegre = (ua: string) => /FBAN|FBAV|FB_IAB|Messenger|Instagram/i.test(ua);

const ConnexionSociale: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { connexionSociale } = useAuth();
  const [config, setConfig] = useState<{ google: string | null; facebook: string | null } | null>(null);
  const [fbPret, setFbPret] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  // Nouveau compte : preuve gardée le temps que la personne accepte les conditions
  // existant : compte déjà là (liste d'inscription importée) dont les conditions n'ont jamais été acceptées
  const [aConfirmer, setAConfirmer] = useState<{ fournisseur: Fournisseur; jeton: string; existant: boolean } | null>(null);
  const [conditions, setConditions] = useState(false);
  const [age, setAge] = useState(false);
  const zoneGoogle = useRef<HTMLDivElement>(null);
  const blocAccord = useRef<HTMLDivElement>(null);
  const integre = typeof navigator !== 'undefined' && navigateurIntegre(navigator.userAgent || '');

  // Bloc d'accord fermé : les deux cases sont décochées (téléphone partagé : la personne suivante ne trouve
  // jamais l'accord déjà donné, audit V14 C2)
  const fermerAccord = useCallback(() => {
    setAConfirmer(null);
    setConditions(false);
    setAge(false);
  }, []);

  useEffect(() => {
    let actif = true;
    authService.configSociale().then((r) => { if (actif && r.success && r.data) setConfig(r.data); }).catch(() => undefined);
    return () => { actif = false; };
  }, []);

  const envoyer = useCallback(async (fournisseur: Fournisseur, jeton: string, accord = false) => {
    setErreur('');
    setEnvoi(true);
    try {
      const r = await connexionSociale({ fournisseur, jeton, ...(accord ? { accepte_conditions: true, atteste_age_minimum: true } : {}) });
      if (r.success) { fermerAccord(); return; }
      if (r.code === 'CONDITIONS_REQUISES' || r.code === 'CONDITIONS_A_ACCEPTER') {
        setAConfirmer({ fournisseur, jeton, existant: r.code === 'CONDITIONS_A_ACCEPTER' });
        // Le bloc des deux cases reçoit le focus : il est annoncé par les lecteurs d'écran
        setTimeout(() => blocAccord.current?.focus(), 0);
        return;
      }
      fermerAccord();
      setErreur(r.error || t('auth.errors.loginError', 'Erreur lors de la connexion'));
    } finally {
      setEnvoi(false);
    }
  }, [connexionSociale, fermerAccord, t]);

  // Bouton officiel de Google (dessiné par Google, dans la langue du site)
  useEffect(() => {
    const clientId = config?.google;
    if (!clientId || !zoneGoogle.current) return;
    let actif = true;
    chargerScript('https://accounts.google.com/gsi/client').then(() => {
      const gid = window.google?.accounts?.id;
      if (!actif || !gid || !zoneGoogle.current) return;
      gid.initialize({
        client_id: clientId, ux_mode: 'popup', auto_select: false, cancel_on_tap_outside: true,
        callback: (rep) => { if (rep.credential) void envoyer('google', rep.credential); },
      });
      zoneGoogle.current.replaceChildren();
      // Largeur du bouton dessiné par Google : 300 px au plus, jamais plus que la place (petit téléphone :
      // avant, la page défilait de côté), 200 px au moins (minimum de Google)
      const largeur = Math.max(200, Math.min(300, zoneGoogle.current.parentElement?.clientWidth || 300));
      gid.renderButton(zoneGoogle.current, {
        type: 'standard', theme: 'outline', size: 'large', shape: 'rectangular', text: 'continue_with',
        logo_alignment: 'left', width: largeur, locale: langueGoogle(i18n.language),
      });
    }).catch(() => { if (actif) setErreur(t('auth.sociale.indisponible', 'Connexion avec Google ou Facebook indisponible pour le moment.')); });
    return () => { actif = false; };
  }, [config?.google, envoyer, i18n.language, t]);

  // Facebook : SDK chargé à l'avance, la fenêtre s'ouvre directement au clic (sinon le navigateur la bloque)
  useEffect(() => {
    const appId = config?.facebook;
    if (!appId) return;
    let actif = true;
    // Un seul SDK Facebook par page : changer de langue n'en charge pas un deuxième
    const sdk = window.FB ? Promise.resolve() : chargerScript(`https://connect.facebook.net/${langueFacebook(i18n.language)}/sdk.js`);
    sdk.then(() => {
      if (!actif || !window.FB) return;
      window.FB.init({ appId, cookie: false, xfbml: false, version: 'v19.0' });
      setFbPret(true);
    }).catch(() => { if (actif) setErreur(t('auth.sociale.indisponible', 'Connexion avec Google ou Facebook indisponible pour le moment.')); });
    return () => { actif = false; };
  }, [config?.facebook, i18n.language, t]);

  const facebook = () => {
    setErreur('');
    window.FB?.login((rep) => {
      const jeton = rep.authResponse?.accessToken;
      if (jeton) void envoyer('facebook', jeton);
    }, { scope: 'public_profile,email' });
  };

  if (!config?.google && !config?.facebook) return null;

  return (
    <section className="mb-6 space-y-4" aria-label={t('auth.sociale.titre', 'Se connecter avec un autre compte')}>
      {integre && config.google && (
        <Alert>
          <AlertCircle className="h-4 w-4" aria-hidden="true" />
          <AlertDescription>{t('auth.sociale.navigateurIntegre', 'Pour continuer avec Google, ouvrez cette page dans votre navigateur (Chrome, Safari…) : menu ⋯ puis « Ouvrir dans le navigateur ».')}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-col items-center gap-3">
        {config.google && <div ref={zoneGoogle} className="flex min-h-[44px] justify-center" />}
        {config.facebook && (
          <Button type="button" variant="outline" className="w-[300px] max-w-full min-h-[44px] gap-2" disabled={!fbPret || envoi} aria-busy={!fbPret} onClick={facebook}>
            <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true"><path fill="#1877F2" d="M24 12.07C24 5.4 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.69.24 2.69.24v2.97h-1.52c-1.49 0-1.96.93-1.96 1.89v2.25h3.33l-.53 3.49h-2.8V24C19.61 23.1 24 18.1 24 12.07Z" /></svg>
            {t('auth.sociale.facebook', 'Continuer avec Facebook')}
          </Button>
        )}
        {envoi && (
          <span role="status" className="inline-flex items-center gap-2">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden="true" />
            <span className="sr-only">{t('auth.login.loading', 'Connexion...')}</span>
          </span>
        )}
      </div>

      {aConfirmer && (
        <div ref={blocAccord} tabIndex={-1} className="space-y-2 rounded-lg border p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring" role="group" aria-label={aConfirmer.existant ? t('auth.sociale.ouvrirCompte', 'Ouvrir votre compte') : t('auth.sociale.nouveauCompte', 'Créer votre compte')}>
          <p className="text-sm font-medium">{aConfirmer.existant
            ? t('auth.sociale.compteExistantTexte', 'Votre compte Tala DZ existe déjà : acceptez les conditions pour l’ouvrir.')
            : t('auth.sociale.nouveauCompteTexte', 'Pas encore de compte Tala DZ avec cette adresse : un compte visiteur va être créé.')}</p>
          <div className="flex items-start gap-3">
            <Checkbox id="sociale-conditions" checked={conditions} onCheckedChange={(c) => setConditions(!!c)} className="mt-3" />
            <Label htmlFor="sociale-conditions" className="cursor-pointer py-3 text-sm leading-5">
              {t('auth.register.acceptTerms.prefix')}{' '}
              <a href="/a-propos#conditions" target="_blank" rel="noopener" className="text-primary underline">{t('auth.register.acceptTerms.terms')}<span className="sr-only"> {t('common.nouvelOnglet', '(nouvel onglet)')}</span></a>{' '}
              {t('auth.register.acceptTerms.and')}{' '}
              <a href="/a-propos#confidentialite" target="_blank" rel="noopener" className="text-primary underline">{t('auth.register.acceptTerms.privacy')}<span className="sr-only"> {t('common.nouvelOnglet', '(nouvel onglet)')}</span></a>
            </Label>
          </div>
          <div className="flex items-start gap-3">
            <Checkbox id="sociale-age" checked={age} onCheckedChange={(c) => setAge(!!c)} className="mt-3" />
            <Label htmlFor="sociale-age" className="cursor-pointer py-3 text-sm leading-5">{t('auth.register.atteste13Ans', 'J’ai 13 ans ou plus')}</Label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" className="min-h-[44px]" disabled={!conditions || !age || envoi} onClick={() => void envoyer(aConfirmer.fournisseur, aConfirmer.jeton, true)}>
              {aConfirmer.existant ? t('auth.sociale.ouvrir', 'Ouvrir mon compte') : t('auth.sociale.creer', 'Créer mon compte')}
            </Button>
            <Button type="button" variant="ghost" className="min-h-[44px]" onClick={fermerAccord}>{t('common.cancel', 'Annuler')}</Button>
          </div>
        </div>
      )}

      {erreur && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" aria-hidden="true" />
          <AlertDescription>{erreur}</AlertDescription>
        </Alert>
      )}

      <div className="flex items-center gap-3 text-sm text-muted-foreground" aria-hidden="true">
        <span className="h-px flex-1 bg-border" />{t('auth.sociale.ou', 'ou')}<span className="h-px flex-1 bg-border" />
      </div>
    </section>
  );
};

export default ConnexionSociale;
