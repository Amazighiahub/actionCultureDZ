/**
 * Fiche publique d'une pratique du patrimoine vivant (/patrimoine-vivant/:id), 2026-12-04.
 * Rubriques dans l'ordre du Système descriptif du ministère ; les champs privés (personnes ressources,
 * observations, consentement, détenteurs) ne sont jamais envoyés par le serveur au public.
 */
import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, CalendarDays, FileText, MapPin, Pencil, Users, Volume2 } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import SEOHead, { SITE_URL, buildBreadcrumbJsonLd } from '@/components/SEOHead';
import TexteLocalise from '@/components/shared/TexteLocalise';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { LoadingSkeleton } from '@/components/shared';
import { getAssetUrl } from '@/helpers/assetUrl';
import { getLocalizedText } from '@/utils/getLocalizedText';
import { usePermissions } from '@/hooks/usePermissions';
import { useReferentielPV } from '@/hooks/usePatrimoineVivant';
import { COULEUR_ETAT, lib, libTerme, nomChamp, patrimoineVivantService, type LienContenu } from '@/services/patrimoineVivant.service';

const Bloc: React.FC<{ titre: string; children: React.ReactNode }> = ({ titre, children }) => (
  <section className="space-y-2">
    <h2 className="font-serif text-xl font-semibold">{titre}</h2>
    <div className="whitespace-pre-line leading-relaxed text-foreground/90">{children}</div>
  </section>
);

/** Nom du site d'une adresse (texte d'un lien au lieu de l'adresse entière ou de « lien ») */
const nomSite = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };

const PatrimoineVivantDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const idNum = parseInt(id || '', 10);
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { isAdmin } = usePermissions();
  const { ref, index } = useReferentielPV();
  const { data: f, isLoading, isError } = useQuery({
    queryKey: ['patrimoine-vivant', 'fiche', idNum],
    enabled: Number.isInteger(idNum) && idNum > 0,
    queryFn: async () => {
      const r = await patrimoineVivantService.fiche(idNum);
      if (!r.success || !r.data) throw new Error(r.error || 'fiche');
      return r.data;
    },
  });
  const tx = (v: unknown) => getLocalizedText(v as never, lang);
  // « : » précédé d'une espace en français seulement (avant : « practitioners : » en anglais)
  const dp = lang.startsWith('fr') ? ' :' : ':';
  // Communes, daïras et wilayas en arabe sur le site arabe (avant : toujours en lettres latines)
  const geo = (o?: { nom?: string | null; nom_latin?: string | null } | null) => (lang.startsWith('ar') && o?.nom) || o?.nom_latin || o?.nom || '';

  // Titre de l'onglet pendant le chargement (avant : celui de la page précédente, audit V14 G3)
  if (isLoading) return <div className="min-h-screen bg-background"><SEOHead title={t('patrimoineVivant.page.titre', 'Patrimoine vivant d’Algérie')} noindex /><Header /><main className="container py-8"><LoadingSkeleton /></main><Footer /></div>;
  if (isError || !f) {
    return (
      <div className="min-h-screen bg-background">
        <SEOHead title={t('patrimoineVivant.fiche.introuvableTitre', 'Fiche introuvable')} noindex />
        <Header />
        <main className="container py-16 text-center">
          <p className="mb-4">{t('patrimoineVivant.fiche.introuvable', 'Cette fiche n’existe pas ou n’est pas publiée.')}</p>
          <Button asChild variant="outline"><Link to="/patrimoine-vivant">{t('patrimoineVivant.ici.tout', 'Tout le patrimoine vivant')}</Link></Button>
        </main>
        <Footer />
      </div>
    );
  }

  const liens = (type: LienContenu['type']) => f.liens.filter((l) => l.type === type);
  const photos = f.photos || [];
  const lieuxGeo = [
    ...f.wilayas_detail.map((w) => `${String(w.code).padStart(2, '0')} ${lang.startsWith('ar') ? w.nom : w.nom_latin}`),
  ];
  // Virgule arabe sur le site arabe pour toutes les listes, comme pour les communes (audit V14 G3)
  const virgule = lang.startsWith('ar') ? '، ' : ', ';
  const communes = f.communes_detail.map((c) => [geo(c), geo(c.daira), geo(c.wilaya)].filter(Boolean).join(virgule));
  const menacesP = (f.menaces_pratique || []).filter((m) => m !== 'aucune');
  const menacesT = (f.menaces_transmission || []).filter((m) => m !== 'aucune');
  const listeLiens = (items: LienContenu[]) => (
    <ul className="space-y-1">
      {items.map((l) => (
        <li key={`${l.type}-${l.id}`}><Link to={l.url} className="underline">{tx(l.nom)}</Link>{l.role ? <span className="text-muted-foreground"> — {l.role}</span> : null}</li>
      ))}
    </ul>
  );

  return (
    <div className="min-h-screen bg-background">
      {/* Adresse canonique = celle du plan du site (/patrimoine-vivant/12-ahellil) : /12 ou /12-autre-chose ne
          se déclarent plus canoniques ; fil d'Ariane pour Google (audit V14 G1) */}
      <SEOHead
        title={tx(f.nom)} description={tx(f.description).slice(0, 160)} type="article" image={photos[0]?.url}
        url={`${SITE_URL}${f.url}`}
        jsonLd={buildBreadcrumbJsonLd([
          { name: t('nav.home', 'Accueil'), url: '/' },
          { name: t('patrimoineVivant.page.titre', 'Patrimoine vivant d’Algérie'), url: '/patrimoine-vivant' },
          { name: tx(f.nom), url: f.url },
        ])}
      />
      <Header />
      <main className="container max-w-5xl py-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Link to="/patrimoine-vivant" className="inline-flex items-center gap-1 text-sm underline">
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />{t('patrimoineVivant.ici.tout', 'Tout le patrimoine vivant')}
          </Link>
          {isAdmin && (
            <div className="flex gap-2">
              <Button asChild size="sm" variant="outline"><Link to={`/admin/patrimoine-vivant/modifier/${f.id_element}`}><Pencil className="me-1 h-4 w-4" aria-hidden="true" />{t('common.edit', 'Modifier')}</Link></Button>
              <Button asChild size="sm" variant="outline"><Link to={`/admin/patrimoine-vivant/${f.id_element}/fiche`}><FileText className="me-1 h-4 w-4" aria-hidden="true" />{t('patrimoineVivant.fiche.ministere', 'Fiche du ministère')}</Link></Button>
            </div>
          )}
        </div>

        <header className="mb-6 space-y-3">
          <TexteLocalise as="h1" valeur={f.nom} className="font-serif text-4xl font-bold" />
          {!!f.autres_noms?.length && <p className="text-muted-foreground">{t('patrimoineVivant.fiche.aussiAppele', 'Aussi appelé :')} {f.autres_noms.join(virgule)}</p>}
          <div className="flex flex-wrap gap-2">
            {f.etat && <span className={`rounded-full px-3 py-1 text-sm font-medium ${COULEUR_ETAT[f.etat] || ''}`}>{lib(ref?.etats, f.etat, lang)}</span>}
            {(f.typologie || []).map((c) => <Badge key={c} variant="secondary">{libTerme(index, c, lang)}</Badge>)}
            {f.unesco !== 'non' && <Badge>{`UNESCO — ${lib(ref?.inscriptions_unesco, f.unesco, lang)}${f.annee_unesco ? ` (${f.annee_unesco})` : ''}`}</Badge>}
            {f.inscription_nationale && <Badge variant="outline">{`${nomChamp('BDDN', lang)}${f.annee_nationale ? ` (${f.annee_nationale})` : ''}`}</Badge>}
          </div>
        </header>

        {photos.length > 0 && (
          <div className="mb-8 grid gap-3 sm:grid-cols-3">
            {photos.slice(0, 6).map((p, i) => (
              <figure key={p.url} className={i === 0 ? 'sm:col-span-2 sm:row-span-2' : ''}>
                <img src={getAssetUrl(p.url, { width: i === 0 ? 1200 : 480 })} alt={p.legende || t('patrimoineVivant.fiche.photoN', '{{nom}} — photo {{n}}', { nom: tx(f.nom), n: i + 1 })} loading={i === 0 ? 'eager' : 'lazy'} className="h-full w-full rounded-lg object-cover" />
                {(p.legende || p.auteur) && <figcaption className="mt-1 text-xs text-muted-foreground">{[p.legende, p.auteur ? `© ${p.auteur}` : '', p.licence].filter(Boolean).join(' · ')}</figcaption>}
              </figure>
            ))}
          </div>
        )}

        <div className="grid gap-8 lg:grid-cols-3">
          <div className="space-y-8 lg:col-span-2">
            {f.description && <Bloc titre={nomChamp('DESC', lang)}><TexteLocalise valeur={f.description} /></Bloc>}
            {f.periode && <Bloc titre={nomChamp('PERI', lang)}><TexteLocalise valeur={f.periode} /></Bloc>}
            {f.histoire && <Bloc titre={nomChamp('HIST', lang)}><TexteLocalise valeur={f.histoire} /></Bloc>}
            {f.recits && <Bloc titre={nomChamp('MYTH', lang)}><TexteLocalise valeur={f.recits} /></Bloc>}
            {(f.communautes || f.praticiens || f.associations) && (
              <Bloc titre={nomChamp('GROUP', lang)}>
                <TexteLocalise as="p" valeur={f.communautes} />
                {f.praticiens && <p className="mt-2"><strong>{nomChamp('PRAT', lang)}{dp}</strong> {f.praticiens}</p>}
                {f.associations && <p className="mt-2"><strong>{nomChamp('ASSO', lang)}{dp}</strong> {f.associations}</p>}
              </Bloc>
            )}
            {f.transmission && <Bloc titre={nomChamp('TRANS', lang)}><TexteLocalise valeur={f.transmission} /></Bloc>}
            {f.acces_coutumier && <Bloc titre={nomChamp('RITE', lang)}><TexteLocalise valeur={f.acces_coutumier} /></Bloc>}
            {(f.changements || menacesP.length || menacesT.length || f.menaces_precisions || f.sauvegarde) && (
              <Bloc titre={t('patrimoineVivant.fiche.viabilite', 'Viabilité et sauvegarde')}>
                {f.changements && <p><strong>{nomChamp('CHANG', lang)}{dp}</strong> <TexteLocalise valeur={f.changements} /></p>}
                {menacesP.length > 0 && <p className="mt-2"><strong>{nomChamp('MENP', lang)}{dp}</strong> {menacesP.map((m) => lib(ref?.menaces_pratique, m, lang)).join(virgule)}</p>}
                {menacesT.length > 0 && <p className="mt-2"><strong>{nomChamp('MENV', lang)}{dp}</strong> {menacesT.map((m) => lib(ref?.menaces_transmission, m, lang)).join(virgule)}</p>}
                {f.menaces_precisions && <TexteLocalise as="p" className="mt-2" valeur={f.menaces_precisions} />}
                {f.sauvegarde && <p className="mt-2"><strong>{nomChamp('SAUV', lang)}{dp}</strong> <TexteLocalise valeur={f.sauvegarde} /></p>}
              </Bloc>
            )}
            {!!f.importances?.length && (
              <Bloc titre={nomChamp('JIMP', lang)}>
                <div className="flex flex-wrap gap-2">{f.importances.map((c) => <Badge key={c} variant="outline">{lib(ref?.importances, c, lang)}</Badge>)}</div>
                {f.importance_precisions && <TexteLocalise as="p" className="mt-2" valeur={f.importance_precisions} />}
              </Bloc>
            )}
            {!!f.audiovisuels?.length && (
              <Bloc titre={nomChamp('AUDIO', lang)}>
                <ul className="space-y-4">
                  {f.audiovisuels.map((a) => (
                    <li key={a.url} className="space-y-1">
                      <p className="flex items-center gap-2 font-medium"><Volume2 className="h-4 w-4" aria-hidden="true" />{a.titre || nomChamp('AUDIO', lang)}</p>
                      <p className="text-sm text-muted-foreground">{[a.langue ? lib(ref?.langues, a.langue, lang) : '', a.precision, a.auteur, a.annee].filter(Boolean).join(' · ')}</p>
                      {a.type === 'audio' ? <audio controls preload="none" src={a.url} className="w-full" />
                        : a.type === 'video' ? <video controls preload="none" src={a.url} className="w-full rounded-lg" />
                          : <a href={a.url} target="_blank" rel="noopener noreferrer" className="break-all underline">{a.titre || nomSite(a.url)} <span className="sr-only">{t('common.nouvelOnglet', '(nouvel onglet)')}</span></a>}
                    </li>
                  ))}
                </ul>
              </Bloc>
            )}
            {!!f.sources?.length && (
              <Bloc titre={nomChamp('BIBLIO', lang)}>
                <ul className="list-disc space-y-1 ps-5 text-sm">
                  {f.sources.map((s, i) => <li key={i}>{s.texte}{s.url && <> — <a href={s.url} target="_blank" rel="noopener noreferrer" className="break-all underline">{nomSite(s.url)} <span className="sr-only">{t('common.nouvelOnglet', '(nouvel onglet)')}</span></a></>}</li>)}
                </ul>
              </Bloc>
            )}
          </div>

          <aside className="space-y-4">
            <Card>
              <CardHeader><CardTitle as="h2" className="flex items-center gap-2 text-lg"><MapPin className="h-5 w-5 text-primary" aria-hidden="true" />{t('patrimoineVivant.fiche.ouVit', 'Où la pratique vit')}</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-sm">
                {lieuxGeo.length > 0 && <p><strong>{nomChamp('WIL', lang)}{dp}</strong> {lieuxGeo.join(virgule)}</p>}
                {communes.length > 0 && <p><strong>{nomChamp('COM', lang)}{dp}</strong> {communes.join(' ; ')}</p>}
                {f.village && <p><strong>{nomChamp('VILL', lang)}{dp}</strong> {f.village}</p>}
                {f.zones && <p><strong>{nomChamp('ZONE', lang)}{dp}</strong> <TexteLocalise valeur={f.zones} /></p>}
                {liens('lieu').length > 0 && listeLiens(liens('lieu'))}
                {f.latitude && f.longitude && (
                  <a className="underline" target="_blank" rel="noopener noreferrer" href={`https://www.openstreetmap.org/?mlat=${f.latitude}&mlon=${f.longitude}#map=13/${f.latitude}/${f.longitude}`}>
                    {t('patrimoineVivant.fiche.carte', 'Voir sur la carte')}
                  </a>
                )}
              </CardContent>
            </Card>
            {!!f.langues?.length && (
              <Card>
                <CardHeader><CardTitle as="h2" className="text-lg">{nomChamp('LANG', lang)}</CardTitle></CardHeader>
                <CardContent className="flex flex-wrap gap-2">{f.langues.map((c) => <Badge key={c} variant="secondary">{lib(ref?.langues, c, lang)}</Badge>)}</CardContent>
              </Card>
            )}
            {!!f.domaines?.length && (
              <Card>
                <CardHeader><CardTitle as="h2" className="text-lg">{nomChamp('DOM', lang)}</CardTitle></CardHeader>
                <CardContent><ul className="list-disc space-y-1 ps-5 text-sm">{f.domaines.map((c) => <li key={c}>{lib(ref?.domaines, c, lang)}</li>)}</ul></CardContent>
              </Card>
            )}
            {(liens('evenement').length > 0) && (
              <Card>
                <CardHeader><CardTitle as="h2" className="flex items-center gap-2 text-lg"><CalendarDays className="h-5 w-5 text-primary" aria-hidden="true" />{t('patrimoineVivant.fiche.evenements', 'Événements')}</CardTitle></CardHeader>
                <CardContent className="text-sm">{listeLiens(liens('evenement'))}</CardContent>
              </Card>
            )}
            {(liens('oeuvre').length > 0) && (
              <Card>
                <CardHeader><CardTitle as="h2" className="text-lg">{t('patrimoineVivant.fiche.oeuvres', 'Œuvres et objets liés')}</CardTitle></CardHeader>
                <CardContent className="text-sm">{listeLiens(liens('oeuvre'))}</CardContent>
              </Card>
            )}
            {(f.parent || f.parties.length > 0 || liens('element').length > 0) && (
              <Card>
                <CardHeader><CardTitle as="h2" className="flex items-center gap-2 text-lg"><Users className="h-5 w-5 text-primary" aria-hidden="true" />{t('patrimoineVivant.fiche.associes', 'Pratiques liées')}</CardTitle></CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {f.parent && <p>{t('patrimoineVivant.fiche.faitPartie', 'Fait partie de :')} <Link to={f.parent.url} className="underline">{tx(f.parent.nom)}</Link></p>}
                  {f.parties.length > 0 && <ul className="space-y-1">{f.parties.map((p) => <li key={p.id}><Link to={p.url} className="underline">{tx(p.nom)}</Link></li>)}</ul>}
                  {liens('element').length > 0 && listeLiens(liens('element'))}
                </CardContent>
              </Card>
            )}
          </aside>
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default PatrimoineVivantDetail;
