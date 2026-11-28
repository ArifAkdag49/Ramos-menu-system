import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { LogOut, RotateCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RouterProvider } from 'react-router';
import { useAuth } from '../lib/auth';
import { queryClient } from '../lib/queryClient';
import { persistOptions } from '../lib/queryPersist';
import { UpdatePrompt } from '../pwa/UpdatePrompt';
import { Button } from '../ui/Button';
import { Brand, BrandLoader } from './BrandLoader';
import { router } from './router';

/** Girişsiz açılan yollar: oturum açılışının hatası bu yollarda gösterilmez. */
const isPublicPath = (path: string) =>
  ['/menu', '/mesai', '/istasyon'].some((p) => path === p || path.startsWith(`${p}/`));

/** StrictMode iki kez bağladığı için oturum açılışı yalnız bir kez çalışır. */
let started = false;

export function App() {
  const { t } = useTranslation();
  const ready = useAuth((s) => s.ready);
  const problem = useAuth((s) => s.problem);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    if (started) return;
    started = true;
    // `init()` kendi içinde yakalar: hiçbir durumda reddetmez, `ready` her yolda kurulur.
    void useAuth.getState().init();
  }, []);

  if (!ready) {
    return (
      <>
        <BrandLoader />
        <UpdatePrompt />
      </>
    );
  }

  // Açılış çözülemedi: sonsuz yükleyici yerine ne olduğu + iki çıkış yolu. Müşteri menüsü (`/menu`)
  // oturum istemez: personel oturumundaki bir sorun menüyü kapatmasın, router yine çizilir.
  if (problem && !isPublicPath(window.location.pathname)) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6 text-center">
        <Brand />
        <p role="alert" className="max-w-sm text-base text-danger-ink">
          {t(`errors.${problem}`)}
        </p>
        <div className="flex w-full max-w-sm flex-col gap-3">
          <Button
            size="lg"
            fullWidth
            loading={retrying}
            icon={<RotateCw aria-hidden size={20} />}
            onClick={() => {
              setRetrying(true);
              void useAuth
                .getState()
                .init()
                .finally(() => setRetrying(false));
            }}
          >
            {t('common.retry')}
          </Button>
          <Button
            variant="ghost"
            fullWidth
            icon={<LogOut aria-hidden size={20} />}
            onClick={() => void useAuth.getState().signOut()}
          >
            {t('common.logout')}
          </Button>
        </div>
        <UpdatePrompt />
      </div>
    );
  }

  // R94 — sağlayıcı yalnız oturum çözüldükten sonra çizilir: `useAuth.init()` kalıcı önbelleğin
  // sahibini o sırada doğrulamış olur, yani başka bir garsonun verisi geri yüklenmeye bile başlamaz.
  return (
    <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
      <RouterProvider router={router} />
      <UpdatePrompt />
    </PersistQueryClientProvider>
  );
}
