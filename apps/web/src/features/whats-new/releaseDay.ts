import { studioDate } from '@shared/studioTime';

/**
 * The day a studio's features are checked against (packages/shared/src/releases.ts): today, in the
 * studio's time zone. Kept in its own file so tests can name the day: they run as if every feature
 * has arrived (src/test/setup.ts), and a test of the screen before a feature arrives sets an
 * earlier day itself, so no test changes on the 1st of a month (1 Jan 2027: 13 test files did).
 */
export function releaseDay(): string {
  return studioDate();
}
