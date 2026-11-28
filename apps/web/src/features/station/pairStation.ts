import { callRpc, RpcError } from '../../lib/rpc';
import {
  nativePlugin,
  type BackgroundStationStartError,
  type BackgroundStationStartResult,
} from '../../native/capacitor';
import {
  detectBackgroundSupport,
  readBackgroundStatus,
  readDeviceId,
  revokeDevice,
  stationDeviceName,
  stationFeedUrl,
  writeDeviceId,
} from './backgroundStation';

/**
 * Yazıcı istasyonunu KODLA eşleştirme (0021) — giriş yapmadan.
 *
 * Admin panelden (ya da destek tarafından) üretilen tek kullanımlık kod `/istasyon` sayfasına yazılır.
 * `station_pair` cihaz kaydını oluşturup düz anahtarı bir kez döndürür; anahtar DOĞRUDAN yerel hizmete
 * verilir (`startBackgroundStation`) ve web tarafında saklanmaz. Sonrası Mutfak ekranındaki anahtarla
 * açılan istasyonla aynıdır (`backgroundStation.ts`): aynı hizmet, aynı `station-feed`.
 */

/** Kod 8 karakterdir; ekranda `ABCD-EF23` biçiminde gösterilir. */
export const PAIR_CODE_LENGTH = 8;

/** Girilen metni koda indirger: büyük harf, yalnız harf ve rakam, en çok 8 karakter. */
export function normalizePairCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, PAIR_CODE_LENGTH);
}

/** Yazarken gösterilen biçim: dördüncü karakterden sonra tire. */
export function formatPairCode(input: string): string {
  const c = normalizePairCode(input);
  return c.length > 4 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}

export type PairStationResult =
  | { ok: true }
  | { ok: false; reason: 'unsupported' | 'bad_code' | 'rate_limited' | 'network' | 'unknown' }
  | { ok: false; reason: BackgroundStationStartError; message?: string };

/**
 * Kod harcandı ama hizmet başlatılamadıysa kayıt yalnız BELLEKTE tutulur: "yeniden dene" yeni kod
 * istemez. Sayfa kapanırsa kaybolur (o zaman yeni kod gerekir; sahipsiz kayıt Admin'den kaldırılır).
 */
let pending: { id: string; token: string } | null = null;

export function hasPendingPair(): boolean {
  return pending !== null;
}

async function startWith(reg: { id: string; token: string }): Promise<PairStationResult> {
  const p = nativePlugin('RamosPrinter');
  if (typeof p?.startBackgroundStation !== 'function') return { ok: false, reason: 'unsupported' };
  // Kimlik hizmet başlamadan yazılır (Mutfak ekranındaki anahtarla aynı sıra).
  writeDeviceId(reg.id);
  let started: BackgroundStationStartResult;
  try {
    started = (await p.startBackgroundStation({
      feedUrl: stationFeedUrl(),
      token: reg.token,
      deviceId: reg.id,
    })) ?? { ok: false, error: 'start_failed' };
  } catch (e) {
    started = {
      ok: false,
      error: 'start_failed',
      message: e instanceof Error ? e.message : String(e),
    };
  }
  if (started.ok) {
    pending = null;
    return { ok: true };
  }
  pending = reg;
  return { ok: false, reason: started.error ?? 'start_failed', message: started.message };
}

/**
 * Kodu doğrular, cihazı kaydeder ve yerel hizmeti başlatır. Asla reddetmez.
 * Bu cihazda eski bir kayıt varsa (önceki eşleştirme) yenisi başladıktan sonra silinmeye çalışılır;
 * oturum yoksa silinemez, Admin listesinde "çevrimdışı" görünür ve oradan kaldırılır.
 */
export async function pairStationWithCode(code: string): Promise<PairStationResult> {
  if (!(await detectBackgroundSupport())) return { ok: false, reason: 'unsupported' };
  const normalized = normalizePairCode(code);
  if (normalized.length !== PAIR_CODE_LENGTH) return { ok: false, reason: 'bad_code' };

  const before = await readBackgroundStatus();
  const stale = new Set([before?.deviceId, readDeviceId()].filter((id): id is string => !!id));

  let raw: { result?: unknown; id?: unknown; token?: unknown } | null;
  try {
    raw = await callRpc<typeof raw>('station_pair', {
      p_code: normalized,
      p_name: stationDeviceName(),
    });
  } catch (e) {
    return { ok: false, reason: e instanceof RpcError && e.key === 'network' ? 'network' : 'unknown' };
  }
  if (raw?.result === 'bad_code' || raw?.result === 'rate_limited')
    return { ok: false, reason: raw.result };
  if (raw?.result !== 'ok' || typeof raw.id !== 'string' || typeof raw.token !== 'string' || !raw.token)
    return { ok: false, reason: 'unknown' };

  const res = await startWith({ id: raw.id, token: raw.token });
  if (res.ok) {
    stale.delete(raw.id);
    for (const id of stale) await revokeDevice(id);
  }
  return res;
}

/** Hizmet başlatılamadıysa aynı kayıtla yeniden dener; bekleyen kayıt yoksa `unknown`. */
export async function retryPendingPair(): Promise<PairStationResult> {
  if (!pending) return { ok: false, reason: 'unknown' };
  return startWith(pending);
}

/** Yalnız testler. */
export function __resetPairStationForTests(): void {
  pending = null;
}
