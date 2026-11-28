import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

// Rota tablosu sınanıyor, ekranların kendisi değil: bölüm parçaları ve giriş ekranı sahte.
vi.mock('./routeChunks', () => ({
  WaiterRoute: () => null,
  KitchenRoute: () => null,
  PublicMenuRoute: () => null,
  TimeclockRoute: () => null,
  StationPairRoute: () => null,
  AdminRoute: () => null,
}));
vi.mock('../features/auth/LoginPage', () => ({ LoginPage: () => null }));

import { router } from './router';
import { RoleGate } from './RoleGate';
import {
  AdminRoute,
  KitchenRoute,
  PublicMenuRoute,
  StationPairRoute,
  TimeclockRoute,
  WaiterRoute,
} from './routeChunks';

const elementAt = (path: string): ReactElement<{ children?: ReactElement }> =>
  router.routes.find((r) => r.path === path)?.element as ReactElement<{
    children?: ReactElement;
  }>;

/**
 * R94 — bölümler ayrı parçalara taşındı. Bir ekranın yolu bu taşıma sırasında sessizce düşerse
 * kimse fark etmez: tablo burada tek tek doğrulanır.
 */
describe('router — rota tablosu', () => {
  it('her bölümün yolu yerinde', () => {
    expect(router.routes.map((r) => r.path)).toEqual([
      '/login',
      '/menu',
      '/mesai',
      '/mesai/bagla/:code',
      '/mesai/:qr',
      '/istasyon',
      '/waiter/*',
      '/kitchen',
      '/admin/*',
      '/',
      '*',
    ]);
  });

  it('bölüm yolları kendi parçasını çizer', () => {
    expect((elementAt('/menu').type as unknown) === PublicMenuRoute).toBe(true);
    for (const [path, Chunk] of [
      ['/waiter/*', WaiterRoute],
      ['/kitchen', KitchenRoute],
      ['/admin/*', AdminRoute],
    ] as const) {
      const child = elementAt(path).props.children as ReactElement;
      expect((child.type as unknown) === Chunk).toBe(true);
    }
  });

  it('yetki kapısı parçanın DIŞINDA: rolü uymayan cihaz parçayı indirmez', () => {
    for (const path of ['/waiter/*', '/kitchen', '/admin/*'])
      expect((elementAt(path).type as unknown) === RoleGate).toBe(true);
  });

  it('giriş ve müşteri menüsü kapısız kalır', () => {
    expect((elementAt('/login').type as unknown) === RoleGate).toBe(false);
    expect((elementAt('/menu').type as unknown) === RoleGate).toBe(false);
  });

  it('mesai okutma sayfası girişsiz ve kendi parçasında (0020)', () => {
    for (const path of ['/mesai', '/mesai/bagla/:code', '/mesai/:qr'])
      expect((elementAt(path).type as unknown) === TimeclockRoute).toBe(true);
  });

  it('istasyon kod eşleştirme sayfası girişsiz ve kendi parçasında (0021)', () => {
    expect((elementAt('/istasyon').type as unknown) === StationPairRoute).toBe(true);
  });

  it('garson rotası `/waiter/*`: alt yollar bölümün kendi içinde çözülür', () => {
    // Eskiden `table/:tableId/order` üst düzeyde ayrı bir rotaydı; artık `WaiterApp` içinde.
    expect(router.routes.some((r) => r.path?.startsWith('/waiter/table'))).toBe(false);
  });
});
