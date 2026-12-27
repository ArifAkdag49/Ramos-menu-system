/** Ad üst sınırı: fişte kalem altı satırına ve garson panelindeki düğmeye sığsın. */
export const QUICK_NAME_MAX = 60;

/** Baştaki/sondaki ve art arda boşluklar tek boşluğa iner. */
export const cleanName = (s: string): string => s.trim().replace(/\s+/g, ' ');

/** Büyük/küçük harf ve boşluk farkı sayılmadan aynı ad mı? */
export const sameName = (a: string, b: string): boolean =>
  cleanName(a).toLocaleLowerCase('de-DE') === cleanName(b).toLocaleLowerCase('de-DE');

export type NameError = 'required' | 'too_long' | 'taken';

/** Almanca ad zorunludur (fişe o basılır); aynı listede aynı ad iki kez olmaz. */
export function nameError(name: string, existing: readonly string[]): NameError | null {
  const n = cleanName(name);
  if (!n) return 'required';
  if (n.length > QUICK_NAME_MAX) return 'too_long';
  return existing.some((e) => sameName(e, n)) ? 'taken' : null;
}
