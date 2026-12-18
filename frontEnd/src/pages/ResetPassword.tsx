import React, { useState, useEffect, useRef } from 'react';
import { Link, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Lock, ArrowLeft, Loader2, CheckCircle, Eye, EyeOff, AlertCircle } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import { userService } from '@/services/user.service';
import { useRTL } from '@/hooks/useRTL';
import { PasswordStrengthIndicator } from '@/components/auth/PasswordStrengthIndicator';
import { detailsDesChamps, messageErreurServeur } from '@/utils/erreurServeur';
import { erreurMotDePasse } from '@/utils/motDePasse';

/**
 * Mot de passe écrit de gauche à droite même en arabe, y compris affiché en clair (audit V11 UX-22).
 * Le bouton « œil » reste en fin de ligne (à gauche en arabe) : la marge intérieure suit. « ! » :
 * la règle input[type=…] d'index.css passe sinon devant les classes de marge.
 */
const CLASSES_MOT_DE_PASSE = '!pe-11 rtl:!pe-3 rtl:!ps-11 rtl:!text-right';
// Bouton « œil » : 44 px de large, sur toute la hauteur du champ (audit V11 UX-34)
const CLASSES_OEIL = 'absolute inset-y-0 end-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground';

const ResetPassword = () => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { token } = useParams<{ token: string }>();
  // Lien d'un compte ouvert pour la personne (?premier=inscription : inscription sans compte à un événement ;
  // ?premier=invitation : liste importée par l'organisateur) : elle choisit son PREMIER mot de passe (2026-12-18)
  const premier = useSearchParams()[0].get('premier');
  const pourInscription = premier === 'inscription';
  const premierMotDePasse = pourInscription || premier === 'invitation';
  const navigate = useNavigate();
  const { direction } = useRTL();

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  // Lien « Confirmer mon inscription » (inscription faite sans compte depuis la page d'un événement)
  const [inscription, setInscription] = useState<{ id_evenement: number; inscrit: boolean } | null>(null);
  const [error, setError] = useState('');
  const [lienInvalide, setLienInvalide] = useState(false);
  const [errors, setErrors] = useState<{ password?: string; confirmPassword?: string }>({});
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Cleanup redirect timer on unmount
  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
    };
  }, []);

  const validateForm = (): boolean => {
    const newErrors: { password?: string; confirmPassword?: string } = {};

    // Règles communes du mot de passe (utils/motDePasse.ts)
    const problemeMdp = erreurMotDePasse(password, t);
    if (problemeMdp) newErrors.password = problemeMdp;

    if (!confirmPassword) {
      newErrors.confirmPassword = t('auth.errors.confirmPasswordRequired');
    } else if (password !== confirmPassword) {
      newErrors.confirmPassword = t('auth.errors.passwordMismatch');
    }

    setErrors(newErrors);
    const hasErrors = Object.keys(newErrors).length > 0;
    if (hasErrors) {
      setTimeout(() => {
        const firstError = document.querySelector('[aria-invalid="true"]');
        if (firstError) {
          (firstError as HTMLElement).focus();
          firstError.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 0);
    }
    return !hasErrors;
  };

  const validateField = (field: string) => {
    switch (field) {
      case 'password':
        if (!password) {
          setErrors((prev) => ({ ...prev, password: t('auth.errors.passwordRequired') }));
        } else if (password.length < 12) {
          setErrors((prev) => ({ ...prev, password: t('auth.errors.passwordMinLength', 'Minimum 12 caractères') }));
        } else if (!/[A-Z]/.test(password)) {
          setErrors((prev) => ({ ...prev, password: t('auth.passwordRules.uppercase', 'Doit contenir une majuscule') }));
        } else if (!/[a-z]/.test(password)) {
          setErrors((prev) => ({ ...prev, password: t('auth.passwordRules.lowercase', 'Doit contenir une minuscule') }));
        } else if (!/[0-9]/.test(password)) {
          setErrors((prev) => ({ ...prev, password: t('auth.passwordRules.digit', 'Doit contenir un chiffre') }));
        } else if (!/[^A-Za-z0-9]/.test(password)) {
          setErrors((prev) => ({ ...prev, password: t('auth.passwordRules.special', 'Doit contenir un caractère spécial') }));
        }
        break;
      case 'confirmPassword':
        if (!confirmPassword) {
          setErrors((prev) => ({ ...prev, confirmPassword: t('auth.errors.confirmPasswordRequired') }));
        } else if (password !== confirmPassword) {
          setErrors((prev) => ({ ...prev, confirmPassword: t('auth.errors.passwordMismatch') }));
        }
        break;
    }
  };

  /**
   * Erreur du serveur : lue par son code et le détail des champs, plus par des mots-clés (le serveur
   * écrivait « Invalid token » en anglais ; « Données invalides » s'affichait sans dire quoi faire,
   * audit V11 FRM-6). Lien plus valable : message clair et bouton pour en demander un autre.
   */
  const montrerErreur = (source: unknown) => {
    const code = (source as { code?: string } | null)?.code || '';
    if (code === 'INVALID_TOKEN' || detailsDesChamps(source).some((d) => d.field === 'token')) {
      setLienInvalide(true);
      setError(t('auth.resetPassword.lienInvalide', 'Ce lien n’est plus valable (il a déjà servi ou il est trop ancien). Demandez un nouveau lien.'));
    } else if (code.startsWith('PASSWORD_')) {
      setError(t('auth.resetPassword.regles', 'Le mot de passe doit contenir au moins 12 caractères, une minuscule, une majuscule, un chiffre et un caractère spécial.'));
    } else {
      setError(messageErreurServeur(source, t('auth.resetPassword.error', 'Une erreur est survenue. Veuillez réessayer.')));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLienInvalide(false);

    if (!validateForm()) {
      return;
    }

    if (!token) {
      setError(t('auth.resetPassword.invalidToken'));
      return;
    }

    setLoading(true);

    try {
      const response = await userService.resetPassword(token, password);

      if (response.success) {
        setSuccess(true);
        const faite = (response.data as { inscription?: { id_evenement: number; inscrit: boolean } } | undefined)?.inscription;
        // Inscription à un événement : pas de départ automatique, la personne lit où en est son inscription
        if (faite?.id_evenement) {
          setInscription(faite);
          return;
        }
        toast({
          title: premierMotDePasse ? t('auth.resetPassword.compteOuvert', 'Votre compte est ouvert') : t('auth.resetPassword.successTitle'),
          description: premierMotDePasse ? undefined : t('auth.resetPassword.successDescription'),
        });

        redirectTimerRef.current = setTimeout(() => {
          navigate('/auth');
        }, 3000);
      } else {
        montrerErreur(response);
      }
    } catch (err: unknown) {
      montrerErreur(err);
    } finally {
      setLoading(false);
    }
  };

  if (!token) {
    return (
      <div dir={direction} className="min-h-screen bg-background">
        <Header />

        <main className="container py-12">
          <div className="max-w-md mx-auto">
            <Card>
              <CardHeader className="text-center">
                <div className="mx-auto w-12 h-12 bg-destructive/10 rounded-full flex items-center justify-center mb-4">
                  <AlertCircle className="h-6 w-6 text-destructive" />
                </div>
                <CardTitle>{t('auth.resetPassword.invalidTokenTitle')}</CardTitle>
                <CardDescription>
                  {t('auth.resetPassword.invalidTokenDescription')}
                </CardDescription>
              </CardHeader>
              <CardContent className="text-center">
                <Button  asChild><Link to="/forgot-password">{t('auth.resetPassword.requestNewLink')}</Link></Button>
              </CardContent>
            </Card>
          </div>
        </main>

        <Footer />
      </div>
    );
  }

  if (success) {
    return (
      <div dir={direction} className="min-h-screen bg-background">
        <Header />

        <main className="container py-12">
          <div className="max-w-md mx-auto">
            <Card>
              <CardHeader className="text-center">
                <div className="mx-auto w-12 h-12 bg-primary/10 rounded-full flex items-center justify-center mb-4">
                  <CheckCircle className="h-6 w-6 text-primary" />
                </div>
                <CardTitle>
                  {premierMotDePasse || inscription
                    ? t('auth.resetPassword.compteOuvert', 'Votre compte est ouvert')
                    : t('auth.resetPassword.successTitle')}
                </CardTitle>
                {!(premierMotDePasse || inscription) && (
                <CardDescription>
                  {t('auth.resetPassword.successDescription')}
                </CardDescription>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                {inscription ? (
                  <Alert className="border-primary/20 bg-primary/10" role="status">
                    <AlertDescription className="text-primary">
                      {inscription.inscrit
                        ? t('auth.resetPassword.inscriptionFaite', 'Votre compte Tala DZ est ouvert et votre inscription est enregistrée. Connectez-vous avec votre adresse e-mail et ce mot de passe pour la retrouver.')
                        : t('auth.resetPassword.inscriptionAFinir', 'Votre compte Tala DZ est ouvert. Connectez-vous, puis confirmez votre inscription sur la page de l’événement.')}
                    </AlertDescription>
                  </Alert>
                ) : (
                  <Alert className="border-primary/20 bg-primary/10">
                    <AlertDescription className="text-primary">
                      {t('auth.resetPassword.redirecting')}
                    </AlertDescription>
                  </Alert>
                )}

                <div className="text-center">
                  <Button  asChild><Link to={inscription ? `/auth?redirect=${encodeURIComponent(`/evenements/${inscription.id_evenement}`)}` : '/auth'}>
                      {inscription
                        ? t('auth.resetPassword.voirInscription', 'Me connecter et voir l’événement')
                        : t('auth.resetPassword.goToLogin')}
                    </Link></Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </main>

        <Footer />
      </div>
    );
  }

  return (
    <div dir={direction} className="min-h-screen bg-background">
      <Header />

      <main className="container py-12">
        <div className="max-w-md mx-auto">
          <Card>
            <CardHeader className="text-center">
              <div className="mx-auto w-12 h-12 bg-primary/10 rounded-full flex items-center justify-center mb-4">
                <Lock className="h-6 w-6 text-primary" />
              </div>
              <CardTitle>
                {premierMotDePasse
                  ? t('auth.resetPassword.premierTitre', 'Choisissez votre mot de passe')
                  : t('auth.resetPassword.title')}
              </CardTitle>
              <CardDescription>
                {pourInscription
                  ? t('auth.resetPassword.premierInscription', 'Dernière étape : choisissez votre mot de passe. Votre compte Tala DZ sera ouvert et votre inscription confirmée.')
                  : premierMotDePasse
                    ? t('auth.resetPassword.premierInvitation', 'Dernière étape : choisissez votre mot de passe pour ouvrir votre compte Tala DZ.')
                    : t('auth.resetPassword.description')}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {/* noValidate : les messages du site, traduits, remplacent la bulle du navigateur */}
              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                {error && (
                  <Alert variant="destructive" role="alert">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>
                      {error}
                      {lienInvalide && (
                        <Button asChild variant="outline" size="sm" className="mt-3 block w-fit">
                          <Link to="/forgot-password">{t('auth.resetPassword.requestNewLink')}</Link>
                        </Button>
                      )}
                    </AlertDescription>
                  </Alert>
                )}

                <div className="space-y-2">
                  <Label htmlFor="password" required>{t('auth.resetPassword.newPassword')}</Label>
                  <div className="relative">
                    <Input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      dir="ltr"
                      autoComplete="new-password"
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setErrors({ ...errors, password: undefined });
                      }}
                      onBlur={() => validateField('password')}
                      className={`${CLASSES_MOT_DE_PASSE} ${errors.password ? 'border-destructive' : ''}`}
                      disabled={loading}
                      aria-invalid={!!errors.password}
                      aria-describedby={errors.password ? 'reset-password-error' : undefined}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className={CLASSES_OEIL}
                      aria-label={t('auth.togglePassword', 'Afficher/masquer le mot de passe')}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <PasswordStrengthIndicator password={password} />
                  {errors.password && (
                    <p id="reset-password-error" role="alert" className="text-sm text-destructive">{errors.password}</p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {t('auth.resetPassword.passwordHint')}
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="confirmPassword" required>{t('auth.resetPassword.confirmPassword')}</Label>
                  <div className="relative">
                    <Input
                      id="confirmPassword"
                      type={showConfirmPassword ? 'text' : 'password'}
                      dir="ltr"
                      autoComplete="new-password"
                      placeholder="••••••••"
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        setErrors({ ...errors, confirmPassword: undefined });
                      }}
                      onBlur={() => validateField('confirmPassword')}
                      className={`${CLASSES_MOT_DE_PASSE} ${errors.confirmPassword ? 'border-destructive' : ''}`}
                      disabled={loading}
                      aria-invalid={!!errors.confirmPassword}
                      aria-describedby={errors.confirmPassword ? 'reset-confirm-error' : undefined}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className={CLASSES_OEIL}
                      aria-label={t('auth.togglePassword', 'Afficher/masquer le mot de passe')}
                    >
                      {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {errors.confirmPassword && (
                    <p id="reset-confirm-error" role="alert" className="text-sm text-destructive">{errors.confirmPassword}</p>
                  )}
                </div>

                {/* Compte ouvert pour la personne (liste importée) : elle accepte ici les conditions ; pas pour un simple
                    « mot de passe oublié », ni après la case déjà cochée de l'inscription sans compte */}
                {!pourInscription && (
                <p className="text-xs text-muted-foreground text-center">
                  {t('auth.resetPassword.conditions', 'En choisissant votre mot de passe, vous acceptez les')}{' '}
                  <Link to="/a-propos#conditions" className="underline underline-offset-2">{t('auth.resetPassword.conditionsLien', 'conditions d’utilisation')}</Link>.
                </p>
                )}

                <Button type="submit" size="lg" className="w-full" disabled={loading}>
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 me-2 animate-spin" />
                      {t('auth.resetPassword.resetting')}
                    </>
                  ) : (
                    <>
                      <Lock className="h-4 w-4 me-2" />
                      {pourInscription
                        ? t('auth.resetPassword.premierBoutonInscription', 'Confirmer mon inscription')
                        : premierMotDePasse
                          ? t('auth.resetPassword.premierBouton', 'Ouvrir mon compte')
                          : t('auth.resetPassword.submit')}
                    </>
                  )}
                </Button>

                <div className="text-center pt-4">
                  {/* Zone tactile de 44 px de haut, sans décaler la page (audit V11 UX-34) */}
                  <Link to="/auth" className="text-primary hover:underline inline-flex items-center gap-1 py-3 -my-3 px-2 -mx-2">
                    <ArrowLeft className="h-4 w-4 rtl:-scale-x-100" />
                    {t('auth.resetPassword.backToLogin')}
                  </Link>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      </main>

      <Footer />
    </div>
  );
};

export default ResetPassword;
