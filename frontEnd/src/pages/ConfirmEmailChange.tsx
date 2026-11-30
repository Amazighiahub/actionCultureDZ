import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Loader2, CheckCircle, AlertCircle, ArrowLeft } from 'lucide-react';
import { httpClient } from '@/services/httpClient';
import { messageErreurServeur } from '@/utils/erreurServeur';

const ConfirmEmailChange = () => {
  const { t } = useTranslation();
  const { token } = useParams<{ token: string }>();

  // « attente » : la personne confirme d'un clic (le lien seul ne suffit plus)
  const [status, setStatus] = useState<'attente' | 'loading' | 'success' | 'error'>('attente');
  const [message, setMessage] = useState('');
  const [newEmail, setNewEmail] = useState('');

  useEffect(() => {
    if (!token) {
      setStatus('error');
      setMessage(t('emailChange.noTokenProvided'));
    }
  }, [token, t]);

  const confirmChange = async () => {
      if (!token) return;
      setStatus('loading');
      try {
        const response = await httpClient.post<{ newEmail: string }>(
          `/email-verification/confirm-email-change/${token}`, {}
        );

        if (response.success && response.data) {
          setStatus('success');
          setNewEmail(response.data.newEmail || '');
          setMessage(t('emailChange.emailUpdatedSuccess'));
        } else {
          setStatus('error');
          setMessage(t('emailChange.tokenInvalidOrExpired'));
        }
      } catch (error: unknown) {
        setStatus('error');
        // Lien refusé : message clair (le serveur répond en anglais) ; réseau ou panne : message habituel
        const statut = (error as { status?: number } | null)?.status;
        setMessage(statut && statut < 500 ? t('emailChange.tokenInvalidOrExpired') : messageErreurServeur(error, t('emailChange.confirmationFailed')));
      }
  };

  return (
    <div className="min-h-screen bg-background">
      <Header />

      <main className="container py-12">
        <div className="max-w-md mx-auto">
          <Card>
            {status === 'attente' && (
              <>
                <CardHeader className="text-center">
                  <CardTitle>{t('emailChange.confirmerTitre', 'Confirmer votre nouvelle adresse e-mail')}</CardTitle>
                  <CardDescription>{t('emailChange.confirmerTexte', 'Cliquez pour remplacer l’adresse de votre compte. Vous serez déconnecté(e) de vos autres appareils.')}</CardDescription>
                </CardHeader>
                <CardContent>
                  <Button className="w-full" onClick={confirmChange}>{t('emailChange.confirmerBouton', 'Confirmer mon nouvel e-mail')}</Button>
                </CardContent>
              </>
            )}

            {status === 'loading' && (
              <>
                <CardHeader className="text-center">
                  <div className="mx-auto">
                    <Loader2 className="h-12 w-12 animate-spin text-primary" />
                  </div>
                  <CardTitle className="mt-4">{t('emailChange.confirming')}</CardTitle>
                </CardHeader>
              </>
            )}

            {status === 'success' && (
              <>
                <CardHeader className="text-center">
                  <div className="mx-auto w-12 h-12 bg-green-100 rounded-full flex items-center justify-center mb-4">
                    <CheckCircle className="h-6 w-6 text-green-600" />
                  </div>
                  <CardTitle>{t('emailChange.emailUpdated')}</CardTitle>
                  <CardDescription>{message}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {newEmail && (
                    <Alert className="border-green-200 bg-green-50">
                      <AlertDescription className="text-green-800">
                        {t('emailChange.newEmail')} <strong>{newEmail}</strong>
                      </AlertDescription>
                    </Alert>
                  )}
                  <div className="text-center">
                    <Button  asChild><Link to="/auth">{t('emailChange.reconnect')}</Link></Button>
                  </div>
                </CardContent>
              </>
            )}

            {status === 'error' && (
              <>
                <CardHeader className="text-center">
                  <div className="mx-auto w-12 h-12 bg-red-100 rounded-full flex items-center justify-center mb-4">
                    <AlertCircle className="h-6 w-6 text-red-600" />
                  </div>
                  <CardTitle>{t('common.error')}</CardTitle>
                  <CardDescription>{message}</CardDescription>
                </CardHeader>
                <CardContent className="text-center">
                  <Link to="/" className="text-primary hover:underline inline-flex items-center gap-1">
                    <ArrowLeft className="h-4 w-4 rtl:-scale-x-100" />
                    {t('emailChange.backToHome')}
                  </Link>
                </CardContent>
              </>
            )}
          </Card>
        </div>
      </main>

      <Footer />
    </div>
  );
};

export default ConfirmEmailChange;
