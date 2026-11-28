import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Sunucuya ASLA gidilmez: RPC'ler sahte. Düz anahtarın yalnız yerel eklentiye verildiği ölçülür.
const h = vi.hoisted(() => ({ callRpc: vi.fn() }));
vi.mock('../../lib/rpc', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/rpc')>()),
  callRpc: h.callRpc,
}));

import { RpcError } from '../../lib/rpc';
import { __resetBackgroundStationForTests, STATION_BG_DEVICE_KEY } from './backgroundStation';
import {
  __resetPairStationForTests,
  formatPairCode,
  hasPendingPair,
  normalizePairCode,
  pairStationWithCode,
  retryPendingPair,
} from './pairStation';

type W = Window & { Capacitor?: unknown };

const TOKEN = 'c3'.repeat(32);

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
  ...over,
});

function app(over: Record<string, unknown> = {}, st: Record<string, unknown> = {}) {
  const plugin = {
    send: vi.fn(),
    status: vi.fn(),
    getBackgroundStation: vi.fn(async () => status(st)),
    startBackgroundStation: vi.fn(async () => ({ ok: true })),
    stopBackgroundStation: vi.fn(async () => ({ ok: true })),
    ...over,
  };
  (window as W).Capacitor = { isNativePlatform: () => true, Plugins: { RamosPrinter: plugin } };
  return plugin;
}

beforeEach(() => {
  h.callRpc.mockReset();
  localStorage.clear();
  __resetBackgroundStationForTests();
  __resetPairStationForTests();
});

afterEach(() => {
  delete (window as W).Capacitor;
});

describe('kod biçimi', () => {
  it('büyük harfe çevirir, tire/boşluk atar, 8 karakterde keser', () => {
    expect(normalizePairCode(' abcd-ef23 ')).toBe('ABCDEF23');
    expect(normalizePairCode('ab cd ef 23 45')).toBe('ABCDEF23');
    expect(normalizePairCode('ığ!?')).toBe('I'); // Türkçe küçük "ı" → I; harf/rakam dışı atılır
  });

  it('dördüncü karakterden sonra tire gösterir', () => {
    expect(formatPairCode('abc')).toBe('ABC');
    expect(formatPairCode('abcd')).toBe('ABCD');
    expect(formatPairCode('abcde')).toBe('ABCD-E');
    expect(formatPairCode('abcdef23')).toBe('ABCD-EF23');
  });
});

