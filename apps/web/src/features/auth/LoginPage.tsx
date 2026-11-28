import { Eye, EyeOff, LogIn, Printer } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import logoUrl from '../../assets/brand/ramos-logo.webp';
import { homeFor, useAuth } from '../../lib/auth';
import { useStationMode } from '../station/useBackgroundStation';
import { Button } from '../../ui/Button';

const FIELD =
  'min-h-12 w-full rounded-xl border border-border bg-surface-2 px-4 text-base text-text placeholder:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

/**
 * Giriş ekranı: kullanıcı adı + PIN (admin için parola). Kayıt ekranı yoktur; `signUp` ve
 * `resetPasswordForEmail` hiç çağrılmaz (spec §12). Her hata için tek genel mesaj:
 * hangi alanın yanlış olduğu söylenmez, kullanıcı adı sızdırılmaz.
 */
export function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const signIn = useAuth((s) => s.signIn);
  const profile = useAuth((s) => s.profile);

  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  // Yalnız arka plan istasyonunu destekleyen Android uygulamasında: tarayıcıda / garson PWA'sında görünmez.
  const canPairStation = useStationMode() === 'background';

  useEffect(() => {
    if (profile) navigate(homeFor(profile.role), { replace: true });
  }, [profile, navigate]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setFailed(false);
    try {
      await signIn(username, pin);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <form onSubmit={onSubmit} className="w-full max-w-sm">
        <div className="mb-10 flex flex-col items-center gap-3 text-center">
          {/* İşletmenin logosu (şeffaf arka plan, koyu zemin için). width/height: yüklenirken sayfa kaymasın. */}
          <h1 className="w-full">
            <img
              src={logoUrl}
              alt="RAMO'S Döner & Grill House"
              width={720}
              height={287}
              className="mx-auto h-auto w-72 max-w-full"
            />
          </h1>
          <p className="text-base text-muted">{t('login.subtitle')}</p>
        </div>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <label htmlFor="username" className="text-sm font-medium text-muted">
              {t('login.username')}
            </label>
            <input
              id="username"
              name="username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              className={FIELD}
            />
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="pin" className="text-sm font-medium text-muted">
              {t('login.pin')}
            </label>
            {/*
              R62: `inputMode="numeric"` yok. Admin bu ekrandan ≥10 karakterli harfli parolayla
              girer (spec §12); sayısal tuş takımı dayatılırsa telefonda hiç giriş yapamaz.
              Garsonun bir tuş takımı dokunuşu, patronun hiç girememesinden ucuzdur.
            */}
            <div className="relative">
              <input
                id="pin"
                name="pin"
                type={showPin ? 'text' : 'password'}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                autoComplete="current-password"
                required
                minLength={6}
                maxLength={72}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className={`${FIELD} tabular pr-14 tracking-[0.3em]`}
              />
              {/* Önizleme: telefonda PIN/parola yanlış yazıldı mı görülebilsin. `aria-pressed` durumu duyurur. */}
              <button
                type="button"
                onClick={() => setShowPin((v) => !v)}
                aria-label={showPin ? t('login.hidePin') : t('login.showPin')}
                aria-pressed={showPin}
                aria-controls="pin"
                className="absolute inset-y-0 right-0 flex w-12 cursor-pointer items-center justify-center rounded-r-xl text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lime"
              >
                {showPin ? <EyeOff aria-hidden size={20} /> : <Eye aria-hidden size={20} />}
              </button>
            </div>
          </div>

          {failed ? (
            <p
              role="alert"
              className="rounded-card border border-danger/40 bg-danger/15 px-4 py-3 text-base text-danger-ink"
            >
              {t('errors.login_failed')}
            </p>
          ) : null}

          <Button
            type="submit"
            size="lg"
            fullWidth
            loading={loading}
            icon={<LogIn aria-hidden size={20} />}
          >
            {t('login.submit')}
          </Button>

          {canPairStation ? (
            <Link
              to="/istasyon"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 text-base text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime"
            >
              <Printer aria-hidden size={18} />
              {t('login.stationPair')}
            </Link>
          ) : null}
        </div>
      </form>
    </main>
  );
}
