import { describe, expect, it } from 'vitest';
import { cleanName, nameError, QUICK_NAME_MAX } from './quickAddLogic';

describe('quickAddLogic', () => {
  it('ad temizlenir; boş, uzun ve aynı ad reddedilir', () => {
    expect(cleanName('  BBQ   Soße ')).toBe('BBQ Soße');
    expect(nameError('   ', [])).toBe('required');
    expect(nameError('x'.repeat(QUICK_NAME_MAX + 1), [])).toBe('too_long');
    expect(nameError(' knoblauch ', ['Knoblauch'])).toBe('taken');
    expect(nameError('Soße', ['SOSSE'])).toBeNull();
    expect(nameError('Gurken', ['Tomaten'])).toBeNull();
  });
});
