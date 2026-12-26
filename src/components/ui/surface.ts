import { createContext, useContext } from 'react';

/**
 * Which surface the content sits on, so tonal controls (secondary buttons) pick a tone that stays
 * visible without every screen passing a prop. Cards provide it; the screen background is 'base'.
 */
export type SurfaceLevel = 'base' | 'raised' | 'high';

export const SurfaceContext = createContext<SurfaceLevel>('base');

export function useSurfaceLevel(): SurfaceLevel {
  return useContext(SurfaceContext);
}
