import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';

const h = vi.hoisted(() => ({ callRpc: vi.fn() }));
vi.mock('../../lib/rpc', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/rpc')>()),
  callRpc: h.callRpc,
}));

import { __resetBackgroundStationForTests } from './backgroundStation';
import { __resetPairStationForTests } from './pairStation';
import { StationPairPage } from './StationPairPage';

type W = Window & { Capacitor?: unknown };

const TOKEN = 'd4'.repeat(32);

const status = (over: Record<string, unknown> = {}) => ({
  enabled: false,
  running: false,
  deviceId: null,
  lastPrintedAt: null,
  printed: 0,
  lastError: null,
  reachable: null,
  lastPollAt: null,
  missingPrinter: false,
  route: 'station',
  notificationsGranted: true,
  ignoringBatteryOptimizations: true,
  ...over,
});

/** Yerel durum, `startBackgroundStation` başarılı olunca "açık"a döner (gerçek hizmet gibi). */
function app(initial: Record<string, unknown> = {}, start?: ReturnType<typeof vi.fn>) {
  let current = status(initial);
  const plugin = {
    send: vi.fn(),
    status: vi.fn(),
    getBackgroundStation: vi.fn(async () => current),
    startBackgroundStation:
      start ??
      vi.fn(async ({ deviceId }: { deviceId: string }) => {
        current = status({ enabled: true, running: true, deviceId });
        return { ok: true };
      }),
    stopBackgroundStation: vi.fn(async () => ({ ok: true })),
    openBatteryOptimizationSettings: vi.fn(async () => ({ ok: true })),
  };
  (window as W).Capacitor = { isNativePlatform: () => true, Plugins: { RamosPrinter: plugin } };
  return plugin;
}

const show = () =>
  render(
    <MemoryRouter>
      <StationPairPage />
    </MemoryRouter>,
  );

describe('StationPairPage', () => {
  beforeAll(() => {
    void i18n.changeLanguage('tr');
  });
  beforeEach(() => {
    h.callRpc.mockReset();
    localStorage.clear();
    __resetBackgroundStationForTests();
    __resetPairStationForTests();
  });
  afterEach(() => {
    delete (window as W).Capacitor;
  });

  it('tarayıcıda: eşleştirme formu yok, yalnız açıklama', async () => {
    show();
    expect(await screen.findByText(/yalnız Ramo's Android uygulamasında çalışır/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Eşleştirme kodu')).toBeNull();
    expect(screen.getByRole('link', { name: 'Giriş ekranına dön' })).toHaveAttribute('href', '/login');
  });

  it('kod yazılır (tire kendiliğinden), eşleşince durum kartı görünür', async () => {
    const user = userEvent.setup();
    const plugin = app();
    h.callRpc.mockResolvedValueOnce({ result: 'ok', id: 'dev-1', token: TOKEN });
    show();

    const input = await screen.findByLabelText('Eşleştirme kodu');
    const submit = screen.getByRole('button', { name: 'Eşleştir' });
    expect(submit).toBeDisabled();
    await user.type(input, 'abcdef23');
    expect(input).toHaveValue('ABCD-EF23');
    expect(submit).toBeEnabled();

    await user.click(submit);
    expect(await screen.findByText('Bu cihaz yazıcı istasyonu')).toBeInTheDocument();
    expect(h.callRpc).toHaveBeenCalledWith('station_pair', expect.objectContaining({ p_code: 'ABCDEF23' }));
    expect(plugin.startBackgroundStation).toHaveBeenCalledWith(
      expect.objectContaining({ token: TOKEN, deviceId: 'dev-1' }),
    );
    expect(screen.getByText('Açık')).toBeInTheDocument();
    expect(screen.queryByLabelText('Eşleştirme kodu')).toBeNull();
  });

  it('geçersiz kod: uyarı gösterilir, form kalır', async () => {
    const user = userEvent.setup();
    app();
    h.callRpc.mockResolvedValueOnce({ result: 'bad_code' });
    show();
    await user.type(await screen.findByLabelText('Eşleştirme kodu'), 'ZZZZ9999');
    await user.click(screen.getByRole('button', { name: 'Eşleştir' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Kod geçersiz, kullanılmış ya da süresi dolmuş/);
    expect(screen.getByLabelText('Eşleştirme kodu')).toBeInTheDocument();
  });

  it('çok fazla hatalı deneme: bekleme uyarısı', async () => {
    const user = userEvent.setup();
    app();
    h.callRpc.mockResolvedValueOnce({ result: 'rate_limited' });
    show();
    await user.type(await screen.findByLabelText('Eşleştirme kodu'), 'ZZZZ9999');
    await user.click(screen.getByRole('button', { name: 'Eşleştir' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/15 dakika sonra/);
  });

  it('hizmet başlamazsa "yeniden başlat" aynı kayıtla dener', async () => {
    const user = userEvent.setup();
    let current = status();
    const start = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: 'start_failed', message: 'boom' })
      .mockImplementationOnce(async () => {
        current = status({ enabled: true, running: true, deviceId: 'dev-1' });
        return { ok: true };
      });
    const plugin = app({}, start);
    plugin.getBackgroundStation.mockImplementation(async () => current);
    h.callRpc.mockResolvedValueOnce({ result: 'ok', id: 'dev-1', token: TOKEN });
    show();

    await user.type(await screen.findByLabelText('Eşleştirme kodu'), 'ABCDEF23');
    await user.click(screen.getByRole('button', { name: 'Eşleştir' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/başlatılamadı \(boom\)/);

    await user.click(screen.getByRole('button', { name: 'Hizmeti yeniden başlat' }));
    expect(await screen.findByText('Bu cihaz yazıcı istasyonu')).toBeInTheDocument();
    expect(h.callRpc).toHaveBeenCalledTimes(1);
  });

  it('zaten istasyon olan cihaz: durum, yazıcı sorunu ve pil uyarısı; yeni kod isteğe bağlı', async () => {
    const user = userEvent.setup();
    const plugin = app({
      enabled: true,
      running: true,
      deviceId: 'dev-1',
      reachable: false,
      printed: 12,
      lastError: 'offline: connect timeout',
      ignoringBatteryOptimizations: false,
    });
    show();

    expect(await screen.findByText('Bu cihaz yazıcı istasyonu')).toBeInTheDocument();
    expect(screen.getByText('Yazıcıya ulaşılamıyor')).toBeInTheDocument();
    expect(screen.getByText('Basılan fiş: 12')).toBeInTheDocument();
    expect(screen.getByText(/Yazıcıya ulaşılamıyor — kablosunu kontrol et/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Eşleştirme kodu')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Pil kısıtlamasını kaldır' }));
    expect(plugin.openBatteryOptimizationSettings).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Yeni kodla yeniden eşleştir' }));
    expect(screen.getByLabelText('Eşleştirme kodu')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByLabelText('Eşleştirme kodu')).toBeNull());
  });
});
