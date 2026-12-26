// media.ts pulls in native modules; only the pure resize rule is tested here.
import { resizeFor } from '../media';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000000' }));
jest.mock('expo-image-manipulator', () => ({ ImageManipulator: {}, SaveFormat: { JPEG: 'jpeg' } }));
jest.mock('expo-image-picker', () => ({}));

describe('resizeFor', () => {
  it('leaves small images alone', () => {
    expect(resizeFor(1200, 900)).toBeNull();
    expect(resizeFor(1600, 1600)).toBeNull();
  });
  it('shrinks the longest side to 1600', () => {
    expect(resizeFor(4000, 3000)).toEqual({ width: 1600 });
    expect(resizeFor(1080, 2400)).toEqual({ height: 1600 });
    expect(resizeFor(3000, 3000)).toEqual({ width: 1600 });
  });
  it('ignores unknown sizes', () => {
    expect(resizeFor(0, 0)).toBeNull();
    expect(resizeFor(Number.NaN, 2000)).toBeNull();
  });
});
