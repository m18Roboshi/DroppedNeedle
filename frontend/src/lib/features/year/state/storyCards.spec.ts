import { describe, expect, it } from 'vitest';
import type { YearReview } from '../queries/year.svelte';
import { storyCards } from './storyCards';

const base: YearReview = {
	year: 2026,
	zone: 'UTC',
	state: 'complete',
	first_day: '2026-01-01',
	last_day: '2026-12-31',
	plays: 50,
	plays_without_length: 0,
	listened_ms: 3 * 3_600_000,
	artists: 6,
	days_played: 9,
	months: [],
	top_albums: [],
	top_artists: [],
	top_songs: [],
	new_artists: null
};

describe('storyCards', () => {
	it('gives a year under the minimum no story', () => {
		expect(storyCards({ ...base, state: 'too_few_plays' })).toEqual([]);
	});

	it('leaves out the parts the page would leave out, and ends on the summary', () => {
		const keys = storyCards(base).map((card) => card.key);
		expect(keys).toEqual(['intro', 'hours', 'summary']);
	});

	it('takes a streak of one day as no run', () => {
		const review = {
			...base,
			longest_streak: { days: 1, first_day: '2026-03-01', last_day: '2026-03-01' }
		};
		expect(storyCards(review).map((card) => card.key)).not.toContain('streak');
	});
});
