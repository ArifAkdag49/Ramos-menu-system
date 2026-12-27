import { sameName } from './quickAddLogic';

export type GroupErrorKey = 'min_gt_max' | 'min_gt_options' | 'max_gt_options';

/**
 * Seçim grubunun kuralları kendi içinde tutarlı mı? Tutarsız bir grup garson ekranını kilitler:
 * "en az 5 seç" diyen ama 4 seçeneği olan grupta "Sepete ekle" hiçbir zaman açılmaz. Bu yüzden
 * kaydetmeden **önce** burada yakalanır.
 *
 * Sıra önemli: min > max en temel çelişkidir, sonra min, sonra max seçenek sayısıyla karşılaştırılır.
 */
export function validateGroup(
  g: { min_select: number; max_select: number },
  activeOptionCount: number,
): GroupErrorKey | null {
  if (g.min_select > g.max_select) return 'min_gt_max';
  if (g.min_select > activeOptionCount) return 'min_gt_options';
  if (g.max_select > activeOptionCount) return 'max_gt_options';
  return null;
}

/**
 * Sürükle-bırak sonrası yeni `sort` değerleri. `fromId` öğesi `toId`'nin **özgün** yerine taşınır
 * (dnd-kit'in `arrayMove` davranışı), sonra tüm liste 10'un katlarıyla yeniden numaralanır —
 * araya sonradan el ile satır sıkıştırmak gerekirse boşluk kalsın diye.
 *
 * Taşıma yoksa (aynı öğe ya da bulunamayan id) boş dizi döner: çağıran boşuna yazma yapmaz.
 */
export function reorder<T extends { id: string }>(
  list: T[],
  fromId: string,
  toId: string,
): { id: string; sort: number }[] {
  const from = list.findIndex((x) => x.id === fromId);
  const to = list.findIndex((x) => x.id === toId);
  if (from < 0 || to < 0 || from === to) return [];
  const next = [...list];
  const [moved] = next.splice(from, 1);
  if (!moved) return [];
  next.splice(to, 0, moved);
  return next.map((x, i) => ({ id: x.id, sort: (i + 1) * 10 }));
}

/**
 * `slug` sütunları `not null unique`; kullanıcı onları hiç görmez, adından üretilir. Türkçe ve
 * Almanca harfler **elle** eşlenir: `ı`, `İ` ve `ß` normal Unicode ayrıştırmayla açılmaz ve
 * `toLocaleLowerCase` Türkçe yerelde "I"yı "ı" yapıp slug'ı bozardı — bu yüzden düz `toLowerCase`.
 */
const SLUG_MAP: Record<string, string> = {
  ß: 'ss', ı: 'i', İ: 'i', ş: 's', Ş: 's', ğ: 'g', Ğ: 'g', ç: 'c', Ç: 'c',
  ü: 'u', Ü: 'u', ö: 'o', Ö: 'o', ä: 'a', Ä: 'a',
};

export function slugify(s: string): string {
  return s
    .replace(/[ßıİşŞğĞçÇüÜöÖäÄ]/g, (c) => SLUG_MAP[c] ?? c)
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Ad boşsa ya da tümü aksan/işaretse slug boş kalır; benzersizliği korumak için kısa bir ek verilir. */
export const slugWithFallback = (name: string, seed: string): string => slugify(name) || `x-${seed.slice(0, 8)}`;

/**
 * Aç/kapat listesinde bir öğeyi ekler ya da çıkarır. Eklenen öğe sona değil, `order`daki yerine
 * girer: yanlışlıkla kapatılıp yeniden açılan malzeme fişte ve garson ekranında eski yerinde kalır.
 * `order`da olmayan seçili öğeler (ör. pasifleşmiş bir malzeme) olduğu gibi korunur.
 */
export function toggleInOrder(selected: string[], id: string, order: readonly string[]): string[] {
  if (selected.includes(id)) return selected.filter((x) => x !== id);
  const at = order.indexOf(id);
  const next = at < 0 ? -1 : selected.findIndex((x) => order.indexOf(x) > at);
  return next < 0 ? [...selected, id] : [...selected.slice(0, next), id, ...selected.slice(next)];
}

interface NamedVariant {
  id?: string;
  name_de: string;
  name_tr: string;
  is_active: boolean;
}

/**
 * Kaldırılmış bir çeşit aynı adla yeniden eklendiğinde yeni satır açılmaz, eski kayıt geri gelir:
 * `product_variants (product_id, name_de)` benzersizdir ve kaldırılan çeşit silinmediği için ikinci
 * kayıt `23505` ile reddedilirdi. Eski satırlar ekranda görünmediğinden bunu kullanıcı çözemezdi.
 */
export function reviveVariants<T extends NamedVariant>(variants: T[]): T[] {
  const revived = new Set<string>();
  const next = variants.map((v) => {
    if (v.id || !v.is_active) return v;
    const old = variants.find((o) => o.id && !o.is_active && !revived.has(o.id) && sameName(o.name_de, v.name_de));
    if (!old?.id) return v;
    revived.add(old.id);
    return { ...v, id: old.id, name_tr: v.name_tr || old.name_tr };
  });
  return next.filter((v) => v.is_active || !v.id || !revived.has(v.id));
}

/** Aynı adı taşıyan ikinci çeşit kaydedilemez; hatayı sunucudan önce satırın altında göstermek için. */
export const variantNameTaken = <T extends NamedVariant>(variants: T[], v: T): boolean =>
  variants.some((o) => o !== v && sameName(o.name_de, v.name_de));

export interface AllergenEntry {
  code: string;
  de: string;
  tr: string;
}

/**
 * `settings.allergen_legend` `jsonb`'dir, yani tip sistemi onu `Json` olarak verir. Şekli burada
 * doğrulanır: bozuk bir kayıt ürün editörünü çökertmek yerine yalnız alerjen çiplerini boş bırakır.
 */
export function readAllergenLegend(value: unknown): AllergenEntry[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((x) => {
    if (!x || typeof x !== 'object') return [];
    const e = x as Record<string, unknown>;
    return typeof e.code === 'string'
      ? [{ code: e.code, de: String(e.de ?? e.code), tr: String(e.tr ?? e.de ?? e.code) }]
      : [];
  });
}
