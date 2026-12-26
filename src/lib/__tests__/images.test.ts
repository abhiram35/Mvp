// images.ts pulls in a native module; only the pure resize rule is tested here.
import { resizeFor } from '../images';

jest.mock('expo-image-manipulator', () => ({ ImageManipulator: {}, SaveFormat: { JPEG: 'jpeg' } }));

describe('resizeFor', () => {
  it('leaves small images alone', () => {
    expect(resizeFor(1200, 900, 1600)).toBeNull();
    expect(resizeFor(1600, 1600, 1600)).toBeNull();
  });
  it('shrinks the longest side to 1600', () => {
    expect(resizeFor(4000, 3000, 1600)).toEqual({ width: 1600 });
    expect(resizeFor(1080, 2400, 1600)).toEqual({ height: 1600 });
    expect(resizeFor(3000, 3000, 1600)).toEqual({ width: 1600 });
  });
  it('ignores unknown sizes', () => {
    expect(resizeFor(0, 0, 1600)).toBeNull();
    expect(resizeFor(Number.NaN, 2000, 1600)).toBeNull();
  });
});