describe('pairStationWithCode', () => {
  it('kodu doğrular, anahtarı yalnız yerel hizmete verir, cihaz kimliğini saklar', async () => {
    const plugin = app();
    h.callRpc.mockResolvedValueOnce({ result: 'ok', id: 'dev-1', token: TOKEN });

    expect(await pairStationWithCode('abcd-ef23')).toEqual({ ok: true });

    expect(h.callRpc).toHaveBeenCalledTimes(1);
    expect(h.callRpc).toHaveBeenCalledWith('station_pair', {
      p_code: 'ABCDEF23',
      p_name: expect.stringContaining('Android'),
    });
    expect(plugin.startBackgroundStation).toHaveBeenCalledWith({
      feedUrl: 'http://127.0.0.1:54321/functions/v1/station-feed',
      token: TOKEN,
      deviceId: 'dev-1',
    });
    expect(localStorage.getItem(STATION_BG_DEVICE_KEY)).toBe('dev-1');
    // Düz anahtar tarayıcı deposuna yazılmaz.
    expect(JSON.stringify({ ...localStorage })).not.toContain(TOKEN);
    expect(hasPendingPair()).toBe(false);
  });

  it('eksik kod sunucuya gitmez', async () => {
    app();
    expect(await pairStationWithCode('abc')).toEqual({ ok: false, reason: 'bad_code' });
    expect(h.callRpc).not.toHaveBeenCalled();
  });

  it.each(['bad_code', 'rate_limited'] as const)('sunucu %s derse hizmet başlatılmaz', async (result) => {
    const plugin = app();
    h.callRpc.mockResolvedValueOnce({ result });
    expect(await pairStationWithCode('ABCDEF23')).toEqual({ ok: false, reason: result });
    expect(plugin.startBackgroundStation).not.toHaveBeenCalled();
    expect(localStorage.getItem(STATION_BG_DEVICE_KEY)).toBeNull();
  });

  it('ağ hatası ve beklenmeyen yanıt ayrı bildirilir', async () => {
    const plugin = app();
    h.callRpc.mockRejectedValueOnce(new RpcError('network'));
    expect(await pairStationWithCode('ABCDEF23')).toEqual({ ok: false, reason: 'network' });
    h.callRpc.mockRejectedValueOnce(new RpcError('unknown', 'PGRST202'));
    expect(await pairStationWithCode('ABCDEF23')).toEqual({ ok: false, reason: 'unknown' });
    h.callRpc.mockResolvedValueOnce({ result: 'ok', id: 'dev-1' }); // anahtar yok
    expect(await pairStationWithCode('ABCDEF23')).toEqual({ ok: false, reason: 'unknown' });
    expect(plugin.startBackgroundStation).not.toHaveBeenCalled();
  });

  it('tarayıcıda / eski uygulamada: desteklenmiyor, kod harcanmaz', async () => {
    expect(await pairStationWithCode('ABCDEF23')).toEqual({ ok: false, reason: 'unsupported' });
    (window as W).Capacitor = { isNativePlatform: () => true, Plugins: { RamosPrinter: { send: vi.fn() } } };
    __resetBackgroundStationForTests();
    expect(await pairStationWithCode('ABCDEF23')).toEqual({ ok: false, reason: 'unsupported' });
    expect(h.callRpc).not.toHaveBeenCalled();
  });

  it('hizmet başlamazsa kayıt bellekte kalır; yeniden deneme yeni kod istemez', async () => {
    const start = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: 'start_failed', message: 'boom' })
      .mockResolvedValueOnce({ ok: true });
    app({ startBackgroundStation: start });
    h.callRpc.mockResolvedValueOnce({ result: 'ok', id: 'dev-1', token: TOKEN });

    expect(await pairStationWithCode('ABCDEF23')).toEqual({
      ok: false,
      reason: 'start_failed',
      message: 'boom',
    });
    expect(hasPendingPair()).toBe(true);

    expect(await retryPendingPair()).toEqual({ ok: true });
    expect(start).toHaveBeenLastCalledWith(expect.objectContaining({ token: TOKEN, deviceId: 'dev-1' }));
    expect(h.callRpc).toHaveBeenCalledTimes(1); // ikinci kez station_pair çağrılmadı
    expect(hasPendingPair()).toBe(false);
  });

  it('bekleyen kayıt yokken yeniden deneme bir şey yapmaz', async () => {
    const plugin = app();
    expect(await retryPendingPair()).toEqual({ ok: false, reason: 'unknown' });
    expect(plugin.startBackgroundStation).not.toHaveBeenCalled();
  });

  it('cihazda eski kayıt varsa yenisi başladıktan sonra silinmeye çalışılır; silinemese de başarı', async () => {
    app({}, { enabled: true, running: true, deviceId: 'old-1' });
    localStorage.setItem(STATION_BG_DEVICE_KEY, 'old-1');
    h.callRpc
      .mockResolvedValueOnce({ result: 'ok', id: 'dev-2', token: TOKEN })
      .mockRejectedValueOnce(new RpcError('not_authorized')); // oturum yok: silinemez

    expect(await pairStationWithCode('ABCDEF23')).toEqual({ ok: true });
    expect(h.callRpc).toHaveBeenNthCalledWith(2, 'revoke_station_device', { p_id: 'old-1' });
    expect(localStorage.getItem(STATION_BG_DEVICE_KEY)).toBe('dev-2');
  });
});
