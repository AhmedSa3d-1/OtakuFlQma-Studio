import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatSeasonReleaseDateAr,
  getCountdownParts,
  getSeasonReleaseDate,
} from './season.ts';

describe('season release date & countdown helpers', () => {
  it('maps each season key to its canonical UTC release date', () => {
    assert.equal(getSeasonReleaseDate('WINTER_2027').toISOString(), '2027-01-01T00:00:00.000Z');
    assert.equal(getSeasonReleaseDate('SPRING_2027').toISOString(), '2027-04-01T00:00:00.000Z');
    assert.equal(getSeasonReleaseDate('SUMMER_2027').toISOString(), '2027-07-01T00:00:00.000Z');
    assert.equal(getSeasonReleaseDate('FALL_2027').toISOString(), '2027-10-01T00:00:00.000Z');
  });

  it('formats Arabic season release dates accurately', () => {
    assert.equal(formatSeasonReleaseDateAr('WINTER_2027'), '1 يناير 2027');
    assert.equal(formatSeasonReleaseDateAr('SPRING_2027'), '1 أبريل 2027');
    assert.equal(formatSeasonReleaseDateAr('SUMMER_2027'), '1 يوليو 2027');
    assert.equal(formatSeasonReleaseDateAr('FALL_2027'), '1 أكتوبر 2027');
  });

  it('computes days, hours, minutes, and seconds for a future release date', () => {
    const target = getSeasonReleaseDate('WINTER_2027');
    const offsetMs =
      5 * 86400 * 1000 + 12 * 3600 * 1000 + 34 * 60 * 1000 + 56 * 1000;
    const parts = getCountdownParts(target, target.getTime() - offsetMs);

    assert.equal(parts.isLive, false);
    assert.equal(parts.days, 5);
    assert.equal(parts.hours, 12);
    assert.equal(parts.minutes, 34);
    assert.equal(parts.seconds, 56);
    assert.equal(parts.totalMs, offsetMs);
  });

  it('marks countdown as live with zeros once release date has arrived or passed', () => {
    const target = getSeasonReleaseDate('WINTER_2027');

    const atExactStart = getCountdownParts(target, target.getTime());
    assert.equal(atExactStart.isLive, true);
    assert.equal(atExactStart.days, 0);
    assert.equal(atExactStart.hours, 0);
    assert.equal(atExactStart.minutes, 0);
    assert.equal(atExactStart.seconds, 0);

    const afterStart = getCountdownParts(target, target.getTime() + 60_000);
    assert.equal(afterStart.isLive, true);
    assert.equal(afterStart.totalMs, 0);
  });
});
