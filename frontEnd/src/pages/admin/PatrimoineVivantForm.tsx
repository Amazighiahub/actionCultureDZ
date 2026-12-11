/**
 * Saisie d'une fiche « Patrimoine vivant » (/admin/patrimoine-vivant/ajouter et /modifier/:id), 2026-12-04.
 * Rubriques et codes du Système descriptif du ministère ; « Niveau 1 » n'affiche que les champs de la fiche
 * de recensement, « Niveau 2 » toute la fiche d'inventaire. Les listes viennent du serveur (référentiel).
 */
import React, { useEffect, useId, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Loader2, Plus, Trash2, Upload, X } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { useConfirmation } from '@/hooks/useConfirmation';
import { useReferentielPV } from '@/hooks/usePatrimoineVivant';
import { useWilayas, useDairas, useCommunes, formatWilayaName } from '@/hooks/useGeographie';
import { uploadService } from '@/services/upload.service';
import { getLocalizedText } from '@/utils/getLocalizedText';
import {
  lib, libTerme, nomChamp, patrimoineVivantService,
  type Audiovisuel, type DocumentFigure, type Element, type Libelle, type Multi, type Photo, type Source,
} from '@/services/patrimoineVivant.service';

type Lien = { type: 'lieu' | 'evenement' | 'oeuvre' | 'element'; id: number; nom: unknown; role?: string | null };
type Fiche = Partial<Element> & { liens_saisis: Lien[] };
const VIDE: Fiche = { unite_etude: 'simple', unesco: 'non', restriction: 'autorisation', inscription_nationale: false, liens_saisis: [] };
const CHOIX = 'h-11 w-full rounded-md border bg-background px-3 text-sm';
const AUTRES_LANGUES = ['en', 'tz-ltn', 'tz-tfng'] as const;

/** Champ du ministère : libellé avec son code, obligatoire marqué d'une étoile */
const Champ: React.FC<{ code: string; cle?: string; requis?: boolean; aide?: string; children: React.ReactNode }> = ({ code, cle, requis, aide, children }) => {
  const { i18n } = useTranslation();
  const idTitre = useId();
  // Groupe nommé par le libellé : chaque champ du bloc est annoncé avec son nom et « obligatoire » (avant : <p> non relié)
  return (
    <div className="space-y-1" role="group" aria-labelledby={idTitre}>
      <p id={idTitre} className="text-sm font-medium">
        {code && <span className="me-2 rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{code}</span>}
        {nomChamp(cle || code, i18n.language)}{requis && <span className="text-destructive"> *<span className="sr-only"> ({i18n.t('common.obligatoire', 'obligatoire')})</span></span>}
      </p>
      {aide && <p className="text-xs text-muted-foreground">{aide}</p>}
      {children}
    </div>
  );
};

/** Texte en plusieurs langues : français et arabe visibles, les autres sur demande */
const Multilingue: React.FC<{ valeur?: Multi | null; onChange: (v: Multi) => void; lignes?: number; label: string }> = ({ valeur, onChange, lignes = 3, label }) => {
  const v = valeur || {};
  const maj = (l: keyof Multi, texte: string) => onChange({ ...v, [l]: texte });
  const Zone = lignes > 1 ? Textarea : Input;
  const { t } = useTranslation();
  // Nom de chaque langue traduit (avant : « français », « tz-ltn » lus tels quels, audit V14 F4)
  const nomLangue = (l: string) => t(`programme.form.languages.${l}`, l);
  return (
    <div className="space-y-2">
      <Zone aria-label={`${label} (${nomLangue('fr')})`} placeholder={nomLangue('fr')} value={v.fr || ''} onChange={(e: React.ChangeEvent<HTMLInputElement & HTMLTextAreaElement>) => maj('fr', e.target.value)} rows={lignes} />
      <Zone aria-label={`${label} (${nomLangue('ar')})`} placeholder={nomLangue('ar')} dir="rtl" lang="ar" value={v.ar || ''} onChange={(e: React.ChangeEvent<HTMLInputElement & HTMLTextAreaElement>) => maj('ar', e.target.value)} rows={lignes} />
      <details>
        <summary className="flex min-h-[44px] cursor-pointer items-center text-xs text-muted-foreground">{t('patrimoineVivant.form.autresLangues', 'English, Tamazight')}</summary>
        <div className="mt-2 space-y-2">
          {AUTRES_LANGUES.map((l) => (
            <Zone key={l} aria-label={`${label} (${nomLangue(l)})`} placeholder={nomLangue(l)} value={v[l] || ''} onChange={(e: React.ChangeEvent<HTMLInputElement & HTMLTextAreaElement>) => maj(l, e.target.value)} rows={lignes} />
          ))}
        </div>
      </details>
    </div>
  );
};

/** Cases à cocher d'une liste fermée */
const Cases: React.FC<{ liste?: Libelle[]; valeur?: string[] | null; onChange: (v: string[]) => void }> = ({ liste = [], valeur, onChange }) => {
  const { i18n } = useTranslation();
  const choisis = new Set(valeur || []);
  return (
    <div className="grid gap-1 sm:grid-cols-2">
      {liste.map((x) => (
        <label key={x.code} className="flex min-h-[44px] items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4" checked={choisis.has(x.code)}
            onChange={(e) => onChange(e.target.checked ? [...choisis, x.code] : [...choisis].filter((c) => c !== x.code))} />
          {lib(liste, x.code, i18n.language)}
        </label>
      ))}
    </div>
  );
};

const Choix: React.FC<{ liste?: Libelle[]; valeur?: string | null; onChange: (v: string) => void; vide?: string; label: string }> = ({ liste = [], valeur, onChange, vide, label }) => {
  const { i18n } = useTranslation();
  return (
    <select className={CHOIX} value={valeur || ''} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      {vide !== undefined && <option value="">{vide}</option>}
      {liste.map((x) => <option key={x.code} value={x.code}>{lib(liste, x.code, i18n.language)}</option>)}
    </select>
  );
};

/** Mots libres en pastilles (autres appellations, parties) */
const Pastilles: React.FC<{ valeur?: string[] | null; onChange: (v: string[]) => void; label: string; rendu?: (s: string) => string }> = ({ valeur, onChange, label, rendu }) => {
  const { t } = useTranslation();
  const [saisie, setSaisie] = useState('');
  const liste = valeur || [];
  const ajouter = () => { const s = saisie.trim(); if (s && !liste.includes(s)) onChange([...liste, s]); setSaisie(''); };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {liste.map((s) => (
          <Badge key={s} variant="secondary" className="gap-1">{rendu ? rendu(s) : s}
            <button type="button" className="-me-1 inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-background/60" aria-label={t('patrimoineVivant.form.retirerX', 'Retirer {{nom}}', { nom: rendu ? rendu(s) : s })} onClick={() => onChange(liste.filter((x) => x !== s))}><X className="h-3 w-3" aria-hidden="true" /></button>
          </Badge>
        ))}
      </div>
      <div className="flex gap-2">
        <Input value={saisie} aria-label={label} onChange={(e) => setSaisie(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); ajouter(); } }} />
        <Button type="button" variant="outline" onClick={ajouter} aria-label={t('patrimoineVivant.form.ajouterX', 'Ajouter : {{nom}}', { nom: label })}><Plus className="h-4 w-4" aria-hidden="true" /></Button>
      </div>
    </div>
  );
};

