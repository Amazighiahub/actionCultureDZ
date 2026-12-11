/**
 * « Devenir professionnel » (/devenir-professionnel, 2026-12-06, demande de la responsable).
 *
 * Un visiteur connecté (inscrit par le formulaire ou avec Google / Facebook) demande à passer professionnel,
 * avec les mêmes informations que l'inscription professionnelle. Son compte reste un compte visiteur actif
 * pendant l'attente ; l'équipe valide ou refuse dans l'administration (liste des comptes en attente).
 */
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Briefcase, CheckCircle, Clock, Loader2 } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import SEOHead from '@/components/SEOHead';
import GeoSelector from '@/components/shared/GeoSelector';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { LoadingSkeleton } from '@/components/shared';
import { useAuth } from '@/hooks/useAuth';
import { useFormatDate } from '@/hooks/useFormatDate';
import { userService } from '@/services/user.service';
import { SECTEUR_OPTIONS, SECTEUR_TYPE_USER_MAP } from '@/types/models/auth.types';
import { getLocalizedText } from '@/utils/getLocalizedText';
import { normaliserTelephone, telephoneValide } from '@/utils/telephone';

const BIO_MIN = 50;

const DevenirProfessionnel: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { user, refreshUser } = useAuth();
  const { formatDate } = useFormatDate();
  const queryClient = useQueryClient();
  const { data: etat, isLoading, isError, refetch } = useQuery({
    queryKey: ['demande-pro'],
    queryFn: async () => {
      const r = await userService.etatDemandePro();
      if (!r.success || !r.data) throw new Error(r.error || 'etat');
      return r.data;
    },
  });

  // Validé pendant que le site était ouvert : relire le compte, sinon le tableau de bord pro reste
  // fermé (« Accès professionnel requis ») jusqu'au prochain chargement du site (audit V14, M1)
  const estPro = etat?.professionnel;
  useEffect(() => {
    if (estPro) refreshUser().catch(() => undefined);
  }, [estPro, refreshUser]);

  const profil = user as unknown as { telephone?: string; biographie?: unknown; site_web?: string } | null;
  const [secteur, setSecteur] = useState('');
  const [bio, setBio] = useState(() => getLocalizedText(profil?.biographie as never, i18n.language) || '');
  const [telephone, setTelephone] = useState(profil?.telephone || '+213 ');
  const [etranger, setEtranger] = useState(false);
  const [geo, setGeo] = useState<{ wilaya: number | null; daira: number | null; commune: number | null }>({ wilaya: null, daira: null, commune: null });
  const [site, setSite] = useState(profil?.site_web || '');
  const [erreurs, setErreurs] = useState<Record<string, string>>({});
  const [erreurServeur, setErreurServeur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [renvoi, setRenvoi] = useState<'' | 'enCours' | 'envoye' | 'echec'>('');
  // E-mail pas encore confirmé : dit avant de remplir le formulaire, qui reste grisé (audit V14 B1)
  const emailNonVerifie = etat?.email_verifie === false;
  const renvoyerEmail = async () => {
    setRenvoi('enCours');
    const r = await userService.sendVerificationEmail().catch(() => null);
    setRenvoi(r?.success ? 'envoye' : 'echec');
  };

  const envoyer = async (e: React.FormEvent) => {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (!secteur) err.secteur = t('auth.errors.sectorRequired', 'Choisissez votre secteur d’activité');
    if (bio.trim().length < BIO_MIN) err.bio = t('auth.errors.biographyMinLength', 'La biographie doit contenir au moins 50 caractères');
    if (!telephoneValide(telephone) || !normaliserTelephone(telephone)) err.telephone = t('auth.errors.phoneInvalid', 'Numéro de téléphone invalide');
    if (!etranger && !geo.commune) err.commune = t('auth.errors.communeRequired', 'La commune est obligatoire pour un compte professionnel');
    setErreurs(err);
    setErreurServeur('');
    if (Object.keys(err).length) {
      document.getElementById(`dp-${Object.keys(err)[0]}`)?.focus();
      return;
    }
    setEnvoi(true);
    try {
      const r = await userService.demanderPro({
        id_type_user: SECTEUR_TYPE_USER_MAP[secteur] || 2,
        biographie: bio.trim(),
        telephone: normaliserTelephone(telephone) || telephone,
        ...(etranger ? { a_l_etranger: true } : { id_commune: geo.commune }),
        ...(site.trim() ? { site_web: site.trim() } : {}),
      });
      if (r.success && r.data) {
        queryClient.setQueryData(['demande-pro'], r.data);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        setErreurServeur(r.error || t('common.errorOccurred', 'Une erreur est survenue'));
      }
    } finally {
      setEnvoi(false);
    }
  };

  const titre = t('devenirPro.titre', 'Devenir professionnel');
  const libelleSecteur = (id?: number) => {
    const cle = Object.keys(SECTEUR_TYPE_USER_MAP).find((k) => SECTEUR_TYPE_USER_MAP[k] === id);
    const opt = SECTEUR_OPTIONS.find((o) => o.value === cle);
    return opt ? t(`auth.sectors.${opt.value}`, opt.label) : '';
  };

  return (
    <div className="min-h-screen bg-background">
      <SEOHead title={titre} noindex />
      <Header />
      <main className="container max-w-2xl py-8">
        <h1 className="mb-2 flex items-center gap-2 font-serif text-3xl font-bold">
          <Briefcase className="h-7 w-7 text-primary" aria-hidden="true" />{titre}
        </h1>
        <p className="mb-6 text-muted-foreground">
          {t('devenirPro.intro', 'Écrivain, artiste, artisan, guide… Un compte professionnel vous permet de publier vos œuvres, vos événements et vos services, et d’avoir votre page publique. L’équipe vérifie chaque demande.')}
        </p>

        {isLoading ? <LoadingSkeleton /> : isError ? (
          <Alert variant="destructive" role="alert">
            <AlertTitle>{t('common.errorOccurred', 'Une erreur est survenue')}</AlertTitle>
            <AlertDescription>
              <Button variant="outline" size="sm" className="mt-2" onClick={() => refetch()}>{t('common.retry', 'Réessayer')}</Button>
            </AlertDescription>
          </Alert>
        ) : etat?.professionnel ? (
          <Alert>
            <CheckCircle className="h-4 w-4" aria-hidden="true" />
            <AlertTitle>{t('devenirPro.dejaPro', 'Votre compte est déjà un compte professionnel.')}</AlertTitle>
            <AlertDescription><Link to="/dashboard-pro" className="font-medium underline">{t('devenirPro.tableauPro', 'Ouvrir mon tableau de bord professionnel')}</Link></AlertDescription>
          </Alert>
        ) : etat?.demande ? (
          <Alert role="status">
            <Clock className="h-4 w-4" aria-hidden="true" />
            <AlertTitle>{t('devenirPro.envoyee', 'Votre demande est envoyée')}</AlertTitle>
            <AlertDescription>
              {t('devenirPro.envoyeeTexte', 'Demande « {{metier}} » envoyée le {{date}}. L’équipe vous répondra par une notification et un e-mail. En attendant, votre compte visiteur reste actif.', {
                metier: libelleSecteur(etat.demande.id_type_user), date: formatDate(etat.demande.le),
              })}
            </AlertDescription>
          </Alert>
        ) : (
          <Card>
            <CardHeader><CardTitle as="h2" className="text-xl">{t('auth.register.professionalInfo', 'Informations professionnelles')}</CardTitle></CardHeader>
            <CardContent>
              {(etat?.refusee || etat?.raison_refus) && (
                <Alert variant="destructive" className="mb-4">
                  <AlertTitle>{t('devenirPro.refusee', 'Votre demande précédente n’a pas été acceptée')}</AlertTitle>
                  {etat.raison_refus && <AlertDescription>{t('devenirPro.raison', 'Raison : {{raison}}', { raison: etat.raison_refus })}</AlertDescription>}
                </Alert>
              )}
              {emailNonVerifie && (
                <Alert className="mb-4" role="status">
                  <AlertTitle>{t('devenirPro.emailAConfirmer', 'Confirmez d’abord votre adresse e-mail')}</AlertTitle>
                  <AlertDescription className="space-y-2">
                    <p>{t('devenirPro.emailAConfirmerTexte', 'Ouvrez l’e-mail de confirmation que Tala DZ vous a envoyé et cliquez sur le lien. Vous pourrez ensuite envoyer votre demande.')}</p>
                    <Button variant="outline" size="sm" onClick={renvoyerEmail} disabled={renvoi === 'enCours' || renvoi === 'envoye'}>
                      {renvoi === 'envoye'
                        ? t('devenirPro.emailRenvoye', 'E-mail envoyé : regardez votre boîte (et les indésirables)')
                        : t('devenirPro.renvoyerEmail', 'Renvoyer l’e-mail de confirmation')}
                    </Button>
                    {renvoi === 'echec' && <p role="alert" className="text-sm text-destructive">{t('common.errorOccurred', 'Une erreur est survenue')}</p>}
                  </AlertDescription>
                </Alert>
              )}
              <form className="space-y-5" onSubmit={envoyer} noValidate>
                <div className="space-y-2">
                  <Label htmlFor="dp-secteur">{t('auth.register.sector', 'Secteur d’activité')} *</Label>
                  <Select value={secteur} onValueChange={(v) => { setSecteur(v); setErreurs((x) => ({ ...x, secteur: '' })); }}>
                    <SelectTrigger id="dp-secteur" aria-required="true" aria-invalid={!!erreurs.secteur} aria-describedby={erreurs.secteur ? 'dp-secteur-err' : undefined}>
                      <SelectValue placeholder={t('auth.register.selectSector', 'Choisissez votre secteur')} />
                    </SelectTrigger>
                    <SelectContent>
                      {SECTEUR_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{t(`auth.sectors.${o.value}`, o.label)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  {erreurs.secteur && <p id="dp-secteur-err" role="alert" className="text-sm text-destructive">{erreurs.secteur}</p>}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="dp-bio">{t('auth.register.biography', 'Biographie')} *</Label>
                  <Textarea id="dp-bio" className="min-h-[120px]" maxLength={5000} value={bio} aria-required="true" aria-invalid={!!erreurs.bio}
                    aria-describedby={`dp-bio-aide${erreurs.bio ? ' dp-bio-err' : ''}`}
                    placeholder={t('auth.register.biographyPlaceholder', 'Présentez votre parcours…')}
                    onChange={(e) => { setBio(e.target.value); setErreurs((x) => ({ ...x, bio: '' })); }} />
                  <p id="dp-bio-aide" className="text-xs text-muted-foreground">{t('devenirPro.bioCompteur', '{{n}} / 50 caractères au moins', { n: bio.trim().length })}</p>
                  {erreurs.bio && <p id="dp-bio-err" role="alert" className="text-sm text-destructive">{erreurs.bio}</p>}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="dp-telephone">{t('auth.register.phone', 'Téléphone')} *</Label>
                  <Input id="dp-telephone" type="tel" inputMode="tel" dir="ltr" autoComplete="tel" value={telephone} aria-required="true" aria-invalid={!!erreurs.telephone}
                    aria-describedby={erreurs.telephone ? 'dp-telephone-err' : undefined}
                    onChange={(e) => { setTelephone(e.target.value); setErreurs((x) => ({ ...x, telephone: '' })); }} />
                  {erreurs.telephone && <p id="dp-telephone-err" role="alert" className="text-sm text-destructive">{erreurs.telephone}</p>}
                </div>

                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium">{t('devenirPro.residence', 'Où habitez-vous ?')} *</legend>
                  <div className="flex min-h-[44px] items-center gap-2">
                    <Checkbox id="dp-etranger" checked={etranger} onCheckedChange={(c) => { setEtranger(c === true); setErreurs((x) => ({ ...x, commune: '' })); }} />
                    <Label htmlFor="dp-etranger" className="cursor-pointer">{t('auth.register.foreignResident', 'Étranger (hors Algérie)')}</Label>
                  </div>
                  {!etranger && (
                    <div id="dp-commune" tabIndex={-1}>
                      <GeoSelector
                        wilayaId={geo.wilaya} dairaId={geo.daira} communeId={geo.commune}
                        onWilayaChange={(id) => setGeo({ wilaya: id || null, daira: null, commune: null })}
                        onDairaChange={(id) => setGeo((g) => ({ ...g, daira: id, commune: null }))}
                        onCommuneChange={(id) => { setGeo((g) => ({ ...g, commune: id })); setErreurs((x) => ({ ...x, commune: '' })); }}
                        requiredWilaya requiredDaira requiredCommune
                        errors={{ commune: erreurs.commune }}
                      />
                    </div>
                  )}
                </fieldset>

                <div className="space-y-2">
                  <Label htmlFor="dp-site">{t('auth.register.portfolio', 'Portfolio / site web')} <span className="font-normal text-muted-foreground">({t('common.optional', 'facultatif')})</span></Label>
                  <Input id="dp-site" type="url" inputMode="url" dir="ltr" placeholder="https://" value={site} onChange={(e) => setSite(e.target.value)} />
                </div>

                {erreurServeur && <Alert variant="destructive" role="alert"><AlertDescription>{erreurServeur}</AlertDescription></Alert>}

                <p className="text-sm text-muted-foreground">{t('devenirPro.pendant', 'Pendant que l’équipe étudie votre demande, votre compte visiteur reste actif.')}</p>
                <Button type="submit" className="min-h-[44px] w-full sm:w-auto" disabled={envoi || emailNonVerifie}>
                  {envoi && <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                  {t('devenirPro.envoyer', 'Envoyer ma demande')}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}
      </main>
      <Footer />
    </div>
  );
};

export default DevenirProfessionnel;
