/** Formatting and rate helpers shared by every scoreboard surface. */

/** `27` legal balls with 6-ball overs → `"4.3"`. */
export function oversLabel(legalBalls: number, ballsPerOver = 6): string {
  const overs = Math.floor(legalBalls / ballsPerOver);
  const balls = legalBalls % ballsPerOver;
  return `${overs}.${balls}`;
}

/** Overs as a true decimal for rate maths: `27` balls → `4.5`. */
export function oversDecimal(legalBalls: number, ballsPerOver = 6): number {
  return legalBalls / ballsPerOver;
}

/** Runs per over, or `null` before a legal ball has been bowled. */
export function runRate(runs: number, legalBalls: number, ballsPerOver = 6): number | null {
  if (legalBalls <= 0) return null;
  return (runs / legalBalls) * ballsPerOver;
}

export function strikeRate(runs: number, balls: number): number | null {
  if (balls <= 0) return null;
  return (runs / balls) * 100;
}

export function economy(runs: number, legalBalls: number, ballsPerOver = 6): number | null {
  return runRate(runs, legalBalls, ballsPerOver);
}

export function formatRate(value: number | null, digits = 2): string {
  return value === null || !Number.isFinite(value) ? "-" : value.toFixed(digits);
}

/** `"142/6"` style score, or `"142"` when all out with no wicket info needed. */
export function scoreLabel(runs: number, wickets: number): string {
  return `${runs}/${wickets}`;
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
