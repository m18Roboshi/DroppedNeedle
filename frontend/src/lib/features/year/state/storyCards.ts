// The year as a story: one card per fact, in the order a person taps
// through them. Built from the review the page already holds; a card whose
// part the page would leave out is left out here too.
import { albumArtworkPath, artistArtworkPath, coverPath } from '$lib/api/covers';
import { isValidMbid } from '$lib/utils/formatting';
import type { YearReview } from '../queries/year.svelte';
import {
	MIN_LIST,
	MIN_MONTHS,
	count,
	day,
	hours,
	monthName,
	weekday
} from '../components/yearFormat';

type Album = YearReview['top_albums'][number];
type Artist = YearReview['top_artists'][number];
type Song = YearReview['top_songs'][number];

/** A picture on a card: the app's own image route, or none for the placeholder. */
export interface StoryArt {
	path: string | null;
	/** Seeds the placeholder's colours. */
	seed: string;
	round: boolean;
}

export interface StoryRow {
	rank: number;
	name: string;
	sub: string;
}

export interface StoryCard {
	key: string;
	/** Which of the cover palette's colours the card is printed in, 1 to 7. */
	tone: number;
	kicker: string;
	headline: string;
	line?: string;
	art?: StoryArt;
	list?: StoryRow[];
}

const plural = (n: number, word: string) => `${count(n)} ${word}${n === 1 ? '' : 's'}`;

function albumArt(album: Album): StoryArt {
	const group = album.release_group_mbid;
	const byGroup = isValidMbid(group) && group ? group : null;
	const path = album.art_missing
		? null
		: album.cover_available
			? albumArtworkPath(album.id, undefined, 1200)
			: byGroup && coverPath('release-group', byGroup, 1200);
	return { path, seed: !album.cover_available && byGroup ? byGroup : album.name, round: false };
}

function songArt(song: Song): StoryArt {
	const group = song.release_group_mbid;
	const byGroup = isValidMbid(group) && group ? group : null;
	const path = song.art_missing
		? null
		: song.album_id && song.cover_available
			? albumArtworkPath(song.album_id, undefined, 1200)
			: byGroup && coverPath('release-group', byGroup, 1200);
	return { path, seed: byGroup ?? song.album_name ?? song.name, round: false };
}

function artistArt(artist: Artist): StoryArt {
	const path = artist.art_missing
		? null
		: isValidMbid(artist.mbid) && artist.mbid
			? coverPath('artist', artist.mbid, 500)
			: artist.id
				? artistArtworkPath(artist.id, 500)
				: null;
	return { path, seed: artist.mbid ?? artist.name, round: true };
}

/** The story's cards, first to last. A year under the minimum has none. */
export function storyCards(review: YearReview): StoryCard[] {
	if (review.state === 'too_few_plays') return [];
	const cards: StoryCard[] = [];
	const add = (card: Omit<StoryCard, 'tone'>) =>
		cards.push({ ...card, tone: (cards.length % 7) + 1 });

	add({
		key: 'intro',
		kicker: 'Your year',
		headline: String(review.year),
		line: review.state === 'in_progress' ? 'Your year so far, in music.' : 'Your year in music.'
	});
	add({
		key: 'hours',
		kicker: 'You listened for',
		headline: plural(hours(review.listened_ms), 'hour'),
		line: `${plural(review.plays, 'play')} of ${plural(review.artists, 'artist')}, over ${plural(review.days_played, 'day')}.`
	});

	const song = review.top_songs[0];
	if (song) {
		add({
			key: 'top-song',
			kicker: 'Your top song',
			headline: song.name,
			line: `${song.artist_name}. You played it ${plural(song.plays, 'time')}.`,
			art: songArt(song)
		});
	}
	const artist = review.top_artists[0];
	if (artist) {
		add({
			key: 'top-artist',
			kicker: 'Your No. 1 artist',
			headline: artist.name,
			line: `${plural(artist.plays, 'play')}.`,
			art: artistArt(artist)
		});
	}
	if (review.top_artists.length >= MIN_LIST) {
		add({
			key: 'top-artists',
			kicker: 'Your top artists',
			headline: 'Top artists',
			list: review.top_artists.slice(0, 5).map((a, i) => ({
				rank: i + 1,
				name: a.name,
				sub: plural(a.plays, 'play')
			}))
		});
	}
	const album = review.top_albums[0];
	if (album) {
		add({
			key: 'top-album',
			kicker: 'Your No. 1 album',
			headline: album.name,
			line: `${album.artist_name}. ${plural(album.plays, 'play')}.`,
			art: albumArt(album)
		});
	}
	if (review.top_songs.length >= MIN_LIST) {
		add({
			key: 'top-songs',
			kicker: 'Your top songs',
			headline: 'Top songs',
			list: review.top_songs.slice(0, 5).map((s, i) => ({
				rank: i + 1,
				name: s.name,
				sub: s.artist_name
			}))
		});
	}
	const found = review.new_artists;
	if (found && found.count > 0) {
		add({
			key: 'new-artists',
			kicker: 'New to you',
			headline: plural(found.count, 'new artist'),
			line: found.first
				? `The first was ${found.first.artist.name}, on ${day(found.first.date)}.`
				: undefined,
			list: found.artists.slice(0, 3).map((a, i) => ({
				rank: i + 1,
				name: a.name,
				sub: plural(a.plays, 'play')
			}))
		});
	}
	const month = review.busiest_month;
	if (month && review.months.filter((n) => n > 0).length >= MIN_MONTHS) {
		add({
			key: 'month',
			kicker: 'Your biggest month',
			headline: monthName(month.month),
			line: month.album
				? `${plural(month.plays, 'play')}, with ${month.album.name} on repeat.`
				: `${plural(month.plays, 'play')}.`,
			art: month.album ? albumArt(month.album) : undefined
		});
	}
	const streak = review.longest_streak;
	if (streak && streak.days > 1) {
		const busiest = review.busiest_day;
		add({
			key: 'streak',
			kicker: 'Your longest run',
			headline: plural(streak.days, 'day'),
			line:
				`In a row, from ${day(streak.first_day)} to ${day(streak.last_day)}.` +
				(busiest
					? ` Your busiest day was ${weekday(busiest.date)}, with ${plural(busiest.plays, 'play')}.`
					: '')
		});
	}
	add({ key: 'summary', kicker: `Your ${review.year}`, headline: 'That was your year' });
	return cards;
}
