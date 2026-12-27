import path from 'node:path';

/** The folder with lessons, games and days that the tests look at. The branch `lessons` sets its own. */
export const lessons = path.resolve(process.env.COACH_LESSONS ?? 'content');
export const coursesDir = path.join(lessons, 'courses');
