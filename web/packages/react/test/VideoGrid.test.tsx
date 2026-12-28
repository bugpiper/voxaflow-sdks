import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { VideoGridView } from '../src/components/VideoGrid.js';
import type { Tile } from '../src/video/layout.js';

const tile = (id: string, o: Partial<Tile> = {}): Tile => ({
  id, label: id, initials: id.slice(0, 2).toUpperCase(), isLocal: false, hasVideo: true, micOn: true, speaking: false, ...o,
});

describe('VideoGridView', () => {
  it('4 people → a 2x2 grid of equal tiles, avatar tiles included', () => {
    const html = renderToStaticMarkup(
      <VideoGridView width={1280} height={720} tiles={[tile('a'), tile('b'), tile('c', { hasVideo: false }), tile('d', { hasVideo: false })]} screens={[]} pinned={null} onPin={() => {}} renderVideo={() => null} />,
    );
    expect(html).toContain('grid-template-columns:repeat(2, 1fr)');
    expect(html.match(/data-voxa-tile="/g)).toHaveLength(4);
    // every tile (video or avatar) gets the same box
    expect(new Set(html.match(/data-voxa-tile="[^"]+" style="[^"]*"/g)!.map((s) => s.replace(/data-voxa-tile="[^"]+"/, ''))).size).toBe(1);
    expect(html).toContain('>C<'); // avatar initials for 'c' (camera off)
  });
  it('marks who is speaking and who is muted without moving anyone', () => {
    const html = renderToStaticMarkup(
      <VideoGridView width={1280} height={720} tiles={[tile('a', { speaking: true }), tile('b', { micOn: false })]} screens={[]} pinned={null} onPin={() => {}} renderVideo={() => null} />,
    );
    expect(html).toContain('data-speaking="true"');
    expect(html).toContain('aria-label="b muted"');
  });
  it('a screen share becomes the main view with everyone in a strip below', () => {
    const html = renderToStaticMarkup(
      <VideoGridView width={1280} height={720} tiles={[tile('a'), tile('b')]} screens={[tile('b', { label: 'b · screen' })]} pinned={null} onPin={() => {}} renderVideo={() => null} />,
    );
    expect(html).toContain('data-voxa-stage="spotlight"');
    expect(html).toContain('b · screen');
    expect(html).toContain('data-voxa-strip');
  });
});

describe('VideoGrid', () => {
  // useVoxaCall() keeps its call in per-component state, so the grid can't discover the app's
  // call by itself: it takes the room explicitly and must work with or without a VoxaProvider.
  it('renders a room passed in, outside any VoxaProvider', async () => {
    const { VideoGrid } = await import('../src/components/VideoGrid.js');
    const me = { identity: 'me', name: 'Asha K', isSpeaking: false, isMicrophoneEnabled: true, getTrackPublication: () => undefined };
    const room = { localParticipant: me, remoteParticipants: new Map(), on() {}, off() {} };
    const html = renderToStaticMarkup(<VideoGrid room={room as never} />);
    expect(html).toContain('data-voxa-tile="me"');
    expect(html).toContain('Asha K (you)');
  });
});
