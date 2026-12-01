import type { StoryCard } from '../storyCards';
import type { LoadImage } from './loadImage';
import { COVER, COVER_INK } from './palette';
import { capHeight, drawCover, drawText, loadFaces, textWidth, type Face } from './paint';

type Ctx = CanvasRenderingContext2D;

const W = 1080;
const H = 1920;
const MARGIN = 96;
const INNER = W - MARGIN * 2;

const KICKER: Face = { family: 'mono', weight: 600, size: 34, spacing: 6 };
const HEADLINE: Face = { family: 'display', weight: 400, size: 150, spacing: 2 };
const HEADLINE_SMALL: Face = { family: 'display', weight: 400, size: 104, spacing: 2 };
const LINE: Face = { family: 'sans', weight: 700, size: 44 };
const RANK: Face = { family: 'display', weight: 400, size: 76 };
const NAME: Face = { family: 'sans', weight: 700, size: 48 };
const SUB: Face = { family: 'mono', weight: 400, size: 30, spacing: 3 };
const FOOT: Face = { family: 'mono', weight: 600, size: 28, spacing: 6 };

/** The words of `text` broken into at most `max` lines of `width`; the last is cut by drawText. */
function wrap(ctx: Ctx, text: string, face: Face, width: number, max: number): string[] {
	const lines: string[] = [];
	let line = '';
	for (const word of text.split(/\s+/).filter(Boolean)) {
		const next = line ? `${line} ${word}` : word;
		if (line && textWidth(ctx, next, face) > width) {
			lines.push(line);
			line = word;
		} else {
			line = next;
		}
	}
	if (line) lines.push(line);
	if (lines.length <= max) return lines;
	return [...lines.slice(0, max - 1), lines.slice(max - 1).join(' ')];
}

/**
 * One story card as a 1080 by 1920 image, in the card's colour. It shows
 * what the card shows and never a name or the server's address. Art that
 * cannot be had is drawn as its placeholder.
 */
export async function drawCard(
	card: StoryCard,
	year: number,
	load: LoadImage
): Promise<HTMLCanvasElement> {
	const art = card.art?.path ? await load(card.art.path) : null;
	const list = card.list ?? [];
	const kicker = card.kicker.toUpperCase();
	const headline = card.headline.toUpperCase();
	const foot = `DROPPEDNEEDLE · ${year}`;
	await loadFaces([
		[KICKER, kicker],
		[HEADLINE, headline],
		[HEADLINE_SMALL, headline],
		[LINE, card.line ?? 'H'],
		[RANK, '12345'],
		[NAME, list.map((row) => row.name).join(' ') || 'H'],
		[
			SUB,
			list
				.map((row) => row.sub)
				.join(' ')
				.toUpperCase() || 'H'
		],
		[FOOT, foot]
	]);

	const canvas = document.createElement('canvas');
	canvas.width = W;
	canvas.height = H;
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('This browser cannot draw on a canvas.');
	ctx.fillStyle = COVER[String(card.tone)] ?? COVER['1'];
	ctx.fillRect(0, 0, W, H);

	const ink = COVER_INK.saturated;
	const face = card.art || list.length > 0 ? HEADLINE_SMALL : HEADLINE;
	const headLines = wrap(ctx, headline, face, INNER, 3);
	const lineLines = card.line ? wrap(ctx, card.line, LINE, INNER, 4) : [];
	const artSize = list.length > 0 ? 520 : 760;

	// Lays the card out from `top`, drawing only when asked, and answers where it ends,
	// so a first pass can measure the block and a second draw it centred.
	const layout = (top: number, draw: boolean): number => {
		let y = top;
		if (draw) drawText(ctx, kicker, KICKER, W / 2, y, { color: ink, align: 'center' });
		y += capHeight(ctx, KICKER) + 80;
		if (card.art) {
			if (draw) {
				ctx.save();
				if (card.art.round) {
					ctx.beginPath();
					ctx.arc(W / 2, y + artSize / 2, artSize / 2, 0, Math.PI * 2);
					ctx.clip();
				}
				drawCover(ctx, art, card.art.seed, (W - artSize) / 2, y, artSize, artSize);
				ctx.restore();
			}
			y += artSize + 96;
		}
		const lines = (texts: string[], f: Face, gap: number) => {
			const height = capHeight(ctx, f);
			texts.forEach((text, i) => {
				if (draw) {
					const at = y + i * (height + gap);
					drawText(ctx, text, f, W / 2, at, { color: ink, align: 'center', maxWidth: INNER });
				}
			});
			y += texts.length * (height + gap) - gap;
		};
		lines(headLines, face, 28);
		if (lineLines.length > 0) {
			y += 72;
			lines(lineLines, LINE, 22);
		}
		if (list.length > 0) y += 72;
		list.forEach((row, i) => {
			if (draw) {
				drawText(ctx, String(row.rank), RANK, MARGIN, y, { color: ink });
				drawText(ctx, row.name, NAME, MARGIN + 120, y, { color: ink, maxWidth: INNER - 120 });
				const subTop = y + capHeight(ctx, NAME) + 22;
				drawText(ctx, row.sub.toUpperCase(), SUB, MARGIN + 120, subTop, {
					color: ink,
					maxWidth: INNER - 120
				});
			}
			y += capHeight(ctx, RANK) + (i < list.length - 1 ? 72 : 0);
		});
		return y;
	};
	const height = layout(0, false);
	layout(Math.max(160, (H - 120 - height) / 2), true);

	drawText(ctx, foot, FOOT, W / 2, H - 140, { color: COVER_INK.saturated, align: 'center' });
	return canvas;
}
