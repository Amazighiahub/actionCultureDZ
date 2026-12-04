/**
 * ModifierPatrimoine — modifier un site patrimonial ou un point de visite existant :
 * nom, type, adresse, position, fiche (description, histoire, horaires, références) en 5 langues,
 * photos et enregistrements audio.
 * Réservé au créateur du site (ou du site d'un point) et à la modération ; le serveur le vérifie.
 * (Le formulaire de création rapide ne sait que créer : ouvert pour « Modifier », il créait un doublon.)
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import FormPageHeader from '@/components/shared/FormPageHeader';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import MultiLangInput from '@/components/MultiLangInput';
import GuideAudio, { type MediaAudio } from '@/components/patrimoine/GuideAudio';
import { Loader2, Save, Upload, Trash2, Eye, Lock, Footprints, X, Pencil } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { httpClient } from '@/services/httpClient';
import { patrimoineService } from '@/services/patrimoine.service';
import { getAssetUrl } from '@/helpers/assetUrl';
import { usePermissions } from '@/hooks/usePermissions';
import { useToast } from '@/hooks/use-toast';
import { useRTL } from '@/hooks/useRTL';
import { TYPES_PATRIMOINE } from '@/utils/typesPatrimoine';
import { aDuTexte, getLocalizedText } from '@/utils/getLocalizedText';
import type { TranslatableValue } from '@/types/common/multilingual.types';
import { rafraichirTableauDeBord } from '@/lib/queryClient';
import CreditPhotoChamps, { CREDIT_VIDE, type ValeurCreditPhoto } from '@/components/patrimoine/CreditPhotoChamps';
import { mentionCredit, type CreditPhoto, type LicencePhoto } from '@/utils/creditPhoto';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import ConseilReferencement from '@/components/pro/ConseilReferencement';
import { messageErreurServeur } from '@/utils/erreurServeur';
import { PARCS_CULTURELS, PROTECTIONS_NATIONALES, STATUTS_UNESCO_LIEU, useLibellesProtection, type ProtectionDuLieu } from '@/components/patrimoine/ProtectionLieu';
import { SaisieConserveeAvis, useSaisieConservee } from '@/hooks/useSaisieConservee';
import { lienGuidePour } from '@/utils/lienGuide';
import { avecEffacements } from '@/utils/effacementLangues';

const GPSPicker = React.lazy(() => import('@/components/shared/GPSPicker'));

// Photos : crédit (photographe ou source) et droits en plus
type Media = MediaAudio & CreditPhoto;

interface SiteEdition extends ProtectionDuLieu {
  id_lieu: number;
  id_createur?: number | null;
  id_lieu_parent?: number | null;
  nom?: TranslatableValue | string | null;
  adresse?: TranslatableValue | string | null;
  repere?: TranslatableValue | string | null;
  typePatrimoine?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  DetailLieu?: {
    description?: TranslatableValue | null;
    histoire?: TranslatableValue | null;
    horaires?: TranslatableValue | null;
    referencesHistoriques?: TranslatableValue | null;
  } | null;
  Ancetres?: Array<{ id_lieu: number; id_createur?: number | null; nom?: TranslatableValue | string | null }>;
  medias?: Media[];
  LieuMedia?: Media[];
}

const enObjet = (v: TranslatableValue | string | null | undefined): TranslatableValue =>
  !v ? {} : typeof v === 'string' ? { fr: v } : v;

const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

const ModifierPatrimoine: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const siteId = Number(id);
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const { direction } = useRTL();
  const { isAdmin, hasRole, isOwner } = usePermissions();
  const photosRef = useRef<HTMLInputElement>(null);

  const [site, setSite] = useState<SiteEdition | null>(null);
  const [chargement, setChargement] = useState(true);
  const [erreurChargement, setErreurChargement] = useState<string | null>(null);
  const [enregistrement, setEnregistrement] = useState(false);
  const [envoiPhotos, setEnvoiPhotos] = useState(false);
  const [medias, setMedias] = useState<Media[]>([]);
  const [mediaASupprimer, setMediaASupprimer] = useState<Media | null>(null);
  // Saisie en cours : confirmation avant de quitter la page (liens, fermeture de l'onglet)
  const [isDirty, setIsDirty] = useState(false);
  useUnsavedChanges(isDirty);
  // Crédit des photos à envoyer, et correction du crédit d'une photo déjà en ligne
  const [creditNouvelles, setCreditNouvelles] = useState<ValeurCreditPhoto>(CREDIT_VIDE);
  const [creditEdite, setCreditEdite] = useState<{ media: Media; valeur: ValeurCreditPhoto } | null>(null);
  const [enregistrementCredit, setEnregistrementCredit] = useState(false);
  const [suppression, setSuppression] = useState(false);
  // Rattachement à un site (modération) : le lieu devient un point de visite de ce site
  const [parentChoisi, setParentChoisi] = useState<{ id: number; nom: string } | null>(null);
  const [rechercheSite, setRechercheSite] = useState('');
  const [sitesTrouves, setSitesTrouves] = useState<Array<{ id_lieu: number; nom: string }>>([]);
  // Fiche telle que chargée (pour savoir si elle a été modifiée)
  const [formCharge, setFormCharge] = useState<string | null>(null);
  const [form, setForm] = useState({
    nom: {} as TranslatableValue, adresse: {} as TranslatableValue, repere: {} as TranslatableValue,
    typePatrimoine: 'monument', latitude: 0, longitude: 0,
    description: {} as TranslatableValue, histoire: {} as TranslatableValue,
    horaires: {} as TranslatableValue, referencesHistoriques: {} as TranslatableValue,
    // Statut de protection (2026-12-04) : modération seulement
    protection: '', protection_date: '', protection_reference: '', unesco: '', unesco_annee: '', parc_culturel: ''
  });

  const charger = useCallback(async () => {
    if (!Number.isInteger(siteId) || siteId <= 0) { setErreurChargement(t('common.notFound', 'Introuvable')); setChargement(false); return; }
    setChargement(true); setErreurChargement(null);
    try {
      // Toutes les langues (sinon une seule serait renvoyée puis réenregistrée)
      const res = await httpClient.get<SiteEdition>(`/patrimoine/${siteId}`, { i18n: 'all' });
      if (!res.success || !res.data) throw new Error(res.error || t('common.notFound', 'Introuvable'));
      const s = res.data;
      setSite(s);
      setMedias(s.medias || s.LieuMedia || []);
      const parentActuel = s.Ancetres?.length ? s.Ancetres[s.Ancetres.length - 1] : null;
      setParentChoisi(parentActuel ? { id: parentActuel.id_lieu, nom: getLocalizedText(parentActuel.nom) } : null);
      const d = s.DetailLieu || {};
      const charge = {
        nom: enObjet(s.nom), adresse: enObjet(s.adresse), repere: enObjet(s.repere),
        typePatrimoine: s.typePatrimoine || 'monument',
        latitude: Number(s.latitude) || 0, longitude: Number(s.longitude) || 0,
        description: enObjet(d.description), histoire: enObjet(d.histoire),
        horaires: enObjet(d.horaires), referencesHistoriques: enObjet(d.referencesHistoriques),
        protection: s.protection || '', protection_date: s.protection_date || '', protection_reference: s.protection_reference || '',
        unesco: s.unesco || '', unesco_annee: s.unesco_annee ? String(s.unesco_annee) : '', parc_culturel: s.parc_culturel || ''
      };
      setForm(charge);
      setFormCharge(JSON.stringify(charge));
    } catch (e) {
      setErreurChargement(e instanceof Error ? e.message : t('common.error', 'Erreur'));
    } finally {
      setChargement(false);
    }
    // Recharger seulement quand le site change (pas à chaque changement de langue)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteId]);

  useEffect(() => { charger(); }, [charger]);

  // Session expirée pendant la saisie : fiche et rattachement conservés, remis au retour (audit V11 FRM-23).
  // Clé connue une fois le site chargé : le brouillon passe après le chargement et l'emporte.
  // Le type et la carte ne passent pas par onInput : la fiche est aussi comparée à celle chargée.
  const ficheModifiee = isDirty || (formCharge !== null && JSON.stringify(form) !== formCharge);
  const { restauree, oublier } = useSaisieConservee({
    cle: site ? `patrimoine:${siteId}` : null,
    valeur: { form, parentChoisi },
    restaurer: (v) => {
      setForm(f => ({ ...f, ...v.form }));
      if (v.parentChoisi !== undefined) setParentChoisi(v.parentChoisi);
      setIsDirty(true);
    },
    actif: ficheModifiee,
  });

  // Même règle que le serveur : modération, créateur du site, ou créateur du site d'un point de visite
  const parent = site?.Ancetres?.length ? site.Ancetres[site.Ancetres.length - 1] : null;
  const estModeration = isAdmin || hasRole('Moderateur');
  const libProtection = useLibellesProtection();
  const peutModifier = !!site && (isAdmin || hasRole('Moderateur')
    || (!!site.id_createur && isOwner(site.id_createur))
    || (!!parent?.id_createur && isOwner(parent.id_createur)));

  const enregistrer = async () => {
    if (!aDuTexte(form.nom)) {
      toast({ title: t('common.error', 'Erreur'), description: t('patrimoine.edit.nameRequired', 'Le nom est requis, dans au moins une langue'), variant: 'destructive' });
      return;
    }
    setEnregistrement(true);
    try {
      // Une langue vidée (horaires périmés, mauvaise traduction) est effacée ; avant, l'ancien texte restait
      const avant = (formCharge ? JSON.parse(formCharge) : {}) as Partial<typeof form>;
      const res = await httpClient.put(`/patrimoine/${siteId}`, {
        nom: avecEffacements(form.nom, avant.nom), adresse: avecEffacements(form.adresse, avant.adresse), typePatrimoine: form.typePatrimoine,
        latitude: form.latitude, longitude: form.longitude,
        description: avecEffacements(form.description, avant.description), histoire: avecEffacements(form.histoire, avant.histoire),
        horaires: avecEffacements(form.horaires, avant.horaires), referencesHistoriques: avecEffacements(form.referencesHistoriques, avant.referencesHistoriques),
        ...(site?.id_lieu_parent ? { repere: avecEffacements(form.repere, avant.repere) } : {}),
        // Statut de protection : modération seulement (le serveur l'ignore pour un créateur)
        ...(estModeration ? {
          protection: form.protection, protection_date: form.protection_date, protection_reference: form.protection_reference,
          unesco: form.unesco, unesco_annee: form.unesco_annee, parc_culturel: form.parc_culturel,
        } : {}),
        // Rattachement changé (modération seulement : le serveur l'ignore pour un créateur)
        ...(estModeration && (parentChoisi?.id ?? null) !== (site?.id_lieu_parent ?? null)
          ? { id_lieu_parent: parentChoisi?.id ?? null } : {})
      });
      if (!res.success) throw new Error(res.error);
      setIsDirty(false);
      setFormCharge(JSON.stringify(form));
      oublier();
      rafraichirTableauDeBord();
      toast({ title: t('patrimoine.edit.saved', 'Modifications enregistrées') });
      // Recharger : le rattachement change le titre de la page et la liste des points
      if (estModeration && (parentChoisi?.id ?? null) !== (site?.id_lieu_parent ?? null)) charger();
    } catch (e) {
      toast({ title: t('common.error', 'Erreur'), description: messageErreurServeur(e, t('patrimoine.edit.saveError', 'Les modifications n’ont pas pu être enregistrées')), variant: 'destructive' });
    } finally {
      setEnregistrement(false);
    }
  };

  // Recherche d'un site à qui rattacher ce lieu (2 lettres au moins)
  useEffect(() => {
    const q = rechercheSite.trim();
    if (q.length < 2) { setSitesTrouves([]); return; }
    let actif = true;
    const minuterie = setTimeout(async () => {
      try {
        const res = await httpClient.get<Array<{ id_lieu: number; nom: TranslatableValue | string }>>('/patrimoine/search', { q, limit: 8 });
        if (actif && res.success && Array.isArray(res.data)) {
          setSitesTrouves(res.data.filter(x => x.id_lieu !== siteId).map(x => ({ id_lieu: x.id_lieu, nom: getLocalizedText(x.nom) })));
        }
      } catch { if (actif) setSitesTrouves([]); }
    }, 300);
    return () => { actif = false; clearTimeout(minuterie); };
  }, [rechercheSite, siteId]);

  const ajouterPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fichiers = Array.from(e.target.files || []);
    e.target.value = '';
    if (fichiers.length === 0) return;
    if (fichiers.some(f => f.size > MAX_PHOTO_BYTES)) {
      toast({ title: t('common.error', 'Erreur'), description: t('upload.fileTooLarge10', 'Fichier trop volumineux (max 10 Mo)'), variant: 'destructive' });
      return;
    }
    setEnvoiPhotos(true);
    try {
      const res = await patrimoineService.uploadMedias(siteId, fichiers, undefined, {
        credit: creditNouvelles.credit, licence: creditNouvelles.licence || undefined
      });
      // La réponse d'échec est relancée telle quelle : détail des champs gardé
      if (!res.success || !res.data) throw res;
      setMedias(prev => [...prev, ...(res.data as unknown as Media[])]);
      toast({ title: t('patrimoine.edit.photosAdded', 'Photos ajoutées') });
    } catch (err) {
      toast({ title: t('common.error', 'Erreur'), description: messageErreurServeur(err, t('patrimoine.edit.uploadError', 'L’envoi a échoué')), variant: 'destructive' });
    } finally {
      setEnvoiPhotos(false);
    }
  };

  const supprimerMedia = async () => {
    if (!mediaASupprimer) return;
    setSuppression(true);
    try {
      const res = await patrimoineService.deleteMedia(siteId, mediaASupprimer.id);
      if (!res.success) throw res;
      setMedias(prev => prev.filter(m => m.id !== mediaASupprimer.id));
      toast({ title: t('patrimoine.edit.mediaDeleted', 'Supprimé') });
    } catch (err) {
      toast({ title: t('common.error', 'Erreur'), description: messageErreurServeur(err, t('patrimoine.edit.deleteError', 'La suppression a échoué')), variant: 'destructive' });
    } finally {
      setSuppression(false);
      setMediaASupprimer(null);
    }
  };

  const enregistrerCredit = async () => {
    if (!creditEdite || !siteId) return;
    setEnregistrementCredit(true);
    const echec = t('patrimoine.edit.saveError', 'Les modifications n’ont pas pu être enregistrées');
    // Crédit refusé (trop long…) : httpClient rejette ; sans catch, rien ne s'affichait et le bouton restait bloqué
    try {
      const res = await patrimoineService.updateMediaCredit(siteId, creditEdite.media.id, {
        credit: creditEdite.valeur.credit, licence: creditEdite.valeur.licence
      });
      if (res.success && res.data) {
        const { credit, licence } = res.data;
        setMedias(prev => prev.map(m => (m.id === creditEdite.media.id ? { ...m, credit, licence } : m)));
        setCreditEdite(null);
      } else {
        toast({ title: t('common.error', 'Erreur'), description: messageErreurServeur(res, echec), variant: 'destructive' });
      }
    } catch (err) {
      toast({ title: t('common.error', 'Erreur'), description: messageErreurServeur(err, echec), variant: 'destructive' });
    } finally {
      setEnregistrementCredit(false);
    }
  };

  const photos = medias.filter(m => m.type === 'image' || m.type === 'video');
  const audios = medias.filter(m => m.type === 'audio');
  const champ = (cle: keyof typeof form) => (v: TranslatableValue) => setForm(f => ({ ...f, [cle]: v }));

  return (
    <div className="min-h-screen bg-background" dir={direction}>
      <Header />
      <main className="container py-8 max-w-3xl mx-auto space-y-6" onInput={(e) => {
        // Photos et sons : enregistrés dès leur envoi, rien à perdre
        if ((e.target as HTMLInputElement).type !== 'file') setIsDirty(true);
      }}>
        <FormPageHeader
            aide={lienGuidePour('lieu', i18n.language, 'enrichir')}
          onBack={() => navigate(-1)}
          backLabel={t('common.back', 'Retour')}
          title={site?.id_lieu_parent ? t('patrimoine.edit.titlePoint', 'Modifier le point de visite') : t('patrimoine.edit.title', 'Modifier le site')}
          subtitle={typeof form.nom === 'object' ? getLocalizedText(form.nom, i18n.language) : ''}
          aside={site && (
            <Button variant="outline" size="sm" asChild>
              <Link to={`/patrimoine/${siteId}`}><Eye className="h-4 w-4 me-2" />
        <ConseilReferencement type="lieu" className="mb-6" />{t('patrimoine.edit.viewPage', 'Voir la page')}</Link>
            </Button>
          )}
        />

        {chargement && <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin" aria-label={t('common.loading', 'Chargement')} /></div>}

        {erreurChargement && (
          <Alert variant="destructive"><AlertDescription>{erreurChargement}</AlertDescription></Alert>
        )}

        {site && !peutModifier && (
          <Alert>
            <Lock className="h-4 w-4" />
            <AlertDescription>
              {t('patrimoine.edit.forbidden', 'Seuls le créateur de ce site et la modération peuvent le modifier. Vous pouvez y ajouter un enregistrement audio ou un point de visite depuis sa page.')}
            </AlertDescription>
          </Alert>
        )}

        {site && peutModifier && (
          <>
            <SaisieConserveeAvis visible={restauree} />
            <Card>
              <CardHeader>
                <CardTitle>{t('patrimoine.edit.general', 'Informations')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                <MultiLangInput name="nom" label={t('patrimoine.fields.nom', 'Nom')} value={form.nom} onChange={champ('nom')} required requiredLanguages={['fr']} />
                <div className="space-y-2">
                  <p className="text-sm font-medium">{t('patrimoine.fields.type', 'Type de patrimoine')}</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="radiogroup" aria-label={t('patrimoine.fields.type', 'Type de patrimoine')}>
                    {TYPES_PATRIMOINE.map(type => (
                      <button key={type} type="button" role="radio" aria-checked={form.typePatrimoine === type}
                        onClick={() => setForm(f => ({ ...f, typePatrimoine: type }))}
                        className={`p-3 rounded-lg border text-sm text-center transition-colors ${form.typePatrimoine === type ? 'border-primary bg-primary/10 text-primary font-medium' : 'border-input hover:border-primary/50 hover:bg-muted'}`}>
                        {t(`patrimoine.types.${type}`, type)}
                      </button>
                    ))}
                  </div>
                </div>
                <MultiLangInput name="adresse" label={t('patrimoine.fields.adresse', 'Adresse')} value={form.adresse} onChange={champ('adresse')} />
                {site.id_lieu_parent && (
                  <MultiLangInput name="repere" label={t('patrimoine.points.repere', 'Repère dans le site')} value={form.repere} onChange={champ('repere')} />
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{t('patrimoine.edit.details', 'Fiche du site')}</CardTitle>
                <CardDescription>{t('patrimoine.edit.detailsHint', 'Affichée sur la page du site. Une langue laissée vide garde le texte déjà enregistré.')}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <MultiLangInput name="description" label={t('patrimoine.fields.description', 'Description')} value={form.description} onChange={champ('description')} type="textarea" rows={5} />
                <MultiLangInput name="histoire" label={t('patrimoine.fields.history', 'Histoire')} value={form.histoire} onChange={champ('histoire')} type="textarea" rows={5} />
                <MultiLangInput name="horaires" label={t('patrimoine.fields.openingHours', 'Horaires de visite')} value={form.horaires} onChange={champ('horaires')} type="textarea" rows={2} />
                <MultiLangInput name="referencesHistoriques" label={t('patrimoine.fields.references', 'Références historiques')} value={form.referencesHistoriques} onChange={champ('referencesHistoriques')} type="textarea" rows={3} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{t('patrimoine.edit.position', 'Position sur la carte')}</CardTitle>
                <CardDescription>{t('patrimoine.edit.positionHint', 'Cliquez sur la carte pour déplacer le repère.')}</CardDescription>
              </CardHeader>
              <CardContent>
                <React.Suspense fallback={<div className="h-[250px] bg-muted rounded-lg animate-pulse" />}>
                  <GPSPicker latitude={form.latitude} longitude={form.longitude} zoom={site.id_lieu_parent ? 17 : 14}
                    onPositionChange={(lat, lng) => setForm(f => ({ ...f, latitude: lat, longitude: lng }))} />
                </React.Suspense>
              </CardContent>
            </Card>

            {estModeration && (
              <Card>
                <CardHeader>
                  <CardTitle>{t('patrimoine.protection.titre', 'Statut de protection')}</CardTitle>
                  <CardDescription>{t('patrimoine.protection.aide', 'Protection officielle du site (loi 98-04), inscription à l’UNESCO et parc culturel. Affichés sur la fiche du lieu.')}</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 sm:grid-cols-2">
                  <label className="space-y-1 text-sm font-medium">
                    {t('patrimoine.protection.nationale', 'Protection nationale')}
                    <select className="h-11 w-full rounded-md border bg-background px-3 font-normal" value={form.protection} onChange={(e) => setForm(f => ({ ...f, protection: e.target.value }))}>
                      <option value="">—</option>
                      {PROTECTIONS_NATIONALES.map((c) => <option key={c} value={c}>{libProtection.protection(c)}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1 text-sm font-medium">
                    {t('patrimoine.protection.date', 'Date du texte (décret, arrêté)')}
                    <Input type="date" value={form.protection_date} disabled={!form.protection || form.protection === 'aucune'} onChange={(e) => setForm(f => ({ ...f, protection_date: e.target.value }))} />
                  </label>
                  <label className="space-y-1 text-sm font-medium sm:col-span-2">
                    {t('patrimoine.protection.reference', 'Référence (ex. décret n° 05-xxx, JO n° xx)')}
                    <Input maxLength={200} value={form.protection_reference} disabled={!form.protection || form.protection === 'aucune'} onChange={(e) => setForm(f => ({ ...f, protection_reference: e.target.value }))} />
                  </label>
                  <label className="space-y-1 text-sm font-medium">
                    UNESCO
                    <select className="h-11 w-full rounded-md border bg-background px-3 font-normal" value={form.unesco} onChange={(e) => setForm(f => ({ ...f, unesco: e.target.value }))}>
                      <option value="">—</option>
                      {STATUTS_UNESCO_LIEU.map((c) => <option key={c} value={c}>{libProtection.unesco(c)}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1 text-sm font-medium">
                    {t('patrimoine.protection.anneeUnesco', 'Année d’inscription')}
                    <Input type="number" min={1978} max={2100} value={form.unesco_annee} disabled={!form.unesco || form.unesco === 'non'} onChange={(e) => setForm(f => ({ ...f, unesco_annee: e.target.value }))} />
                  </label>
                  <label className="space-y-1 text-sm font-medium sm:col-span-2">
                    {t('patrimoine.protection.parc', 'Parc culturel')}
                    <select className="h-11 w-full rounded-md border bg-background px-3 font-normal" value={form.parc_culturel} onChange={(e) => setForm(f => ({ ...f, parc_culturel: e.target.value }))}>
                      <option value="">—</option>
                      {PARCS_CULTURELS.map((c) => <option key={c} value={c}>{libProtection.parc(c)}</option>)}
                    </select>
                  </label>
                </CardContent>
              </Card>
            )}

            {estModeration && (
              <Card>
                <CardHeader>
                  <CardTitle>{t('patrimoine.edit.parentTitle', 'Fait partie d’un site')}</CardTitle>
                  <CardDescription>{t('patrimoine.edit.parentHint', 'Pour faire de ce lieu un point de visite d’un autre site (ex. : un musée dans sa commune). Il quitte alors la liste des sites et apparaît dans les points du site choisi.')}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {parentChoisi ? (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 p-3">
                      <Footprints className="h-4 w-4 text-primary" aria-hidden="true" />
                      <span className="text-sm">{t('patrimoine.edit.pointOf', 'Point de visite de :')} <strong>{parentChoisi.nom}</strong></span>
                      <Button type="button" variant="ghost" size="sm" className="ms-auto" onClick={() => setParentChoisi(null)}>
                        <X className="h-4 w-4 me-1" aria-hidden="true" />{t('patrimoine.edit.detach', 'Détacher (redevient un site principal)')}
                      </Button>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">{t('patrimoine.edit.noParent', 'Site principal (ne fait partie d’aucun autre site).')}</p>
                  )}
                  <Input
                    value={rechercheSite}
                    onChange={(e) => setRechercheSite(e.target.value)}
                    placeholder={t('patrimoine.edit.searchSite', 'Rechercher le site (ex. : Aït Smaïl)')}
                    aria-label={t('patrimoine.edit.searchSite', 'Rechercher le site (ex. : Aït Smaïl)')}
                  />
                  {sitesTrouves.length > 0 && (
                    <ul className="rounded-md border divide-y">
                      {sitesTrouves.map(x => (
                        <li key={x.id_lieu}>
                          <button type="button" className="w-full text-start px-3 py-2 text-sm hover:bg-muted"
                            onClick={() => { setParentChoisi({ id: x.id_lieu, nom: x.nom }); setRechercheSite(''); setSitesTrouves([]); }}>
                            {x.nom}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {(parentChoisi?.id ?? null) !== (site.id_lieu_parent ?? null) && (
                    <p className="text-sm text-primary">{t('patrimoine.edit.parentPending', 'Cliquez sur « Enregistrer les modifications » pour appliquer ce rattachement.')}</p>
                  )}
                </CardContent>
              </Card>
            )}

            <div className="flex justify-end">
              <Button onClick={enregistrer} disabled={enregistrement}>
                {enregistrement ? <Loader2 className="h-4 w-4 me-2 animate-spin" /> : <Save className="h-4 w-4 me-2" />}
                {t('patrimoine.edit.save', 'Enregistrer les modifications')}
              </Button>
            </div>

            <Card>
              <CardHeader>
                <CardTitle>{t('patrimoine.edit.photos', 'Photos et vidéos')} ({photos.length})</CardTitle>
                <CardDescription>{t('patrimoine.edit.photosHint', 'Ajoutées ou supprimées immédiatement. La première photo sert d’image principale.')}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {photos.length > 0 ? (
                  <ul className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {photos.map((m, i) => (
                      <li key={m.id} className="relative group rounded-lg overflow-hidden border bg-muted aspect-[4/3]">
                        {m.type === 'video'
                          ? <video src={getAssetUrl(m.url)} controls preload="none" className="w-full h-full object-cover" />
                          : <img src={getAssetUrl(m.url)} alt={t('patrimoine.edit.photoN', 'Photo {{n}}', { n: i + 1 })} className="w-full h-full object-cover" loading="lazy" />}
                        {i === 0 && <span className="absolute top-1 start-1 text-[10px] px-1.5 py-0.5 rounded bg-background/90">{t('patrimoine.edit.mainPhoto', 'Principale')}</span>}
                        {mentionCredit(m, t) && (
                          <span className="absolute bottom-0 inset-x-0 truncate bg-black/60 text-white text-[10px] px-1.5 py-0.5" dir="auto">{mentionCredit(m, t)}</span>
                        )}
                        <Button type="button" size="icon" variant="secondary" className="absolute top-1 end-10 h-8 w-8"
                          onClick={() => setCreditEdite({ media: m, valeur: { credit: m.credit || '', licence: (m.licence as LicencePhoto) || '', autorise: true } })}
                          aria-label={t('credit.modifier', 'Photographe et droits de la photo {{n}}', { n: i + 1 })}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button type="button" size="icon" variant="destructive" className="absolute top-1 end-1 h-8 w-8"
                          onClick={() => setMediaASupprimer(m)}
                          aria-label={t('patrimoine.edit.deletePhoto', 'Supprimer la photo {{n}}', { n: i + 1 })}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">{t('patrimoine.edit.noPhoto', 'Aucune photo pour l’instant.')}</p>
                )}
                {/* Photographe ou source, droits, et droit de publier : avant l'envoi */}
                <CreditPhotoChamps valeur={creditNouvelles} onChange={setCreditNouvelles} id="credit-ajout" />
                <input ref={photosRef} type="file" accept="image/*,video/mp4,video/webm" multiple className="hidden" onChange={ajouterPhotos}
                  aria-label={t('patrimoine.edit.addPhotos', 'Ajouter des photos')} />
                <Button type="button" variant="outline" disabled={envoiPhotos || !creditNouvelles.autorise} onClick={() => photosRef.current?.click()}>
                  {envoiPhotos ? <Loader2 className="h-4 w-4 me-2 animate-spin" /> : <Upload className="h-4 w-4 me-2" />}
                  {t('patrimoine.edit.addPhotos', 'Ajouter des photos')}
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{t('patrimoine.edit.audio', 'Guide audio')} ({audios.length})</CardTitle>
              </CardHeader>
              <CardContent>
                <GuideAudio
                  lieuId={siteId}
                  medias={audios}
                  lang={i18n.language}
                  canUpload
                  onUploaded={(ajoutes) => setMedias(prev => [...prev, ...ajoutes])}
                  onDelete={(m) => setMediaASupprimer(m)}
                />
              </CardContent>
            </Card>
          </>
        )}
      </main>

      <Dialog open={!!creditEdite} onOpenChange={(o) => { if (!o) setCreditEdite(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('credit.titreDialogue', 'Photographe et droits de la photo')}</DialogTitle>
          </DialogHeader>
          {creditEdite && (
            <CreditPhotoChamps valeur={creditEdite.valeur} avecAutorisation={false} id="credit-edition"
              onChange={(valeur) => setCreditEdite(c => (c ? { ...c, valeur } : c))} />
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCreditEdite(null)}>{t('common.cancel', 'Annuler')}</Button>
            <Button type="button" onClick={enregistrerCredit} disabled={enregistrementCredit}>
              {enregistrementCredit && <Loader2 className="h-4 w-4 me-2 animate-spin" />}
              {t('common.save', 'Enregistrer')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={mediaASupprimer !== null}
        onOpenChange={(o) => { if (!o && !suppression) setMediaASupprimer(null); }}
        title={mediaASupprimer?.type === 'audio' ? t('patrimoine.edit.confirmDeleteAudio', 'Supprimer cet enregistrement ?') : t('patrimoine.edit.confirmDeletePhoto', 'Supprimer cette photo ?')}
        description={t('patrimoine.edit.confirmDeleteDesc', 'Elle sera retirée de la page du site. Cette action est définitive.')}
        confirmLabel={t('common.delete', 'Supprimer')}
        cancelLabel={t('common.cancel', 'Annuler')}
        variant="destructive"
        loading={suppression}
        onConfirm={supprimerMedia}
      />
      <Footer />
    </div>
  );
};

export default ModifierPatrimoine;
