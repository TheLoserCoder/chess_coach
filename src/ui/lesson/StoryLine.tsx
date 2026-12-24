import { numbered } from '../../lib/uci';
import { START_FEN } from '../../lib/tree';
import { MoveText } from './MoveText';
import type { Story } from './useAside';

/** The game up to the position of the step, so that every step reads as a part of one game. */
export function StoryLine({ story }: { story: Story }) {
  if (!story.before.length) return null;
  return <p className="story"><MoveText text={numbered(START_FEN, story.before.map((move) => move.san))} reader={story.reader()} /></p>;
}
