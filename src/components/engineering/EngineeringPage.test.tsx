import { describe, expect, it } from 'vitest';
import { parseEngineeringRoute } from './EngineeringPage';

describe('engineering routes', () => {
  it('routes hardware inventory and flight paths to the hardware workspace', () => {
    expect(parseEngineeringRoute('/engineering/hardware/inventory')).toEqual({ kind: 'hardware', section: 'inventory' });
    expect(parseEngineeringRoute('/engineering/hardware/flights')).toEqual({ kind: 'hardware', section: 'flights' });
    expect(parseEngineeringRoute('/engineering/hardware/builds')).toEqual({ kind: 'hardware', section: 'builds' });
    expect(parseEngineeringRoute('/engineering/hardware/stations')).toEqual({ kind: 'hardware', section: 'stations' });
    expect(parseEngineeringRoute('/engineering/hardware/safety')).toEqual({ kind: 'hardware', section: 'safety' });
    expect(parseEngineeringRoute('/engineering/hardware')).toEqual({ kind: 'hardware', section: 'flights' });
    expect(parseEngineeringRoute('/engineering/hardware/unknown')).toEqual({ kind: 'hardware', section: 'flights' });
  });

  it('preserves existing discipline and review routes', () => {
    expect(parseEngineeringRoute('/engineering/mechanical')).toEqual({ kind: 'list', discipline: 'mechanical' });
    expect(parseEngineeringRoute('/engineering/review/review-1')).toEqual({ kind: 'review', id: 'review-1' });
  });
});
