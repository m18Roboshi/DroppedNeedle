<!--
	The year as a full-screen story: one card per fact, tapped through like a
	phone's stories. On a phone it fills the screen: tap the right side or
	swipe left for the next card, the left side or swipe right for the last,
	hold to pause, swipe down to close. On a wider screen it is a phone-shaped
	card in the middle with buttons beside it, and the arrow keys and Space
	work. Each card moves on by itself after a few seconds, except for someone
	who asked for less motion. Share draws the card shown as an image on this
	device; the last card shares the year's story image.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import { ChevronLeft, ChevronRight, Pause, Play, Share2, X } from 'lucide-svelte';
	import { getApiUrl } from '$lib/api/api-utils';
	import Button from '$lib/ui/Button.svelte';
	import CoverPlaceholder from '$lib/ui/CoverPlaceholder.svelte';
	import IconButton from '$lib/ui/IconButton.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import { fly } from '$lib/ui/motion';
	import { toastStore } from '$lib/stores/toast';
	import { saveBlob } from '$lib/utils/blobDownload';
	import type { YearReview } from '../queries/year.svelte';
	import type { LoadImage } from '../state/shareImage';
	import { storyCards } from '../state/storyCards';
	import { count, hours } from './yearFormat';

	interface Props {
		review: YearReview;
		open: boolean;
	}

	let { review, open = $bindable(false) }: Props = $props();

	/** How long a card shows before the next, in milliseconds. */
	const CARD_MS = 6000;
	/** A press held this long pauses instead of moving on. */
	const HOLD_MS = 220;
	const SWIPE_PX = 48;

	const cards = $derived(storyCards(review));
	let index = $state(0);
	let progress = $state(0);
	let held = $state(false);
	let stopped = $state(false);
	const card = $derived(cards[index]);
	const last = $derived(index === cards.length - 1);

	const reduced =
		typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	const paused = $derived(held || stopped || reduced);

	function go(to: number) {
		if (to < 0 || to >= cards.length) return;
		index = to;
		progress = 0;
	}
	const next = () => go(index + 1);
	const back = () => go(index - 1);

	// Open at the first card.
	$effect(() => {
		if (open) {
			untrack(() => {
				index = 0;
				progress = 0;
				stopped = false;
			});
		}
	});

	// The clock that fills the bar and moves on.
	$effect(() => {
		if (!open || paused) return;
		let frame = 0;
		let then = performance.now();
		const tick = (now: number) => {
			const step = (now - then) / CARD_MS;
			then = now;
			const filled = untrack(() => progress) + step;
			if (filled >= 1) {
				if (untrack(() => last)) {
					progress = 1;
					return;
				}
				untrack(next);
			} else {
				progress = filled;
			}
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
	});

	let press: { x: number; y: number; at: number; timer: number } | null = null;

	function down(event: PointerEvent) {
		if (event.button !== 0) return;
		// Keep the finger's moves and its lift here, even past the card's edge.
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		press = {
			x: event.clientX,
			y: event.clientY,
			at: performance.now(),
			timer: window.setTimeout(() => (held = true), HOLD_MS)
		};
	}

	function up(event: PointerEvent) {
		if (!press) return;
		window.clearTimeout(press.timer);
		const dx = event.clientX - press.x;
		const dy = event.clientY - press.y;
		const quick = performance.now() - press.at < HOLD_MS;
		press = null;
		held = false;
		if (dy > SWIPE_PX * 2 && Math.abs(dy) > Math.abs(dx)) {
			open = false;
		} else if (Math.abs(dx) > SWIPE_PX) {
			if (dx < 0) next();
			else back();
		} else if (quick) {
			const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
			if (event.clientX - box.left < box.width / 3) back();
			else next();
		}
	}

	function cancel() {
		if (press) window.clearTimeout(press.timer);
		press = null;
		held = false;
	}

	function key(event: KeyboardEvent) {
		if (!open) return;
		if (event.key === 'ArrowRight') next();
		else if (event.key === 'ArrowLeft') back();
		else if (event.key === ' ') stopped = !stopped;
		else return;
		event.preventDefault();
	}

	// The shown card's image, made as soon as the card shows, so Share runs
	// straight inside the press (Safari drops a share across a wait).
	let made = $state<{ index: number; file: File } | null>(null);
	let covers: { load: LoadImage; close: () => void } | null = null;

	$effect(() => {
		if (!open) {
			untrack(() => {
				covers?.close();
				covers = null;
				made = null;
			});
			return;
		}
		const at = index;
		const shown = card;
		const year = review;
		let current = true;
		untrack(() => (made = null));
		void (async () => {
			try {
				const art = await import('../state/shareImage');
				if (!current || !shown) return;
				covers ??= art.onceEach(art.loadImageFromApi);
				const canvas =
					shown.key === 'summary'
						? await art.drawYear(year, 'story', covers.load)
						: await art.drawCard(shown, year.year, covers.load);
				const png = await art.toPng(canvas);
				if (!current) return;
				const name = `droppedneedle-${year.year}-${shown.key}.png`;
				made = { index: at, file: new File([png], name, { type: 'image/png' }) };
			} catch {
				// Share stays unavailable on this card.
			}
		})();
		return () => {
			current = false;
		};
	});

	function canShare(file: File): boolean {
		try {
			return typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
		} catch {
			return false;
		}
	}

	function share() {
		if (!made) return;
		const file = made.file;
		if (!canShare(file)) {
			saveBlob(file, file.name);
			return;
		}
		stopped = true;
		navigator.share({ files: [file] }).catch((error: unknown) => {
			if (error instanceof DOMException && error.name === 'AbortError') return;
			toastStore.notify('The image could not be shared.', 'error');
		});
	}

	const artUrl = (path: string | null) => (path ? getApiUrl(path) : null);
	const summaryArtists = $derived(review.top_artists.slice(0, 5));
	const summarySongs = $derived(review.top_songs.slice(0, 5));
</script>

<svelte:window onkeydown={key} />

<Modal bind:open title="Your year {review.year} story" size="story">
	<div class="yr-story">
		<IconButton
			label="Last card"
			icon={ChevronLeft}
			variant="neutral"
			size="lg"
			class="yr-story__side"
			disabled={index === 0}
			onclick={back}
		/>

		{#if card}
			<section
				class="yr-story__card"
				style:background="var(--color-cover-{card.tone})"
				aria-roledescription="slide"
				aria-label="{index + 1} of {cards.length}"
			>
				<div class="yr-story__bars" aria-hidden="true">
					{#each cards as each, i (each.key)}
						<span class="yr-story__bar">
							<span
								class="yr-story__fill"
								style:width="{i < index ? 100 : i === index ? progress * 100 : 0}%"
							></span>
						</span>
					{/each}
				</div>
				<div class="yr-story__top">
					<span class="font-mono text-xs font-semibold tracking-[0.2em] uppercase">
						DroppedNeedle · {review.year}
					</span>
					<div class="flex items-center gap-1">
						{#if !reduced}
							<IconButton
								label={stopped ? 'Play' : 'Pause'}
								icon={stopped ? Play : Pause}
								size="sm"
								onclick={() => (stopped = !stopped)}
							/>
						{/if}
						<IconButton label="Close" icon={X} size="sm" onclick={() => (open = false)} />
					</div>
				</div>

				<!-- Taps, holds and swipes; the buttons and keys do the same for everyone else. -->
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div class="yr-story__stage" onpointerdown={down} onpointerup={up} onpointercancel={cancel}>
					{#key index}
						<div class="yr-story__body" in:fly={{ y: 24, duration: 360 }}>
							<p class="font-mono text-sm font-semibold tracking-[0.2em] uppercase">
								{card.kicker}
							</p>
							{#if card.art}
								<div class={['yr-story__art', card.art.round && 'rounded-full']}>
									{#if artUrl(card.art.path)}
										<img src={artUrl(card.art.path)} alt="" class="h-full w-full object-cover" />
									{:else}
										<CoverPlaceholder
											id={card.art.seed}
											name={card.art.seed}
											kind={card.art.round ? 'artist' : 'album'}
										/>
									{/if}
								</div>
							{/if}
							{#if card.key === 'summary'}
								<h2 class="yr-story__headline yr-story__headline--small">{review.year}</h2>
								<div class="yr-story__summary">
									<div>
										<p class="yr-story__label">Top artists</p>
										<ol>
											{#each summaryArtists as artist, i (i)}
												<li><span class="mr-1.5 font-display">{i + 1}</span>{artist.name}</li>
											{/each}
										</ol>
									</div>
									<div>
										<p class="yr-story__label">Top songs</p>
										<ol>
											{#each summarySongs as song, i (i)}
												<li><span class="mr-1.5 font-display">{i + 1}</span>{song.name}</li>
											{/each}
										</ol>
									</div>
								</div>
								<p class="yr-story__line">
									{count(hours(review.listened_ms))} hours · {count(review.plays)} plays
								</p>
							{:else}
								<h2
									class={[
										'yr-story__headline',
										(card.art || card.list) && 'yr-story__headline--small'
									]}
								>
									{card.headline}
								</h2>
								{#if card.line}
									<p class="yr-story__line">{card.line}</p>
								{/if}
								{#if card.list}
									<ol class="yr-story__list">
										{#each card.list as row (row.rank)}
											<li>
												<span class="font-display text-4xl">{row.rank}</span>
												<span class="min-w-0">
													<span class="block truncate font-bold">{row.name}</span>
													<span class="block truncate font-mono text-xs tracking-wider uppercase">
														{row.sub}
													</span>
												</span>
											</li>
										{/each}
									</ol>
								{/if}
							{/if}
						</div>
					{/key}
				</div>

				<div class="yr-story__foot">
					<Button
						variant="neutral"
						size="sm"
						icon={Share2}
						disabled={made?.index !== index}
						onclick={share}
					>
						Share this card
					</Button>
				</div>
			</section>
		{/if}

		<IconButton
			label="Next card"
			icon={ChevronRight}
			variant="neutral"
			size="lg"
			class="yr-story__side"
			disabled={last}
			onclick={next}
		/>
	</div>
</Modal>

<style>
	.yr-story {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 1.5rem;
		height: 100dvh;
		background: rgb(0 0 0 / 0.85);
	}
	.yr-story :global(.yr-story__side) {
		display: none;
	}
	.yr-story__card {
		position: relative;
		color: var(--color-cover-ink);
		display: flex;
		flex-direction: column;
		width: 100%;
		height: 100dvh;
		overflow: hidden;
		user-select: none;
		padding: calc(env(safe-area-inset-top) + 0.75rem) 1.25rem
			calc(env(safe-area-inset-bottom) + 1rem);
	}
	@media (min-width: 768px) {
		.yr-story :global(.yr-story__side) {
			display: inline-flex;
		}
		.yr-story__card {
			width: auto;
			height: min(92dvh, 56rem);
			aspect-ratio: 9 / 16;
			border-radius: 1.25rem;
			padding: 1rem 1.5rem 1.25rem;
		}
	}
	.yr-story__bars {
		display: flex;
		gap: 0.25rem;
	}
	.yr-story__bar {
		flex: 1;
		height: 0.2rem;
		border-radius: 999px;
		background: color-mix(in oklab, currentColor 25%, transparent);
		overflow: hidden;
	}
	.yr-story__fill {
		display: block;
		height: 100%;
		background: currentColor;
	}
	.yr-story__top :global(.btn) {
		color: inherit;
	}
	.yr-story__top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-top: 0.5rem;
	}
	.yr-story__stage {
		flex: 1;
		min-height: 0;
		display: flex;
		touch-action: none;
		cursor: pointer;
	}
	.yr-story__body {
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 1.25rem;
		width: 100%;
		text-align: center;
	}
	.yr-story__art {
		position: relative;
		align-self: center;
		width: min(70%, 22rem);
		aspect-ratio: 1;
		overflow: hidden;
		box-shadow: 0 1rem 2.5rem rgb(0 0 0 / 0.3);
	}
	.yr-story__headline {
		color: inherit;
		font-family: var(--font-display);
		font-size: clamp(3rem, 14vw, 5.5rem);
		line-height: 0.95;
		text-transform: uppercase;
		overflow-wrap: anywhere;
	}
	.yr-story__headline--small {
		font-size: clamp(2.25rem, 10vw, 3.5rem);
	}
	.yr-story__line {
		font-size: 1.125rem;
		font-weight: 700;
	}
	.yr-story__label {
		font-family: var(--font-mono);
		font-size: 0.75rem;
		font-weight: 600;
		letter-spacing: 0.2em;
		text-transform: uppercase;
		margin-bottom: 0.5rem;
	}
	.yr-story__list {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		text-align: left;
	}
	.yr-story__list li {
		display: grid;
		grid-template-columns: 2.5rem minmax(0, 1fr);
		align-items: center;
		gap: 0.75rem;
	}
	.yr-story__summary {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 1rem;
		text-align: left;
		font-weight: 700;
	}
	.yr-story__summary li {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.yr-story__foot {
		display: flex;
		justify-content: center;
		padding-top: 0.75rem;
	}
</style>
