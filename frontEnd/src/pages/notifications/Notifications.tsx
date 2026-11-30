// pages/notifications/notification.tsx - Page complète de gestion des notifications

import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { getSafeRedirectPath } from '@/utils/safeUrl';
import {
  Bell,
  Settings,
  Check,
  X,
  Trash2,
  Filter,
  CheckCheck,
  BellOff,
  Calendar,
  AlertCircle,
  RefreshCw,
  Mail } from
'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { useNotifications } from '@/hooks/useNotifications';
import {
  formatNotificationDate,
  groupNotificationsByDate,
  type Notification,
  type NotificationType } from
'@/types/models/notification.types';

// Type pour les notifications groupées
import { useTranslation } from "react-i18next";
import { Button } from '@/components/ui/button';
type GroupedNotifications = Record<string, Notification[]>;

/** Adresses du message cliquables (programme PDF, groupe WhatsApp, dossier Drive…) */
const avecLiens = (texte: string): React.ReactNode[] =>
  String(texte ?? '').split(/(https?:\/\/[^\s]+[^\s.,;:!?)])/g).map((morceau, i) =>
    i % 2 === 1
      ? <a key={i} href={morceau} target="_blank" rel="noopener noreferrer" className="text-primary underline break-all">{morceau}</a>
      : morceau
  );

// Composant pour une notification individuelle
const NotificationItem: React.FC<{
  notification: Notification;
  onMarkAsRead: (id: number) => void;
  onDelete: (id: number) => void;
}> = ({ notification, onMarkAsRead, onDelete }) => {const { t, i18n } = useTranslation();
  const lienAction = getSafeRedirectPath(notification.url_action);
  const getIcon = (type: NotificationType): JSX.Element => {
    const icons: Record<NotificationType, JSX.Element> = {
      'validation_participation': <Check className="w-5 h-5 text-green-600" />,
      'annulation_evenement': <X className="w-5 h-5 text-red-600" />,
      'modification_programme': <Calendar className="w-5 h-5 text-blue-600" />,
      'nouvel_evenement': <Bell className="w-5 h-5 text-purple-600" />,
      'nouvelle_oeuvre': <span className="text-xl">🎨</span>,
      'nouveau_commentaire': <span className="text-xl">💬</span>,
      'bienvenue': <span className="text-xl">👋</span>,
      'validation_compte': <Check className="w-5 h-5 text-green-600" />,
      'message_admin': <AlertCircle className="w-5 h-5 text-orange-600" />,
      'rappel_evenement': <Bell className="w-5 h-5 text-blue-600" />,
      'message_evenement': <Mail className="w-5 h-5 text-primary" />,
      'autre': <Bell className="w-5 h-5 text-muted-foreground" />
    };
    return icons[type] || icons.autre;
  };

  const getPriorityStyles = (priority?: string): string => {
    switch (priority) {
      case 'urgente':return 'border-s-4 border-red-500';
      case 'haute':return 'border-s-4 border-orange-500';
      case 'normale':return 'border-s-4 border-blue-500';
      default:return 'border-s-4 border-border';
    }
  };

  return (
    <div
      className={`bg-card rounded-lg shadow-sm p-4 mb-3 transition-all ${
      !notification.lu ? 'bg-primary/5' : ''} ${
      getPriorityStyles(notification.priorite)}`}>

      <div className="flex items-start gap-4">
        {/* Icône */}
        <div className="flex-shrink-0 mt-1">
          {getIcon(notification.type_notification)}
        </div>

        {/* Contenu */}
        <div className="flex-1">
          <h3 className="font-semibold text-foreground">{notification.titre}</h3>
          <p className="text-muted-foreground mt-1 whitespace-pre-line break-words" dir="auto">{avecLiens(notification.message)}</p>

          <div className="flex items-center gap-4 mt-3 text-sm">
            <span className="text-muted-foreground">
              {formatNotificationDate(notification.date_creation, i18n.language)}
            </span>
            
            {/* Chemins internes seulement : un lien externe serait du hameçonnage */}
            {lienAction &&
            <Link
              to={lienAction}
              className="text-blue-600 hover:text-blue-800 font-medium"
              onClick={() => !notification.lu && onMarkAsRead(notification.id_notification)}>{t("notifications_notifications.voir_plus")}
            </Link>
            }
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2">
          {!notification.lu &&
          <Button aria-label={t("notifications_notifications.title_marquer_comme")}
            variant="ghost" size="icon"
            className="h-8 w-8"
            onClick={() => onMarkAsRead(notification.id_notification)}
            title={t("notifications_notifications.title_marquer_comme")}>
              <Check className="w-4 h-4" />
            </Button>
          }
          <Button aria-label={t("notifications_notifications.title_supprimer")}
            variant="ghost" size="icon"
            className="h-8 w-8 hover:text-destructive"
            onClick={() => onDelete(notification.id_notification)}
            title={t("notifications_notifications.title_supprimer")}>
            <Trash2 className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </div>);

};

