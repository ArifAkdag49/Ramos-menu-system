import { BatteryWarning, CircleCheck, KeyRound, LogIn, Printer, RotateCw } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { setLanguage, type Locale } from '../../i18n';
import type { BackgroundStationStatus } from '../../native/capacitor';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Spinner } from '../../ui/Spinner';
import type { Tone } from '../../ui/tone';
import {
  openBatteryOptimizationSettings,
  readBackgroundStatus,
  stationErrorKey,
} from './backgroundStation';
import {
  formatPairCode,
  hasPendingPair,
  normalizePairCode,
  PAIR_CODE_LENGTH,
  pairStationWithCode,
  retryPendingPair,
  type PairStationResult,
} from './pairStation';
import { BG_POLL_MS, useDocumentVisible, useStationMode } from './useBackgroundStation';

/**
 * `/istasyon` — yazıcı istasyonunu KODLA eşleştirme sayfası (girişsiz, 0021).
 *
 * Yalnız Ramo's Android uygulamasında işe yarar: kod doğrulanınca cihaz anahtarı yerel hizmete verilir
 * ve hizmet uygulama kapalıyken de fiş basar. Tarayıcıda / eski uygulamada yalnız açıklama gösterilir.
 * Cihaz zaten istasyonsa durum gösterilir; yeni kod girmek isteğe bağlıdır.
 */

type Failure = Extract<PairStationResult, { ok: false }>;

const LOCALES: Locale[] = ['tr', 'de'];

const FIELD =
  'min-h-14 w-full rounded-xl border border-border bg-surface-2 px-4 text-center font-mono text-2xl tracking-[0.2em] text-text placeholder:text-muted placeholder:tracking-[0.2em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

function timeOf(ms: number, locale: string): string {
  return new Date(ms).toLocaleTimeString(locale === 'de' ? 'de-DE' : 'tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function StationPairPage() {
  const { t, i18n } = useTranslation();
  const mode = useStationMode();
  const visible = useDocumentVisible();
  const [status, setStatus] = useState<BackgroundStationStatus | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  /** Cihaz zaten istasyonken kullanıcı yeni kod girmek istedi. */
  const [again, setAgain] = useState(false);

  useEffect(() => {
    if (mode !== 'background' || !visible) return;
    let alive = true;
    const tick = () =>
      void readBackgroundStatus().then((s) => {
        if (!alive) return;
        setStatus(s);
        setLoaded(true);
      });
    tick();
    const id = setInterval(tick, BG_POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [mode, visible]);

  const finish = async (res: PairStationResult) => {
    if (res.ok) {
      setFailure(null);
      setAgain(false);
      setCode('');
      setStatus(await readBackgroundStatus());
    } else {
      setFailure(res);
    }
  };

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      await finish(await pairStationWithCode(code));
    } finally {
      setBusy(false);
    }
  }

  async function onRetry() {
    if (busy) return;
    setBusy(true);
    try {
      await finish(await retryPendingPair());
    } finally {
      setBusy(false);
    }
  }

  const failureText = (f: Failure): string => {
    switch (f.reason) {
      case 'bad_code':
        return t('stationPair.errors.badCode');
      case 'rate_limited':
        return t('stationPair.errors.rateLimited');
      case 'network':
        return t('errors.network');
      case 'unsupported':
        return t('stationPair.unsupported');
      case 'notifications_denied':
        return t('kitchen.station.bg.notificationsDenied');
      case 'invalid_args':
      case 'start_failed':
        return t('kitchen.station.bg.startFailed', { detail: f.message ?? f.reason });
      default:
        return t('stationPair.errors.unknown');
    }
  };

  const paired = status?.enabled === true && !again;
  const complete = normalizePairCode(code).length === PAIR_CODE_LENGTH;

  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center bg-bg px-4 py-10">
      <div role="group" aria-label={t('stationPair.language')} className="absolute right-4 top-4 flex gap-1">
        {LOCALES.map((l) => (
          <button
            key={l}
            type="button"
            aria-pressed={i18n.language === l}
            onClick={() => setLanguage(l)}
            className="min-h-10 rounded-control px-3 text-sm font-semibold uppercase text-muted aria-pressed:bg-surface-2 aria-pressed:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime"
          >
            {l}
          </button>
        ))}
      </div>

      <div className="flex w-full max-w-sm flex-col gap-6">
        <header className="flex flex-col items-center gap-3 text-center">
          <Printer aria-hidden size={48} className="text-gold" />
          <h1 className="text-2xl font-semibold">{t('stationPair.title')}</h1>
        </header>

        {mode === 'unknown' || (mode === 'background' && !loaded) ? (
          <div className="flex justify-center" role="status" aria-label={t('common.loading')}>
            <Spinner className="text-muted" />
          </div>
        ) : null}

        {mode === 'legacy' ? (
          <div className="flex flex-col gap-2 rounded-card border border-border bg-surface px-4 py-4 text-center">
            <p className="text-base">{t('stationPair.unsupported')}</p>
            <p className="text-sm text-muted">{t('stationPair.unsupportedHint')}</p>
          </div>
        ) : null}

        {mode === 'background' && loaded && paired && status ? (
          <StatusCard status={status} locale={i18n.language} onAgain={() => setAgain(true)} />
        ) : null}

        {mode === 'background' && loaded && !paired ? (
          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            <p className="text-center text-base text-muted">{t('stationPair.intro')}</p>
            <div className="flex flex-col gap-2">
              <label htmlFor="pair-code" className="text-sm font-medium text-muted">
                {t('stationPair.codeLabel')}
              </label>
              <input
                id="pair-code"
                name="pair-code"
                type="text"
                value={formatPairCode(code)}
                onChange={(e) => setCode(normalizePairCode(e.target.value))}
                placeholder="ABCD-EF23"
                autoComplete="off"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                maxLength={PAIR_CODE_LENGTH + 1}
                aria-describedby="pair-code-hint"
                className={FIELD}
              />
              <p id="pair-code-hint" className="text-sm text-muted">
                {t('stationPair.codeHint')}
              </p>
            </div>

            {failure ? (
              <p
                role="alert"
                className="rounded-card border border-danger/40 bg-danger/15 px-4 py-3 text-base text-danger-ink"
              >
                {failureText(failure)}
              </p>
            ) : null}

            {hasPendingPair() ? (
              <Button size="lg" fullWidth loading={busy} icon={<RotateCw aria-hidden size={20} />} onClick={onRetry}>
                {t('stationPair.retry')}
              </Button>
            ) : (
              <Button
                type="submit"
                size="lg"
                fullWidth
                loading={busy}
                disabled={busy || !complete}
                icon={<KeyRound aria-hidden size={20} />}
              >
                {t('stationPair.submit')}
              </Button>
            )}

            {again ? (
              <Button variant="ghost" fullWidth disabled={busy} onClick={() => setAgain(false)}>
                {t('common.cancel')}
              </Button>
            ) : null}
          </form>
        ) : null}

        <Link
          to="/login"
          className="inline-flex min-h-12 items-center justify-center gap-2 self-center rounded-xl px-4 text-base text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime"
        >
          <LogIn aria-hidden size={18} />
          {t('stationPair.backToLogin')}
        </Link>
      </div>
    </main>
  );
}