const PatrimoineVivantForm: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const idNum = id ? parseInt(id, 10) : null;
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  // Daïras et communes en arabe sur le site arabe (avant : toujours en lettres latines)
  const nomLieu = (nom?: string | null, latin?: string | null) => (lang.startsWith('ar') && nom) || latin || nom || '';
  const { toast } = useToast();
  const { confirmer, fenetreConfirmation } = useConfirmation();
  const { ref, index } = useReferentielPV();
  const { wilayas } = useWilayas();
  const [f, setF] = useState<Fiche>(VIDE);
  const [niveau, setNiveau] = useState<1 | 2>(2);
  const [chargement, setChargement] = useState(!!idNum);
  const [envoi, setEnvoi] = useState(false);
  const [rapportOuvert, setRapportOuvert] = useState('');
  const [geo, setGeo] = useState<{ wilaya: number | null; daira: number | null }>({ wilaya: null, daira: null });
  const { dairas } = useDairas(geo.wilaya);
  const { communes } = useCommunes(geo.daira);
  const [nomsCommunes, setNomsCommunes] = useState<Record<number, string>>({});
  const [recherche, setRecherche] = useState<{ type: Lien['type']; q: string; resultats: Lien[] }>({ type: 'lieu', q: '', resultats: [] });
  const [institution, setInstitution] = useState('');
  const n2 = niveau === 2;
  const set = <K extends keyof Fiche>(cle: K, valeur: Fiche[K]) => setF((x) => ({ ...x, [cle]: valeur }));

  useEffect(() => {
    if (!idNum) return;
    patrimoineVivantService.ficheAdmin(idNum).then((r) => {
      if (r.success && r.data) {
        const d = r.data;
        setF({ ...d, liens_saisis: d.liens.map((l) => ({ type: l.type, id: l.id, nom: l.nom, role: l.role })) });
        setNomsCommunes(Object.fromEntries(d.communes_detail.map((c) => [c.id, [nomLieu(c.nom, c.nom_latin), nomLieu(c.wilaya?.nom, c.wilaya?.nom_latin)].filter(Boolean).join(', ')])));
        setInstitution(d.pre_validation_institution || '');
      } else toast({ title: t('common.error', 'Erreur'), description: r.error, variant: 'destructive' });
    }).finally(() => setChargement(false));
  }, [idNum]); // eslint-disable-line react-hooks/exhaustive-deps

  // Recherche des contenus à relier (lieux, événements, œuvres, autres fiches)
  useEffect(() => {
    if (recherche.q.trim().length < 2) return;
    const minuterie = setTimeout(() => {
      patrimoineVivantService.cibles(recherche.type, recherche.q.trim()).then((r) => {
        if (r.success && Array.isArray(r.data)) setRecherche((x) => ({ ...x, resultats: r.data!.map((c) => ({ type: c.type, id: c.id, nom: c.nom })) }));
      });
    }, 300);
    return () => clearTimeout(minuterie);
  }, [recherche.q, recherche.type]);

  const corps = useMemo(() => {
    const { liens_saisis, ...reste } = f;
    const champs = [
      'numero_gestionnaire', 'nom', 'autres_noms', 'unite_etude', 'id_parent', 'typologie', 'parties_immaterielles', 'parties_materielles',
      'domaines', 'domaine_autre', 'wilayas', 'communes', 'village', 'adresse', 'latitude', 'longitude', 'zones', 'inscription_nationale',
      'annee_nationale', 'unesco', 'annee_unesco', 'detenteurs', 'description', 'histoire', 'recits', 'periode', 'langues', 'transmission',
      'acces_coutumier', 'communautes', 'praticiens', 'associations', 'etat', 'changements', 'menaces_pratique', 'menaces_transmission',
      'menaces_precisions', 'sauvegarde', 'importances', 'importance_precisions', 'sources', 'documents_figures', 'participation',
      'consentement', 'consentement_de', 'consentement_document_url', 'restriction', 'personnes_ressources', 'photos', 'audiovisuels', 'observations',
    ] as const;
    const data: Record<string, unknown> = {};
    for (const c of champs) data[c] = (reste as Record<string, unknown>)[c] ?? null;
    data.liens = liens_saisis.map((l) => ({ type: l.type, id: l.id, role: l.role || null }));
    return data;
  }, [f]);

  const enregistrer = async () => {
    if (!getLocalizedText(f.nom as never, 'fr') && !getLocalizedText(f.nom as never, 'ar')) {
      toast({ title: t('patrimoineVivant.form.nomRequis', 'La désignation (DESI) est obligatoire'), variant: 'destructive' });
      return;
    }
    setEnvoi(true);
    const r = idNum ? await patrimoineVivantService.modifier(idNum, corps) : await patrimoineVivantService.creer(corps);
    setEnvoi(false);
    if (!r.success || !r.data) { toast({ title: t('common.error', 'Erreur'), description: r.error, variant: 'destructive' }); return; }
    toast({ title: t('patrimoineVivant.form.enregistre', 'Fiche enregistrée') });
    if (!idNum) navigate(`/admin/patrimoine-vivant/modifier/${r.data.id_element}`, { replace: true });
    else {
      const a = await patrimoineVivantService.ficheAdmin(idNum);
      if (a.success && a.data) setF((x) => ({ ...x, completude: a.data!.completude, statut: a.data!.statut }));
    }
  };

  const changerStatut = async (statut: string) => {
    if (!idNum) return;
    setEnvoi(true);
    const r = await patrimoineVivantService.statut(idNum, statut, institution);
    setEnvoi(false);
    if (!r.success) { toast({ title: t('common.error', 'Erreur'), description: r.error, variant: 'destructive' }); return; }
    set('statut', statut);
    toast({ title: t('patrimoineVivant.form.statutChange', 'Statut changé') });
  };

  const supprimer = async () => {
    if (!idNum || !(await confirmer({ titre: t('patrimoineVivant.form.confirmerSuppression', 'Supprimer définitivement cette fiche ?'), variante: 'destructive' }))) return;
    const r = await patrimoineVivantService.supprimer(idNum);
    if (r.success) navigate('/admin/patrimoine-vivant');
    else toast({ title: t('common.error', 'Erreur'), description: r.error, variant: 'destructive' });
  };

  const envoyerFichier = async (fichier: File, sorte: 'image' | 'audio' | 'document' | 'video') => {
    const r = sorte === 'image' ? await uploadService.uploadImage(fichier) : sorte === 'audio' ? await uploadService.uploadAudio(fichier)
      : sorte === 'video' ? await uploadService.uploadVideo(fichier) : await uploadService.uploadDocument(fichier);
    if (!r.success || !r.data?.url) { toast({ title: t('common.error', 'Erreur'), description: r.error, variant: 'destructive' }); return null; }
    return r.data.url;
  };

  const majListe = <T,>(cle: 'photos' | 'audiovisuels' | 'sources' | 'documents_figures', i: number, patch: Partial<T>) =>
    setF((x) => ({ ...x, [cle]: ((x[cle] as T[] | null) || []).map((e, k) => (k === i ? { ...e, ...patch } : e)) }));
  const retirerDe = (cle: 'photos' | 'audiovisuels' | 'sources' | 'documents_figures', i: number) =>
    setF((x) => ({ ...x, [cle]: ((x[cle] as unknown[] | null) || []).filter((_, k) => k !== i) }));

  if (chargement || !ref) return <div className="min-h-screen bg-background"><Header /><main className="container py-16 text-center"><Loader2 className="mx-auto h-8 w-8 animate-spin" aria-hidden="true" /></main><Footer /></div>;

  const typologie = new Set(f.typologie || []);
  const basculerTypo = (code: string) => set('typologie', typologie.has(code) ? [...typologie].filter((c) => c !== code) : [...typologie, code]);
  const manque = f.completude ? (n2 ? f.completude.n2 : f.completude.n1) : [];

  return (
    <div className="min-h-screen bg-background">
      <Header />
      <main className="container max-w-4xl space-y-6 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link to="/admin/patrimoine-vivant" className="text-sm underline">{t('patrimoineVivant.admin.retour', '← Toutes les fiches')}</Link>
            <h1 className="mt-2 font-serif text-3xl font-bold">
              {idNum ? getLocalizedText(f.nom as never, lang) || t('patrimoineVivant.form.titre', 'Fiche du patrimoine vivant') : t('patrimoineVivant.form.nouvelle', 'Nouvelle fiche du patrimoine vivant')}
            </h1>
            {f.statut && <p className="text-sm text-muted-foreground">{t('patrimoineVivant.form.statut', 'Statut :')} <strong>{t(`patrimoineVivant.statuts.${f.statut}`, f.statut)}</strong></p>}
          </div>
          <div className="flex rounded-lg border p-1" role="group" aria-label={t('patrimoineVivant.form.niveau', 'Niveau de la fiche')}>
            <Button type="button" size="sm" variant={niveau === 1 ? 'default' : 'ghost'} onClick={() => setNiveau(1)}>{t('patrimoineVivant.form.n1', 'Niveau 1 : recensement')}</Button>
            <Button type="button" size="sm" variant={niveau === 2 ? 'default' : 'ghost'} onClick={() => setNiveau(2)}>{t('patrimoineVivant.form.n2', 'Niveau 2 : inventaire')}</Button>
          </div>
        </div>

        {idNum && f.completude && (
          <div className={`rounded-lg border p-4 text-sm ${manque.length ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/30' : 'border-emerald-400 bg-emerald-50 dark:bg-emerald-950/30'}`}>
            {manque.length
              ? <>{t('patrimoineVivant.form.manque', 'Champs du ministère encore vides :')} {manque.map((c) => <span key={c} className="me-1 font-mono">{c}</span>)}</>
              : t('patrimoineVivant.form.complete', 'Tous les champs obligatoires de ce niveau sont remplis.')}
          </div>
        )}

        {/* 1. Liens (biens immobiliers, mobiliers, autres éléments) */}
        <Card>
          <CardHeader><CardTitle>1. {t('patrimoineVivant.form.r1', 'Lieux, événements, œuvres et pratiques liés')}</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">{t('patrimoineVivant.form.aideLiens', 'Un lieu relié affiche cette fiche dans « Patrimoine vivant ici » (NBCI). Œuvres et objets : NBCM. Autres fiches : NPCI.')}</p>
            <ul className="space-y-2">
              {f.liens_saisis.map((l, i) => (
                <li key={`${l.type}-${l.id}`} className="flex flex-wrap items-center gap-2 rounded-md border p-2">
                  <Badge variant="outline">{t(`patrimoineVivant.liens.${l.type}`, l.type)}</Badge>
                  <span className="flex-1">{getLocalizedText(l.nom as never, lang)}</span>
                  <Input className="max-w-xs" placeholder={t('patrimoineVivant.form.role', 'Rôle (ex. lieu de la pratique)')} value={l.role || ''} aria-label={t('patrimoineVivant.form.role', 'Rôle (ex. lieu de la pratique)')}
                    onChange={(e) => set('liens_saisis', f.liens_saisis.map((x, k) => (k === i ? { ...x, role: e.target.value } : x)))} />
                  <Button type="button" size="icon" variant="ghost" aria-label={t('patrimoineVivant.form.retirerX', 'Retirer {{nom}}', { nom: getLocalizedText(l.nom as never, lang) })} onClick={() => set('liens_saisis', f.liens_saisis.filter((_, k) => k !== i))}><Trash2 className="h-4 w-4" /></Button>
                </li>
              ))}
            </ul>
            <div className="grid gap-2 sm:grid-cols-[180px_1fr]">
              <select className={CHOIX} value={recherche.type} onChange={(e) => setRecherche({ type: e.target.value as Lien['type'], q: recherche.q, resultats: [] })} aria-label={t('patrimoineVivant.form.typeLien', 'Type de lien')}>
                {(['lieu', 'evenement', 'oeuvre', 'element'] as const).map((ty) => <option key={ty} value={ty}>{t(`patrimoineVivant.liens.${ty}`, ty)}</option>)}
              </select>
              <Input placeholder={t('patrimoineVivant.form.chercherLien', 'Chercher par le nom…')} value={recherche.q} aria-label={t('patrimoineVivant.form.chercherLien', 'Chercher par le nom…')}
                onChange={(e) => setRecherche((x) => ({ ...x, q: e.target.value, resultats: e.target.value.trim().length < 2 ? [] : x.resultats }))} />
            </div>
            {recherche.resultats.length > 0 && (
              <ul className="max-h-60 overflow-y-auto rounded-md border">
                {recherche.resultats.filter((c) => !(c.type === 'element' && c.id === idNum)).map((c) => (
                  <li key={`${c.type}-${c.id}`}>
                    <button type="button" className="min-h-[44px] w-full px-3 py-2 text-start hover:bg-muted" onClick={() => {
                      if (!f.liens_saisis.some((l) => l.type === c.type && l.id === c.id)) set('liens_saisis', [...f.liens_saisis, c]);
                      setRecherche((x) => ({ ...x, q: '', resultats: [] }));
                    }}>{getLocalizedText(c.nom as never, lang)}</button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* 2. Désignation et classification */}
        <Card>
          <CardHeader><CardTitle>2. {t('patrimoineVivant.form.r2', 'Désignation et classification')}</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <Champ code="DESI" requis aide={t('patrimoineVivant.form.aideDesi', 'Nom usuel, celui de la communauté. Nommer la pratique, pas seulement l’objet : « savoir-faire de la robe kabyle ».')}>
              <Multilingue valeur={f.nom} onChange={(v) => set('nom', v)} lignes={1} label={nomChamp('DESI', lang)} />
            </Champ>
            {n2 && <Champ code="APPL"><Pastilles valeur={f.autres_noms} onChange={(v) => set('autres_noms', v)} label={nomChamp('APPL', lang)} /></Champ>}
            <Champ code="ETUD" requis><Choix liste={ref.unites_etude} valeur={f.unite_etude} onChange={(v) => set('unite_etude', v)} label={nomChamp('ETUD', lang)} /></Champ>
            {n2 && f.unite_etude === 'partie' && (
              <Champ code="ECOMP" aide={t('patrimoineVivant.form.aideEcomp', 'Numéro de la fiche de l’élément composé (dans son adresse : /patrimoine-vivant/12-…).')}>
                <Input type="number" min={1} value={f.id_parent ?? ''} onChange={(e) => set('id_parent', e.target.value ? Number(e.target.value) : null)} aria-label={nomChamp('ECOMP', lang)} />
              </Champ>
            )}
            <Champ code="TYPO" requis aide={t('patrimoineVivant.form.aideTypo', 'Thésaurus du ministère : choisissez le terme le plus précis. Le premier choisi est le type principal.')}>
              {typologie.size > 0 && (
                <div className="mb-2 flex flex-wrap gap-2">
                  {[...typologie].map((c) => (
                    <Badge key={c} className="gap-1">{libTerme(index, c, lang)}
                      <button type="button" className="-me-1 inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-background/60" aria-label={t('patrimoineVivant.form.retirerX', 'Retirer {{nom}}', { nom: libTerme(index, c, lang) })} onClick={() => basculerTypo(c)}><X className="h-3 w-3" aria-hidden="true" /></button>
                    </Badge>
                  ))}
                </div>
              )}
              <select className={CHOIX} value={rapportOuvert} onChange={(e) => setRapportOuvert(e.target.value)} aria-label={t('patrimoineVivant.filtres.type', 'Type de pratique')}>
                <option value="">{t('patrimoineVivant.form.choisirRapport', 'Choisir un grand rapport du thésaurus…')}</option>
                {ref.rapports.map((r) => <option key={r.code} value={r.code}>{lib([r], r.code, lang)}</option>)}
              </select>
              {ref.rapports.filter((r) => r.code === rapportOuvert).map((r) => (
                <div key={r.code} className="mt-2 max-h-96 space-y-2 overflow-y-auto rounded-md border p-3">
                  {r.categories.map((c) => {
                    const codeCat = `${r.code}.${c.code}`;
                    return (
                      <details key={codeCat}>
                        <summary className="flex min-h-[44px] cursor-pointer items-center gap-2 font-medium">
                          <input type="checkbox" className="h-4 w-4" checked={typologie.has(codeCat)} onChange={() => basculerTypo(codeCat)} onClick={(e) => e.stopPropagation()} aria-label={lib([c], c.code, lang)} />
                          {lib([c], c.code, lang)}
                        </summary>
                        <div className="grid gap-1 ps-6 sm:grid-cols-2">
                          {c.termes.map((tm) => {
                            const code = `${codeCat}.${tm.code}`;
                            return (
                              <label key={code} className="flex min-h-[44px] items-center gap-2 text-sm">
                                <input type="checkbox" className="h-4 w-4" checked={typologie.has(code)} onChange={() => basculerTypo(code)} />
                                {lib([tm], tm.code, lang)}
                              </label>
                            );
                          })}
                        </div>
                      </details>
                    );
                  })}
                </div>
              ))}
            </Champ>
            <Champ code="PARTI" aide={t('patrimoineVivant.form.aideParti', 'Pratiques qui en font partie : chant, cortège, cérémonie du henné…')}>
              <Pastilles valeur={f.parties_immaterielles} onChange={(v) => set('parties_immaterielles', v)} label={nomChamp('PARTI', lang)} rendu={(s) => libTerme(index, s, lang)} />
            </Champ>
            <Champ code="PARTM" aide={t('patrimoineVivant.form.aidePartm', 'Objets et lieux : instrument, costume, selle, qubba…')}>
              <Pastilles valeur={f.parties_materielles} onChange={(v) => set('parties_materielles', v)} label={nomChamp('PARTM', lang)} />
            </Champ>
            {n2 && (
              <Champ code="DOM" requis>
                <Cases liste={ref.domaines} valeur={f.domaines} onChange={(v) => set('domaines', v)} />
                {f.domaines?.includes('autre') && <Input className="mt-2" value={f.domaine_autre || ''} onChange={(e) => set('domaine_autre', e.target.value)} aria-label={lib(ref.domaines, 'autre', lang)} />}
              </Champ>
            )}
          </CardContent>
        </Card>

        {/* 3. Localisation */}
        <Card>
          <CardHeader><CardTitle>3. {t('patrimoineVivant.form.r3', 'Localisation et diffusion territoriale')}</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <Champ code="WIL" requis aide={t('patrimoineVivant.form.aideWil', 'Toutes les wilayas où la pratique vit. Un lieu relié plus bas compte aussi.')}>
              <div className="mb-2 flex flex-wrap gap-2">
                {(f.wilayas || []).map((w) => {
                  const wi = wilayas.find((x) => x.id_wilaya === w);
                  const nomW = wi ? formatWilayaName(wi, lang) : String(w);
                  return <Badge key={w} variant="secondary" className="gap-1">{nomW}
                    <button type="button" className="-me-1 inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-background/60" aria-label={t('patrimoineVivant.form.retirerX', 'Retirer {{nom}}', { nom: nomW })} onClick={() => set('wilayas', (f.wilayas || []).filter((x) => x !== w))}><X className="h-3 w-3" aria-hidden="true" /></button></Badge>;
                })}
              </div>
              <select className={CHOIX} value="" onChange={(e) => { const v = Number(e.target.value); if (v && !(f.wilayas || []).includes(v)) set('wilayas', [...(f.wilayas || []), v]); }} aria-label={nomChamp('WIL', lang)}>
                <option value="">{t('patrimoineVivant.form.ajouterWilaya', 'Ajouter une wilaya…')}</option>
                {wilayas.map((w) => <option key={w.id_wilaya} value={w.id_wilaya}>{formatWilayaName(w, lang)}</option>)}
              </select>
            </Champ>
            <Champ code="COM" cle="COM" aide={t('patrimoineVivant.form.aideCom', 'Wilaya, puis daïra, puis commune.')}>
              <div className="mb-2 flex flex-wrap gap-2">
                {(f.communes || []).map((c) => <Badge key={c} variant="secondary" className="gap-1">{nomsCommunes[c] || c}
                  <button type="button" className="-me-1 inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-background/60" aria-label={t('patrimoineVivant.form.retirerX', 'Retirer {{nom}}', { nom: nomsCommunes[c] || String(c) })} onClick={() => set('communes', (f.communes || []).filter((x) => x !== c))}><X className="h-3 w-3" aria-hidden="true" /></button></Badge>)}
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <select className={CHOIX} value={geo.wilaya ?? ''} onChange={(e) => setGeo({ wilaya: Number(e.target.value) || null, daira: null })} aria-label={nomChamp('WIL', lang)}>
                  <option value="">{nomChamp('WIL', lang)}</option>
                  {wilayas.map((w) => <option key={w.id_wilaya} value={w.id_wilaya}>{formatWilayaName(w, lang)}</option>)}
                </select>
                <select className={CHOIX} value={geo.daira ?? ''} onChange={(e) => setGeo((g) => ({ ...g, daira: Number(e.target.value) || null }))} aria-label={nomChamp('DAIRA', lang)} disabled={!geo.wilaya}>
                  <option value="">{nomChamp('DAIRA', lang)}</option>
                  {dairas.map((d) => <option key={d.id_daira} value={d.id_daira}>{nomLieu(d.nom, d.daira_name_ascii)}</option>)}
                </select>
                <select className={CHOIX} value="" disabled={!geo.daira} aria-label={nomChamp('COM', lang)} onChange={(e) => {
                  const v = Number(e.target.value);
                  const c = communes.find((x) => x.id_commune === v);
                  if (!c || (f.communes || []).includes(v)) return;
                  set('communes', [...(f.communes || []), v]);
                  setNomsCommunes((n) => ({ ...n, [v]: nomLieu(c.nom, c.commune_name_ascii) }));
                }}>
                  <option value="">{nomChamp('COM', lang)}</option>
                  {communes.map((c) => <option key={c.id_commune} value={c.id_commune}>{nomLieu(c.nom, c.commune_name_ascii)}</option>)}
                </select>
              </div>
            </Champ>
            <div className="grid gap-4 sm:grid-cols-2">
              <Champ code="VILL"><Input value={f.village || ''} onChange={(e) => set('village', e.target.value)} aria-label={nomChamp('VILL', lang)} /></Champ>
              <Champ code="ADRS"><Input value={f.adresse || ''} onChange={(e) => set('adresse', e.target.value)} aria-label={nomChamp('ADRS', lang)} /></Champ>
            </div>
            <Champ code="COOR" aide={t('patrimoineVivant.form.aideCoor', 'Latitude et longitude en degrés décimaux (ex. 32.898611 et 0.539444). Facultatif si un lieu est relié.')}>
              <div className="grid gap-2 sm:grid-cols-2">
                <Input inputMode="decimal" placeholder={t('patrimoineVivant.form.latitude', 'Latitude')} value={f.latitude ?? ''} onChange={(e) => set('latitude', e.target.value)} aria-label={t('patrimoineVivant.form.latitude', 'Latitude')} />
                <Input inputMode="decimal" placeholder={t('patrimoineVivant.form.longitude', 'Longitude')} value={f.longitude ?? ''} onChange={(e) => set('longitude', e.target.value)} aria-label={t('patrimoineVivant.form.longitude', 'Longitude')} />
              </div>
            </Champ>
            {n2 && <Champ code="ZONE"><Multilingue valeur={f.zones} onChange={(v) => set('zones', v)} label={nomChamp('ZONE', lang)} /></Champ>}
          </CardContent>
        </Card>


        {/* 4. Mesures juridiques */}
        <Card>
          <CardHeader><CardTitle>4. {t('patrimoineVivant.form.r4', 'Mesures juridiques')}</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <Champ code="BDDN" requis>
              <label className="flex min-h-[44px] items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4" checked={!!f.inscription_nationale} onChange={(e) => set('inscription_nationale', e.target.checked)} />
                {t('patrimoineVivant.form.inscritNational', 'Inscrit dans la banque de données nationale')}
              </label>
              {f.inscription_nationale && <Input type="number" min={1900} max={2100} placeholder={t('patrimoineVivant.form.annee', 'Année')} value={f.annee_nationale ?? ''} onChange={(e) => set('annee_nationale', e.target.value ? Number(e.target.value) : null)} aria-label={t('patrimoineVivant.form.annee', 'Année')} />}
            </Champ>
            {n2 && (
              <Champ code="UNES" requis>
                <Choix liste={ref.inscriptions_unesco} valeur={f.unesco} onChange={(v) => set('unesco', v)} label={nomChamp('UNES', lang)} />
                {f.unesco !== 'non' && <Input className="mt-2" type="number" min={1900} max={2100} placeholder={t('patrimoineVivant.form.annee', 'Année')} value={f.annee_unesco ?? ''} onChange={(e) => set('annee_unesco', e.target.value ? Number(e.target.value) : null)} aria-label={t('patrimoineVivant.form.annee', 'Année')} />}
              </Champ>
            )}
            {n2 && <Champ code="DETEN" aide={t('patrimoineVivant.form.prive', 'Jamais affiché sur le site.')}><Textarea value={f.detenteurs || ''} onChange={(e) => set('detenteurs', e.target.value)} aria-label={nomChamp('DETEN', lang)} /></Champ>}
          </CardContent>
        </Card>

        {/* 5. Identification */}
        <Card>
          <CardHeader><CardTitle>5. {t('patrimoineVivant.form.r5', 'Identification')}</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <Champ code="DESC" requis aide={t('patrimoineVivant.form.aideDesc', 'Neutre et objective : participants, outils et costumes, lieux, déroulement, fréquence. 3 000 caractères au plus.')}>
              <Multilingue valeur={f.description} onChange={(v) => set('description', v)} lignes={8} label={nomChamp('DESC', lang)} />
            </Champ>
            <Champ code="" cle="PERI" aide={t('patrimoineVivant.form.aidePeri', 'Ex. chaque automne après les récoltes ; pendant le Mawlid ; lors des mariages.')}>
              <Multilingue valeur={f.periode} onChange={(v) => set('periode', v)} lignes={1} label={nomChamp('PERI', lang)} />
            </Champ>
            <Champ code="HIST" requis aide={t('patrimoineVivant.form.aideHist', 'Récit historique ou documenté, avec sa référence entre parenthèses.')}>
              <Multilingue valeur={f.histoire} onChange={(v) => set('histoire', v)} lignes={4} label={nomChamp('HIST', lang)} />
            </Champ>
            <Champ code="HIST" cle="MYTH"><Multilingue valeur={f.recits} onChange={(v) => set('recits', v)} lignes={4} label={nomChamp('MYTH', lang)} /></Champ>
            {n2 && (
              <Champ code="LANG" requis aide={t('patrimoineVivant.form.aideLang', 'Chaque variante du tamazight est une langue à part.')}>
                <Cases liste={ref.langues} valeur={f.langues} onChange={(v) => set('langues', v)} />
              </Champ>
            )}
            {n2 && <Champ code="TRANS" requis><Multilingue valeur={f.transmission} onChange={(v) => set('transmission', v)} label={nomChamp('TRANS', lang)} /></Champ>}
            {n2 && <Champ code="RITE" aide={t('patrimoineVivant.form.aideRite', 'Pratique réservée aux femmes, aspect secret ou sacré… Ce qui ne doit pas être montré ne s’écrit pas ici.')}><Multilingue valeur={f.acces_coutumier} onChange={(v) => set('acces_coutumier', v)} label={nomChamp('RITE', lang)} /></Champ>}
          </CardContent>
        </Card>

        {/* 6. Personnes et organisations */}
        <Card>
          <CardHeader><CardTitle>6. {t('patrimoineVivant.form.r6', 'Personnes et organisations associées')}</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <Champ code="GROUP" requis><Multilingue valeur={f.communautes} onChange={(v) => set('communautes', v)} label={nomChamp('GROUP', lang)} /></Champ>
            {n2 && <Champ code="PRAT" aide="NOM Prénom (qualité) ; …"><Textarea value={f.praticiens || ''} onChange={(e) => set('praticiens', e.target.value)} aria-label={nomChamp('PRAT', lang)} /></Champ>}
            {n2 && <Champ code="ASSO"><Textarea value={f.associations || ''} onChange={(e) => set('associations', e.target.value)} aria-label={nomChamp('ASSO', lang)} /></Champ>}
          </CardContent>
        </Card>

        {/* 7. Viabilité */}
        <Card>
          <CardHeader><CardTitle>7. {t('patrimoineVivant.form.r7', 'Viabilité et sauvegarde')}</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <Champ code="ETAT" requis><Choix liste={ref.etats} valeur={f.etat} onChange={(v) => set('etat', v || null)} vide="—" label={nomChamp('ETAT', lang)} /></Champ>
            {n2 && <>
              <Champ code="CHANG"><Multilingue valeur={f.changements} onChange={(v) => set('changements', v)} label={nomChamp('CHANG', lang)} /></Champ>
              <Champ code="MENP" requis><Cases liste={ref.menaces_pratique} valeur={f.menaces_pratique} onChange={(v) => set('menaces_pratique', v)} /></Champ>
              <Champ code="MENV" requis><Cases liste={ref.menaces_transmission} valeur={f.menaces_transmission} onChange={(v) => set('menaces_transmission', v)} /></Champ>
              <Champ code="" cle="MENP" aide={t('patrimoineVivant.form.aidePrecisions', 'Précisions sur les menaces')}><Multilingue valeur={f.menaces_precisions} onChange={(v) => set('menaces_precisions', v)} label={t('patrimoineVivant.form.aidePrecisions', 'Précisions sur les menaces')} /></Champ>
              <Champ code="SAUV" requis><Multilingue valeur={f.sauvegarde} onChange={(v) => set('sauvegarde', v)} lignes={5} label={nomChamp('SAUV', lang)} /></Champ>
            </>}
          </CardContent>
        </Card>

        {/* 8. Importance */}
        {n2 && (
          <Card>
            <CardHeader><CardTitle>8. {t('patrimoineVivant.form.r8', 'Signification et importance culturelle')}</CardTitle></CardHeader>
            <CardContent className="space-y-5">
              <Champ code="JIMP" requis><Cases liste={ref.importances} valeur={f.importances} onChange={(v) => set('importances', v)} /></Champ>
              <Multilingue valeur={f.importance_precisions} onChange={(v) => set('importance_precisions', v)} label={nomChamp('JIMP', lang)} />
            </CardContent>
          </Card>
        )}

        {/* 9. Documentation */}
        <Card>
          <CardHeader><CardTitle>9. {t('patrimoineVivant.form.r9', 'Documentation et collecte des données')}</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <Champ code="BIBLIO" requis aide={t('patrimoineVivant.form.aideBiblio', 'Source orale : NOM Prénom, qualité (source orale). Livre : NOM Prénom, Titre, Lieu, Éditeur, année.')}>
              <div className="space-y-2">
                {(f.sources || []).map((s: Source, i) => (
                  <div key={i} className="grid gap-2 rounded-md border p-2 sm:grid-cols-[170px_1fr_auto]">
                    <Choix liste={ref.types_sources} valeur={s.type} onChange={(v) => majListe<Source>('sources', i, { type: v })} label={t('patrimoineVivant.form.typeSource', 'Type de source')} />
                    <div className="space-y-2">
                      <Textarea rows={2} value={s.texte} onChange={(e) => majListe<Source>('sources', i, { texte: e.target.value })} aria-label={nomChamp('BIBLIO', lang)} />
                      <Input placeholder="https://…" value={s.url || ''} onChange={(e) => majListe<Source>('sources', i, { url: e.target.value })} aria-label={t('patrimoineVivant.form.lienSource', 'Adresse du lien de la source')} />
                    </div>
                    <Button type="button" size="icon" variant="ghost" aria-label={t('patrimoineVivant.form.retirerLigne', 'Retirer la ligne {{n}}', { n: i + 1 })} onClick={() => retirerDe('sources', i)}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
                  </div>
                ))}
                <Button type="button" variant="outline" onClick={() => set('sources', [...(f.sources || []), { type: 'orale', texte: '' }])}><Plus className="me-1 h-4 w-4" />{t('patrimoineVivant.form.ajouterSource', 'Ajouter une source')}</Button>
              </div>
            </Champ>
            <Champ code="PARCO" requis><Cases liste={ref.participations} valeur={f.participation} onChange={(v) => set('participation', v)} /></Champ>
            <Champ code="CONCO" requis aide={t('patrimoineVivant.form.aideConco', 'Obligatoire pour publier. Nom de la personne ou du groupe qui a donné son accord (jamais affiché).')}>
              <div className="grid gap-2 sm:grid-cols-2">
                <Choix liste={ref.consentements} valeur={f.consentement} onChange={(v) => set('consentement', v || null)} vide="—" label={nomChamp('CONCO', lang)} />
                <Input value={f.consentement_de || ''} onChange={(e) => set('consentement_de', e.target.value)} aria-label={t('patrimoineVivant.form.consentementDe', 'Donné par')} placeholder={t('patrimoineVivant.form.consentementDe', 'Donné par')} />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {f.consentement_document_url && <a href={f.consentement_document_url} target="_blank" rel="noopener noreferrer" className="text-sm underline">{t('patrimoineVivant.form.attestation', 'Attestation')}</a>}
                <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border px-3 text-sm">
                  <Upload className="h-4 w-4" aria-hidden="true" />{t('patrimoineVivant.form.envoyerAttestation', 'Envoyer l’attestation (PDF)')}
                  <input type="file" accept="application/pdf,image/*" className="sr-only" onChange={async (e) => { const fi = e.target.files?.[0]; if (fi) { const u = await envoyerFichier(fi, 'document'); if (u) set('consentement_document_url', u); } }} />
                </label>
              </div>
            </Champ>
            <Champ code="RESTR" requis aide={t('patrimoineVivant.form.aideRestr', 'Seule « Aucune restriction » permet la publication sur le site.')}>
              <Choix liste={ref.restrictions} valeur={f.restriction} onChange={(v) => set('restriction', v)} label={nomChamp('RESTR', lang)} />
            </Champ>
            {n2 && (
              <Champ code="DOC">
                <div className="space-y-2">
                  {(f.documents_figures || []).map((d: DocumentFigure, i) => (
                    <div key={i} className="grid gap-2 rounded-md border p-2 sm:grid-cols-[80px_1fr_auto]">
                      <img src={d.url} alt="" className="h-20 w-20 rounded object-cover" />
                      <div className="space-y-2">
                        <Input placeholder={t('patrimoineVivant.form.legende', 'Légende')} value={d.legende || ''} onChange={(e) => majListe<DocumentFigure>('documents_figures', i, { legende: e.target.value })} aria-label={t('patrimoineVivant.form.legende', 'Légende')} />
                        <Input placeholder={t('patrimoineVivant.form.conservation', 'Lieu de conservation (© institution, fonds, cote)')} value={d.source || ''} onChange={(e) => majListe<DocumentFigure>('documents_figures', i, { source: e.target.value })} aria-label={t('patrimoineVivant.form.conservation', 'Lieu de conservation (© institution, fonds, cote)')} />
                      </div>
                      <Button type="button" size="icon" variant="ghost" aria-label={t('patrimoineVivant.form.retirerLigne', 'Retirer la ligne {{n}}', { n: i + 1 })} onClick={() => retirerDe('documents_figures', i)}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
                    </div>
                  ))}
                  <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border px-3 text-sm">
                    <Upload className="h-4 w-4" aria-hidden="true" />{t('patrimoineVivant.form.ajouterDocument', 'Ajouter un document ancien')}
                    <input type="file" accept="image/*" className="sr-only" onChange={async (e) => { const fi = e.target.files?.[0]; if (fi) { const u = await envoyerFichier(fi, 'image'); if (u) set('documents_figures', [...(f.documents_figures || []), { url: u }]); } }} />
                  </label>
                </div>
              </Champ>
            )}
            {n2 && <Champ code="PERES" aide={t('patrimoineVivant.form.prive', 'Jamais affiché sur le site.')}><Textarea value={f.personnes_ressources || ''} onChange={(e) => set('personnes_ressources', e.target.value)} aria-label={nomChamp('PERES', lang)} /></Champ>}
          </CardContent>
        </Card>

        {/* 10. Photos et audiovisuel */}
        <Card>
          <CardHeader><CardTitle>10. {t('patrimoineVivant.form.r10', 'Photographies et documents audiovisuels')}</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <Champ code="PHOT" requis aide={t('patrimoineVivant.form.aidePhot', 'Légende, auteur et date pour chaque photo. Seulement des photos dont vous avez le droit.')}>
              <div className="space-y-2">
                {(f.photos || []).map((p: Photo, i) => (
                  <div key={p.url} className="grid gap-2 rounded-md border p-2 sm:grid-cols-[80px_1fr_auto]">
                    <img src={p.url} alt="" className="h-20 w-20 rounded object-cover" />
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input placeholder={t('patrimoineVivant.form.legende', 'Légende')} value={p.legende || ''} onChange={(e) => majListe<Photo>('photos', i, { legende: e.target.value })} aria-label={t('patrimoineVivant.form.legende', 'Légende')} />
                      <Input placeholder={t('patrimoineVivant.form.auteur', 'Auteur (NOM Prénom)')} value={p.auteur || ''} onChange={(e) => majListe<Photo>('photos', i, { auteur: e.target.value })} aria-label={t('patrimoineVivant.form.auteur', 'Auteur (NOM Prénom)')} />
                      <Input type="date" value={p.date || ''} onChange={(e) => majListe<Photo>('photos', i, { date: e.target.value })} aria-label={t('patrimoineVivant.form.datePrise', 'Date de prise de vue')} />
                      <Input placeholder={t('patrimoineVivant.form.licence', 'Licence (ex. CC BY-SA 4.0)')} value={p.licence || ''} onChange={(e) => majListe<Photo>('photos', i, { licence: e.target.value })} aria-label={t('patrimoineVivant.form.licence', 'Licence (ex. CC BY-SA 4.0)')} />
                    </div>
                    <Button type="button" size="icon" variant="ghost" aria-label={t('patrimoineVivant.form.retirerLigne', 'Retirer la ligne {{n}}', { n: i + 1 })} onClick={() => retirerDe('photos', i)}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
                  </div>
                ))}
                {(f.photos || []).length < 13 && (
                  <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border px-3 text-sm">
                    <Upload className="h-4 w-4" aria-hidden="true" />{t('patrimoineVivant.form.ajouterPhoto', 'Ajouter une photo')}
                    <input type="file" accept="image/*" className="sr-only" onChange={async (e) => { const fi = e.target.files?.[0]; if (fi) { const u = await envoyerFichier(fi, 'image'); if (u) set('photos', [...(f.photos || []), { url: u }]); } }} />
                  </label>
                )}
              </div>
            </Champ>
            {n2 && (
              <Champ code="AUDIO" aide={t('patrimoineVivant.form.aideAudio', 'Indiquez la langue exacte : chaque variante du tamazight à part, avec le parler précis (ex. chaoui de Ghoufi). Une voix n’est publiée qu’avec l’accord de la personne enregistrée.')}>
                <div className="space-y-2">
                  {(f.audiovisuels || []).map((a: Audiovisuel, i) => (
                    <div key={a.url} className="space-y-2 rounded-md border p-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm">{a.type.toUpperCase()} — {a.url}</span>
                        <Button type="button" size="icon" variant="ghost" aria-label={t('patrimoineVivant.form.retirerLigne', 'Retirer la ligne {{n}}', { n: i + 1 })} onClick={() => retirerDe('audiovisuels', i)}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <Input placeholder={t('patrimoineVivant.form.titreDoc', 'Titre')} value={a.titre || ''} onChange={(e) => majListe<Audiovisuel>('audiovisuels', i, { titre: e.target.value })} aria-label={t('patrimoineVivant.form.titreDoc', 'Titre')} />
                        <Choix liste={ref.langues} valeur={a.langue} onChange={(v) => majListe<Audiovisuel>('audiovisuels', i, { langue: v || null })} vide={nomChamp('LANG', lang)} label={nomChamp('LANG', lang)} />
                        <Input placeholder={t('patrimoineVivant.form.parler', 'Parler précis (ex. chaoui de Ghoufi)')} value={a.precision || ''} onChange={(e) => majListe<Audiovisuel>('audiovisuels', i, { precision: e.target.value })} aria-label={t('patrimoineVivant.form.parler', 'Parler précis (ex. chaoui de Ghoufi)')} />
                        <Input placeholder={t('patrimoineVivant.form.auteur', 'Auteur (NOM Prénom)')} value={a.auteur || ''} onChange={(e) => majListe<Audiovisuel>('audiovisuels', i, { auteur: e.target.value })} aria-label={t('patrimoineVivant.form.auteur', 'Auteur (NOM Prénom)')} />
                        <Input type="number" placeholder={t('patrimoineVivant.form.annee', 'Année')} value={a.annee ?? ''} onChange={(e) => majListe<Audiovisuel>('audiovisuels', i, { annee: e.target.value ? Number(e.target.value) : null })} aria-label={t('patrimoineVivant.form.annee', 'Année')} />
                        <label className="flex min-h-[44px] items-center gap-2 text-sm">
                          <input type="checkbox" className="h-4 w-4" checked={!!a.accord} onChange={(e) => majListe<Audiovisuel>('audiovisuels', i, { accord: e.target.checked })} />
                          {t('patrimoineVivant.form.accordVoix', 'La personne enregistrée accepte la publication')}
                        </label>
                      </div>
                    </div>
                  ))}
                  <div className="flex flex-wrap gap-2">
                    {(['audio', 'video'] as const).map((sorte) => (
                      <label key={sorte} className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border px-3 text-sm">
                        <Upload className="h-4 w-4" aria-hidden="true" />{sorte === 'audio' ? t('patrimoineVivant.form.ajouterAudio', 'Ajouter un audio') : t('patrimoineVivant.form.ajouterVideo', 'Ajouter une vidéo')}
                        <input type="file" accept={sorte === 'audio' ? 'audio/*' : 'video/*'} className="sr-only" onChange={async (e) => { const fi = e.target.files?.[0]; if (fi) { const u = await envoyerFichier(fi, sorte); if (u) set('audiovisuels', [...(f.audiovisuels || []), { type: sorte, url: u, accord: false }]); } }} />
                      </label>
                    ))}
                  </div>
                </div>
              </Champ>
            )}
          </CardContent>
        </Card>

        {/* 11. Gestion */}
        <Card>
          <CardHeader><CardTitle>11. {t('patrimoineVivant.form.r11', 'Gestion de la fiche')}</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <Champ code="NGEST"><Input value={f.numero_gestionnaire || ''} onChange={(e) => set('numero_gestionnaire', e.target.value)} aria-label={nomChamp('NGEST', lang)} /></Champ>
            <Champ code="OBS" aide={t('patrimoineVivant.form.prive', 'Jamais affiché sur le site.')}><Textarea value={f.observations || ''} onChange={(e) => set('observations', e.target.value)} aria-label={nomChamp('OBS', lang)} /></Champ>
          </CardContent>
        </Card>

        <div className="sticky bottom-0 z-10 flex flex-wrap gap-2 border-t bg-background py-3">
          <Button type="button" onClick={enregistrer} disabled={envoi}>{envoi && <Loader2 className="me-1 h-4 w-4 animate-spin" aria-hidden="true" />}{t('common.save', 'Enregistrer')}</Button>
          {idNum && (
            <>
              {f.statut === 'brouillon' && <Button type="button" variant="outline" disabled={envoi} onClick={() => changerStatut('a_valider')}>{t('patrimoineVivant.form.envoyerValidation', 'Envoyer à la validation')}</Button>}
              {(f.statut === 'a_valider' || f.statut === 'brouillon') && (
                <span className="flex gap-2">
                  <Input className="w-56" placeholder={t('patrimoineVivant.form.institution', 'Institution (ex. DCW Adrar)')} value={institution} onChange={(e) => setInstitution(e.target.value)} aria-label={t('patrimoineVivant.form.institution', 'Institution (ex. DCW Adrar)')} />
                  <Button type="button" variant="outline" disabled={envoi} onClick={() => changerStatut('pre_valide')}>{t('patrimoineVivant.form.preValider', 'Pré-valider')}</Button>
                </span>
              )}
              {f.statut !== 'publie' && <Button type="button" variant="secondary" disabled={envoi} onClick={() => changerStatut('publie')}>{t('patrimoineVivant.form.publier', 'Publier')}</Button>}
              {f.statut === 'publie' && <Button type="button" variant="outline" disabled={envoi} onClick={() => changerStatut('archive')}>{t('patrimoineVivant.form.archiver', 'Archiver')}</Button>}
              <Button asChild type="button" variant="outline"><Link to={`/admin/patrimoine-vivant/${idNum}/fiche`}>{t('patrimoineVivant.fiche.ministere', 'Fiche du ministère')}</Link></Button>
              <Button type="button" variant="ghost" className="text-destructive" onClick={supprimer}>{t('common.delete', 'Supprimer')}</Button>
            </>
          )}
        </div>
      </main>
      {fenetreConfirmation}
      <Footer />
    </div>
  );
};

export default PatrimoineVivantForm;
