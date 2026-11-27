import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseStateRow, parseStates, parseTrackPath } from '../src/opensky/parse';

describe('parse OpenSky state vectors', () => {
  // 공식 README 예시 행 (sensors=null, category 없음)
  const row = ['4240eb', 'UTA716  ', 'United Kingdom', 1507202967, 1507202981, 37.4429, 55.6265, 609.6, true, 92.52, 281.87, -3.25, null, null, '4325', false, 0];

  it('maps every documented index', () => {
    const a = parseStateRow(row);
    assert.ok(a);
    assert.equal(a.icao24, '4240eb');
    assert.equal(a.callsign, 'UTA716'); // 공백 제거
    assert.equal(a.country, 'United Kingdom');
    assert.equal(a.timePosition, 1507202967);
    assert.equal(a.lastContact, 1507202981);
    assert.equal(a.lon, 37.4429); // index 5 = longitude
    assert.equal(a.lat, 55.6265); // index 6 = latitude
    assert.equal(a.baroAltitude, 609.6);
    assert.equal(a.onGround, true);
    assert.equal(a.velocity, 92.52);
    assert.equal(a.track, 281.87);
    assert.equal(a.verticalRate, -3.25);
    assert.equal(a.geoAltitude, null);
    assert.equal(a.squawk, '4325');
    assert.equal(a.spi, false);
    assert.equal(a.positionSource, 0);
    assert.equal(a.category, null);
  });

  it('reads category (index 17) when extended=1', () => {
    const a = parseStateRow([...row, 4]);
    assert.equal(a?.category, 4);
  });

  it('skips rows without a position and tolerates null callsign', () => {
    const noPos = [...row];
    noPos[5] = null;
    assert.equal(parseStateRow(noPos), null);
    const noCs = [...row];
    noCs[1] = null;
    assert.equal(parseStateRow(noCs)?.callsign, null);
    assert.equal(parseStates(null).length, 0);
    assert.equal(parseStates([row, noPos, 'junk']).length, 1);
  });

  it('parses track waypoints [time, lat, lon, alt, track, onGround]', () => {
    const path = parseTrackPath([
      [1700000000, 37.1, 126.9, 3000, 45, false],
      [1700000060, null, 127, 3100, 46, false],
    ]);
    assert.equal(path.length, 1);
    assert.deepEqual(path[0], { time: 1700000000, lat: 37.1, lon: 126.9, baroAltitude: 3000, track: 45, onGround: false });
  });
});