// Page principale des notifications
export default function NotificationsPage() {
  const {
    notifications,
    summary,
    isLoading,
    error,
    isConnected,
    loadNotifications,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    deleteAllRead,
    requestNotificationPermission
  } = useNotifications();

  const [filter, setFilter] = useState<'all' | 'unread' | NotificationType>('all');
  const [showPermissionBanner, setShowPermissionBanner] = useState(false);
  const [page, setPage] = useState(1);

  // Vérifier les permissions au chargement
  const { t, i18n } = useTranslation();useEffect(() => {
    if ('Notification' in window && window.Notification.permission === 'default') {
      setShowPermissionBanner(true);
    }
  }, []);

  // Charger plus de notifications
  const loadMore = async () => {
    const nextPage = page + 1;
    setPage(nextPage);
    await loadNotifications({ page: nextPage, limit: 20 });
  };

  // Filtrer les notifications
  const filteredNotifications = React.useMemo(() => {
    if (filter === 'all') return notifications;
    if (filter === 'unread') return notifications.filter((n) => !n.lu);
    return notifications.filter((n) => n.type_notification === filter);
  }, [notifications, filter]);

  // Grouper par date avec typage explicite
  const groupedNotifications = React.useMemo((): GroupedNotifications => {
    return groupNotificationsByDate(filteredNotifications, i18n.language);
  }, [filteredNotifications, i18n.language]);

  // Gérer la demande de permission
  const handlePermissionRequest = async () => {
    const granted = await requestNotificationPermission();
    if (granted) {
      setShowPermissionBanner(false);
    }
  };

  // Types de notifications pour le filtre
  const notificationTypes: {value: NotificationType | 'all' | 'unread';label: string;}[] = [
  { value: 'all', label: t("notifications_notifications.label_toutes") },
  { value: 'unread', label: t("notifications_notifications.non_lues") },
  { value: 'validation_participation', label: t("notifications_notifications.label_participations") },
  { value: 'annulation_evenement', label: t("notifications_notifications.label_annulations") },
  { value: 'modification_programme', label: t("notifications_notifications.label_modifications") },
  { value: 'nouvel_evenement', label: t("notifications_notifications.label_nouveaux_vnements") },
  { value: 'rappel_evenement', label: t("notifications_notifications.label_rappels") }];


  // Fonction helper pour obtenir les entrées du groupement
  const getGroupedEntries = (): Array<[string, Notification[]]> => {
    return Object.entries(groupedNotifications);
  };

  return (
    <div className="min-h-screen bg-muted/30">
      {/* Header */}
      <div className="bg-card shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <h1 className="text-2xl font-bold text-foreground">{t("notifications_notifications.notifications")}</h1>
            
            <div className="flex items-center gap-4">
              {/* Statut WebSocket */}
              <div className="flex items-center gap-2 text-sm">
                <div className={`w-2 h-2 rounded-full ${isConnected ? 'bg-green-500' : 'bg-red-500'}`} />
                <span className="text-muted-foreground">
                  {isConnected ? t("notifications_notifications.connected", "Connecté") : t("notifications_notifications.disconnected", "Déconnecté")}
                </span>
              </div>
              
              {/* Bouton paramètres */}
              <a
                href="/notifications/preferences"
                className="p-2 hover:bg-muted rounded-lg transition-colors">
                <Settings className="w-5 h-5 text-muted-foreground" />
              </a>
            </div>
          </div>
        </div>
      </div>

      {/* Banner de permission */}
      {showPermissionBanner &&
      <div className="bg-blue-50 border-b border-blue-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <BellOff className="w-5 h-5 text-blue-600" />
                <p className="text-sm text-blue-800">{t("notifications_notifications.activez_les_notifications")}

              </p>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" onClick={handlePermissionRequest}>
                  {t("notifications_notifications.activer")}
                </Button>
                <Button aria-label={t('a11y.fermer', 'Fermer')}
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => setShowPermissionBanner(false)}>
                  <X className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      }

      {/* Contenu principal */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
          {/* Sidebar */}
          <div className="lg:col-span-1">
            {/* Résumé */}
            {summary &&
            <div className="bg-card rounded-lg shadow-sm p-4 mb-6">
                <h2 className="font-semibold text-foreground mb-4">{t("notifications_notifications.rsum")}</h2>
                <div className="space-y-3">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t("notifications_notifications.total")}</span>
                    <span className="font-medium">{summary.total}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t("notifications_notifications.non_lues")}</span>
                    <span className="font-medium text-blue-600">{summary.nonLues}</span>
                  </div>
                </div>
              </div>
            }

            {/* Filtres */}
            <div className="bg-card rounded-lg shadow-sm p-4">
              <h2 className="font-semibold text-foreground mb-4 flex items-center gap-2">
                <Filter className="w-4 h-4" />{t("notifications_notifications.filtrer")}

              </h2>
              <Select value={filter} onValueChange={(v) => {
                // La liste ne propose que les valeurs de notificationTypes : on retrouve la valeur typée
                const choix = notificationTypes.find((type) => type.value === v);
                if (choix) setFilter(choix.value);
              }}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {notificationTypes.map((type) => (
                    <SelectItem key={type.value} value={type.value}>
                      {type.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Actions rapides */}
            <div className="mt-6 space-y-2">
              <Button className="w-full" onClick={() => markAllAsRead()}>
                <CheckCheck className="w-4 h-4" />{t("notifications_notifications.tout_marquer_comme")}
              </Button>
              <Button variant="outline" className="w-full" onClick={() => deleteAllRead()}>
                <Trash2 className="w-4 h-4" />{t("notifications_notifications.supprimer_les_lues")}
              </Button>
            </div>
          </div>

          {/* Liste des notifications */}
          <div className="lg:col-span-3">
            {error &&
            <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0" />
                    <p className="text-red-800">{error}</p>
                  </div>
                  <Button variant="destructive" size="sm" onClick={() => loadNotifications({ page: 1, limit: 20 })}>
                    <RefreshCw className="w-4 h-4" />
                    {t("common.retry", "Réessayer")}
                  </Button>
                </div>
              </div>
            }

            {isLoading && notifications.length === 0 ?
            <div className="text-center py-12">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto"></div>
                <p className="mt-4 text-muted-foreground">{t("notifications_notifications.chargement_des_notifications")}</p>
              </div> :
            Object.keys(groupedNotifications).length === 0 ?
            <div className="bg-card rounded-lg shadow-sm p-12 text-center">
                <Bell className="w-12 h-12 text-muted-foreground/20 mx-auto mb-4" />
                <p className="text-muted-foreground">{t("notifications_notifications.aucune_notification")}</p>
              </div> :

            <>
                {/* Notifications groupées par date */}
                {getGroupedEntries().map(([dateGroup, notifs]) =>
              <div key={dateGroup} className="mb-8">
                    <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3">
                      {dateGroup}
                    </h3>
                    {notifs.map((notification: Notification) =>
                <NotificationItem
                  key={notification.id_notification}
                  notification={notification}
                  onMarkAsRead={markAsRead}
                  onDelete={deleteNotification} />

                )}
                  </div>
              )}

                {/* Bouton charger plus */}
                {notifications.length >= 20 &&
              <div className="text-center mt-8">
                    <Button variant="outline" onClick={loadMore} disabled={isLoading}>
                      {isLoading ? t("notifications_notifications.loading", "Chargement...") : t("notifications_notifications.loadMore", "Charger plus")}
                    </Button>
                  </div>
              }
              </>
            }
          </div>
        </div>
      </div>
    </div>);

}