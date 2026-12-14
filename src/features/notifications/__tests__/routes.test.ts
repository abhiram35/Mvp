import { routeToPath } from '../routes';
import { parseInternalRoute } from '../../../lib/links';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

describe('routeToPath', () => {
  it('substitutes the id and keeps other params as a query', () => {
    expect(routeToPath({ pathname: '/clips/[id]', params: { id: 'abc-1' } })).toBe('/clips/abc-1');
    expect(routeToPath({ pathname: '/scrims', params: { tab: 'tournaments' } })).toBe('/scrims?tab=tournaments');
    expect(routeToPath({ pathname: '/lobby' })).toBe('/lobby');
  });
  it('yields paths the allow-list accepts, and rejects hostile ids', () => {
    expect(parseInternalRoute(routeToPath({ pathname: '/user/[id]', params: { id: 'b3f1' } }))).toBe('/user/b3f1');
    expect(parseInternalRoute(routeToPath({ pathname: '/user/[id]', params: { id: '../../x' } }))).toBeNull();
  });
});
