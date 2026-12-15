/**
 * EventHero - Section héro de la page détail événement
 * Affiche l'image principale, titre, dates, lieu et bouton favoris
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tarificationDe } from '@/utils/tarifEvenement';
import PrixEtranger from '@/components/event/PrixEtranger';
import { useShare } from '@/hooks/useShare';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Calendar, MapPin, Users, Heart, Share2,
  Ticket, ExternalLink, Image as ImageIcon
} from 'lucide-react';
import { LazyImage, StatusBadge } from '@/components/shared';
import { useFormatDate } from '@/hooks/useFormatDate';
import { useLocalizedNumber } from '@/hooks/useLocalizedNumber';
import { useTranslateData } from '@/hooks/useTranslateData';
import type { Evenement } from '@/types/models/evenement.types';
import { statutAffiche, finEffective } from '@/utils/statutEvenement';
import BoutonAgenda from '@/components/event/BoutonAgenda';
import { texteEvenement } from '@/utils/textePartage';
import { evenementPath } from '@/utils/slug';
import TexteLocalise from '@/components/shared/TexteLocalise';
import ImagesReseaux from '@/components/shared/ImagesReseaux';
import { slugify } from '@/utils/slug';

interface EventHeroProps {
  event: Evenement;
  isFavorite: boolean;
  onToggleFavorite: () => void;
}

const EventHero: React.FC<EventHeroProps> = ({
  event,
  isFavorite,
  onToggleFavorite
}) => {
  const { t, i18n } = useTranslation();
  const { formatDate, formatDateRange } = useFormatDate();
  const { formatPrice } = useLocalizedNumber();
  // Gratuit, prix, ou « Tarif selon votre profil » (le prix se découvre à l'inscription)
  const modeTarif = tarificationDe(event).mode;
  const { td, safe } = useTranslateData();
  // Événement passé : pas de bouton « S'inscrire » ni « Ajouter à mon agenda ». Même règle que le serveur :
  // un jour sans heure vaut toute la journée (avant : « terminé » dès 1 h du matin le jour même)
  const finEvenement = finEffective(event.date_debut, event.date_fin);
  // Fini, annulé ou reporté : pas d'ajout à l'agenda
  const termine = (finEvenement ? finEvenement <= new Date() : false) || event.statut === 'annule' || event.statut === 'reporte';
  // Agenda : titre, dates, lieu et adresse de la page (jamais le lien de réunion en ligne)
  const lieuAgenda = [td(event.Lieu?.nom), td(event.Lieu?.adresse)].filter(Boolean).join(', ') || null;
  const evenementAgenda = {
    id: event.id_evenement,
    titre: td(event.nom_evenement) || '',
    debut: event.date_debut,
    fin: event.date_fin,
    lieu: lieuAgenda,
    description: td(event.description) || null,
    url: `${window.location.origin}${evenementPath(event.id_evenement, event.nom_evenement)}`
  };

  // Calculer le pourcentage de remplissage
  const capacityPercentage = event.capacite_max
    ? Math.round((event.nombre_inscrits || 0) / event.capacite_max * 100)
    : 0;

  // Partager l'événement (copie du lien confirmée si pas de partage natif)
  const share = useShare();
  const handleShare = async () => {
    // Texte prêt pour WhatsApp : titre, date et lieu (avant : 100 caractères de description)
    const eventTitle = td(event.nom_evenement) || '';
    await share({
      title: eventTitle,
      text: texteEvenement({ titre: eventTitle, debut: event.date_debut, fin: event.date_fin, lieu: lieuAgenda, langue: i18n.language })
    });
  };

  // (le serveur n'envoie aucun « couverture_url » : seule image_url existe)
  const hasImage = !!event.image_url;

  // Image prête à publier sur Instagram / Facebook, comme pour les œuvres et les articles (2026-12-15) :
  // Instagram ne prend pas de lien, il faut une image (affiche, titre, date et lieu, « taladz.com »)
  const [imagesOpen, setImagesOpen] = useState(false);
  // Hashtags : commune et wilaya en arabe pour une page en arabe, sinon leur nom latin (#Ghoufi, #Batna)
  const nomGeo = (g?: { nom?: string; commune_name_ascii?: string; wilaya_name_ascii?: string } | null) =>
    !g ? undefined : (i18n.language === 'ar' ? g.nom : (g.commune_name_ascii || g.wilaya_name_ascii || g.nom));
  const titreEvenement = td(event.nom_evenement) || '';
  const quand = event.date_debut
    ? (event.date_fin && event.date_fin !== event.date_debut
      ? formatDateRange(event.date_debut, event.date_fin, { dateStyle: 'long' })
      : formatDate(event.date_debut, { dateStyle: 'long' }))
    : '';
  const dialogImages = (
    <ImagesReseaux open={imagesOpen} onOpenChange={setImagesOpen}
      contenu={{ titre: titreEvenement, sousTitre: [quand, td(event.Lieu?.nom)].filter(Boolean).join(' · ') || undefined, image: event.image_url || undefined }}
      lien={evenementAgenda.url}
      resume={td(event.description) || undefined}
      nomFichier={`taladz-${slugify(titreEvenement) || 'evenement'}`}
      etiquettes={[td(event.TypeEvenement?.nom_type), td(event.Lieu?.nom), nomGeo(event.Lieu?.Commune), nomGeo(event.Lieu?.Commune?.Daira?.Wilaya)]} />
  );
  const boutonImages = (className?: string) => (
    <Button variant="outline" size="lg" onClick={() => setImagesOpen(true)} className={className}>
      <ImageIcon className="h-5 w-5 me-2" />
      {t('share.images.menu', 'Image Instagram / Facebook')}
    </Button>
  );

  // Version compacte sans image
  if (!hasImage) {
    return (
      <section className="bg-primary/10">
        <div className="container py-8">
          <div className="max-w-4xl space-y-4">
            {/* Badges */}
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={statutAffiche(event.statut, event.date_debut, event.date_fin)} />
              {event.TypeEvenement && (
                <Badge variant="secondary">
                  {td(event.TypeEvenement.nom_type)}
                </Badge>
              )}
              {modeTarif === 'gratuit' && (
                <Badge className="bg-green-700 text-white">
                  {t('events.free', 'Gratuit')}
                </Badge>
              )}
              {capacityPercentage >= 90 && (
                <Badge variant="destructive">
                  {t('events.almostFull', 'Presque complet')}
                </Badge>
              )}
            </div>

            {/* Titre */}
            <TexteLocalise as="h1" valeur={event.nom_evenement} className="text-3xl md:text-4xl lg:text-5xl font-bold font-serif" />

            {/* Infos principales */}
            <div className="flex flex-wrap items-center gap-4 text-muted-foreground">
              {event.date_debut && (
                <div className="flex items-center gap-2">
                  <Calendar className="h-5 w-5" />
                  <span>
                    {event.date_fin && event.date_fin !== event.date_debut
                      ? formatDateRange(event.date_debut, event.date_fin, { dateStyle: 'long' })
                      : formatDate(event.date_debut, { dateStyle: 'long' })
                    }
                  </span>
                </div>
              )}
              {event.Lieu && (
                <div className="flex items-center gap-2">
                  <MapPin className="h-5 w-5" />
                  <span>{td(event.Lieu.nom)}</span>
                  {event.Lieu.Commune?.Daira?.Wilaya && (
                    <span className="text-muted-foreground">
                      ({td(event.Lieu.Commune.Daira.Wilaya.nom)})
                    </span>
                  )}
                </div>
              )}
              {event.capacite_max && (
                <div className="flex items-center gap-2">
                  <Users className="h-5 w-5" />
                  <span>
                    {safe(event.nombre_inscrits, '0')} / {safe(event.capacite_max)} {t('events.participants', 'participants')}
                  </span>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center gap-3 pt-2">
              {/* Téléphone : l'action principale d'abord, elle mène à la carte d'inscription (audit V11 UX-8) */}
              {!termine && (
                <Button size="lg" className="lg:hidden" asChild>
                  <a href="#inscription">
                    <Ticket className="h-5 w-5 me-2" />
                    {t('event.registration.register', "S'inscrire")}
                  </a>
                </Button>
              )}
              {modeTarif !== 'gratuit' && (
                <div className="flex items-center gap-2 bg-primary/10 rounded-lg px-4 py-2">
                  <Ticket className="h-5 w-5 text-primary" />
                  <span className={modeTarif === 'profil' ? 'font-semibold text-primary' : 'text-xl font-bold text-primary'}>
                    {modeTarif === 'profil' ? t('events.tarif.selonProfil', 'Tarif selon votre profil') : formatPrice(event.tarif)}
                  </span>
                  <PrixEtranger event={event} className="text-sm text-primary/80" />
                </div>
              )}
              <Button
                variant="favorite"
                data-active={isFavorite}
                size="lg"
                onClick={onToggleFavorite}
              >
                <Heart className={`h-5 w-5 me-2 ${isFavorite ? 'fill-current' : ''}`} />
                {isFavorite
                  ? t('events.removeFromFavorites', 'Retirer des favoris')
                  : t('events.addToFavorites', 'Ajouter aux favoris')
                }
              </Button>
              <Button variant="outline" size="lg" onClick={handleShare}>
                <Share2 className="h-5 w-5 me-2" />
                {t('common.share', 'Partager')}
              </Button>
              {boutonImages()}
              {!termine && <BoutonAgenda evenement={evenementAgenda} />}
              {event.contact_email && (
                <Button variant="outline" size="lg" asChild>
                  <a href={`mailto:${event.contact_email}`}>
                    <ExternalLink className="h-5 w-5 me-2" />
                    {t('events.contact', 'Contact')}
                  </a>
                </Button>
              )}
            </div>
          </div>
        </div>
        {dialogImages}
      </section>
    );
  }

  // Version avec image
  return (
    <section className="relative">
      <div className="relative h-[50vh] min-h-[400px] max-h-[600px] overflow-hidden">
        <LazyImage
          containerClassName="h-full"
          src={event.image_url || '/images/placeholder-event.svg'}
          alt={td(event.nom_evenement)}
          className="w-full h-full object-cover"
          fallback="/images/placeholder-event.svg"
          priority
          maxWidth={1600}
        />

        {/* Overlay gradient */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent" />

        {/* Contenu superposé */}
        <div className="absolute inset-0 flex items-end">
          <div className="container pb-8">
            <div className="max-w-4xl space-y-4">
              {/* Badges */}
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={statutAffiche(event.statut, event.date_debut, event.date_fin)} />

                {event.TypeEvenement && (
                  <Badge variant="secondary" className="bg-white/20 text-white border-0">
                    {td(event.TypeEvenement.nom_type)}
                  </Badge>
                )}

                {modeTarif === 'gratuit' && (
                  <Badge className="bg-green-700 text-white">
                    {t('events.free', 'Gratuit')}
                  </Badge>
                )}

                {capacityPercentage >= 90 && (
                  <Badge variant="destructive">
                    {t('events.almostFull', 'Presque complet')}
                  </Badge>
                )}
              </div>

              {/* Titre */}
              <TexteLocalise as="h1" valeur={event.nom_evenement} className="text-3xl md:text-4xl lg:text-5xl font-bold text-white font-serif" />

              {/* Infos principales */}
              <div className="flex flex-wrap items-center gap-4 text-white/90">
                {event.date_debut && (
                  <div className="flex items-center gap-2">
                    <Calendar className="h-5 w-5" />
                    <span>
                      {event.date_fin && event.date_fin !== event.date_debut
                        ? formatDateRange(event.date_debut, event.date_fin, { dateStyle: 'long' })
                        : formatDate(event.date_debut, { dateStyle: 'long' })
                      }
                    </span>
                  </div>
                )}

                {event.Lieu && (
                  <div className="flex items-center gap-2">
                    <MapPin className="h-5 w-5" />
                    <span>{td(event.Lieu.nom)}</span>
                    {event.Lieu.Commune?.Daira?.Wilaya && (
                      <span className="text-white/70">
                        ({td(event.Lieu.Commune.Daira.Wilaya.nom)})
                      </span>
                    )}
                  </div>
                )}

                {event.capacite_max && (
                  <div className="flex items-center gap-2">
                    <Users className="h-5 w-5" />
                    <span>
                      {safe(event.nombre_inscrits, '0')} / {safe(event.capacite_max)} {t('events.participants', 'participants')}
                    </span>
                  </div>
                )}
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center gap-3 pt-2">
                {/* Téléphone : l'action principale d'abord, elle mène à la carte d'inscription (audit V11 UX-8) */}
                {!termine && (
                  <Button size="lg" className="lg:hidden" asChild>
                    <a href="#inscription">
                      <Ticket className="h-5 w-5 me-2" />
                      {t('event.registration.register', "S'inscrire")}
                    </a>
                  </Button>
                )}
                {modeTarif !== 'gratuit' && (
                  <div className="flex items-center gap-2 bg-white/20 backdrop-blur-sm rounded-lg px-4 py-2">
                    <Ticket className="h-5 w-5 text-white" />
                    <span className={modeTarif === 'profil' ? 'font-semibold text-white' : 'text-xl font-bold text-white'}>
                      {modeTarif === 'profil' ? t('events.tarif.selonProfil', 'Tarif selon votre profil') : formatPrice(event.tarif)}
                    </span>
                    <PrixEtranger event={event} className="text-sm text-white" />
                  </div>
                )}

                <Button
                  variant="favorite"
                  data-active={isFavorite}
                  size="lg"
                  onClick={onToggleFavorite}
                  className={!isFavorite ? "bg-white/20 backdrop-blur-sm border-white/30 text-white hover:bg-white/30 hover:text-white hover:border-white/60" : undefined}
                >
                  <Heart className={`h-5 w-5 me-2 ${isFavorite ? 'fill-current' : ''}`} />
                  {isFavorite
                    ? t('events.removeFromFavorites', 'Retirer des favoris')
                    : t('events.addToFavorites', 'Ajouter aux favoris')
                  }
                </Button>

                <Button
                  variant="outline"
                  size="lg"
                  onClick={handleShare}
                  className="bg-white/20 backdrop-blur-sm border-white/30 text-white hover:bg-white/30"
                >
                  <Share2 className="h-5 w-5 me-2" />
                  {t('common.share', 'Partager')}
                </Button>
                {boutonImages('bg-white/20 backdrop-blur-sm border-white/30 text-white hover:bg-white/30')}

                {!termine && (
                  <BoutonAgenda
                    evenement={evenementAgenda}
                    className="bg-white/20 backdrop-blur-sm border-white/30 text-white hover:bg-white/30"
                  />
                )}

                {event.contact_email && (
                  <Button
                    variant="outline"
                    size="lg"
                    asChild
                    className="bg-white/20 backdrop-blur-sm border-white/30 text-white hover:bg-white/30"
                  >
                    <a href={`mailto:${event.contact_email}`}>
                      <ExternalLink className="h-5 w-5 me-2" />
                      {t('events.contact', 'Contact')}
                    </a>
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
      {dialogImages}
    </section>
  );
};

export default EventHero;