function StatusCard({
  status,
  locale,
  onAgain,
}: {
  status: BackgroundStationStatus;
  locale: string;
  onAgain: () => void;
}) {
  const { t } = useTranslation();
  const routeOff = status.route !== null && status.route !== 'station';
  const errorKey = stationErrorKey(status.lastError);

  let badge: { tone: Tone; text: string };
  if (!status.running) badge = { tone: 'danger', text: t('kitchen.station.off') };
  else if (routeOff) badge = { tone: 'empty', text: t('kitchen.station.routeOffBadge') };
  else if (status.reachable === false) badge = { tone: 'danger', text: t('kitchen.station.unreachable') };
  else if (status.lastPrintedAt)
    badge = { tone: 'open', text: t('kitchen.station.onLastPrint', { time: timeOf(status.lastPrintedAt, locale) }) };
  else badge = { tone: 'open', text: t('kitchen.station.on') };

  return (
    <section className="flex flex-col gap-3 rounded-card border border-border bg-surface px-4 py-4">
      <p className="flex items-center gap-2 text-lg font-semibold">
        <CircleCheck aria-hidden size={22} className="shrink-0 text-lime" />
        {t('stationPair.paired')}
      </p>
      <p>
        <Badge tone={badge.tone}>{badge.text}</Badge>
      </p>
      <p className="text-sm text-muted">
        {status.running ? t('kitchen.station.bg.running') : t('kitchen.station.bg.notRunning')}
      </p>
      {status.printed > 0 ? (
        <p className="text-sm text-muted">{t('kitchen.station.bg.printed', { count: status.printed })}</p>
      ) : null}
      {status.missingPrinter ? <p className="text-sm text-warning">{t('kitchen.station.noPrinter')}</p> : null}
      {routeOff ? <p className="text-sm text-warning">{t('kitchen.station.routeOff')}</p> : null}
      {status.lastError ? (
        <p className="break-words text-sm text-warning">
          {errorKey ? t(errorKey) : t('kitchen.station.lastError', { error: status.lastError })}
        </p>
      ) : null}
      {!status.notificationsGranted ? (
        <p className="text-sm text-muted">{t('kitchen.station.bg.notificationsHidden')}</p>
      ) : null}
      {!status.ignoringBatteryOptimizations ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-warning">{t('kitchen.station.bg.batteryHint')}</p>
          <Button
            variant="secondary"
            icon={<BatteryWarning aria-hidden size={18} />}
            onClick={() => void openBatteryOptimizationSettings()}
          >
            {t('kitchen.station.bg.battery')}
          </Button>
        </div>
      ) : null}
      <p className="text-sm text-muted">{t('stationPair.pairedHint')}</p>
      <Button variant="ghost" icon={<KeyRound aria-hidden size={18} />} onClick={onAgain}>
        {t('stationPair.rePair')}
      </Button>
    </section>
  );
}
