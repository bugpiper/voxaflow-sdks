import { describe, it, expect } from 'vitest';
import { gridDimensions, fitFor, stageFor, tilesFromRoom, type RoomLike } from '../src/video/layout.js';

describe('gridDimensions — equal tiles that use the space', () => {
  it('1 person fills the area', () => {
    expect(gridDimensions(1, 1280, 720)).toMatchObject({ cols: 1, rows: 1 });
  });
  it('2 people sit side by side on a wide screen, stacked on a tall one', () => {
    expect(gridDimensions(2, 1280, 720)).toMatchObject({ cols: 2, rows: 1 });
    expect(gridDimensions(2, 390, 760)).toMatchObject({ cols: 1, rows: 2 });
  });
  it('4 people make an even 2x2 on a laptop — no odd column of floating tiles', () => {
    expect(gridDimensions(4, 1280, 720)).toMatchObject({ cols: 2, rows: 2 });
  });
  it('every tile is the same 16:9 size and fits inside the container', () => {
    for (const [n, w, h] of [[3, 1280, 720], [5, 1280, 720], [7, 1440, 900], [4, 390, 760]] as const) {
      const g = gridDimensions(n, w, h);
      expect(g.cols * g.rows).toBeGreaterThanOrEqual(n);
      expect(g.tileWidth * g.cols).toBeLessThanOrEqual(w + 0.5);
      expect(g.tileHeight * g.rows).toBeLessThanOrEqual(h + 0.5);
      expect(g.tileWidth / g.tileHeight).toBeCloseTo(16 / 9, 2);
    }
  });
  it('handles zero people and a not-yet-measured container', () => {
    expect(gridDimensions(0, 1280, 720)).toMatchObject({ cols: 0, rows: 0 });
    expect(gridDimensions(3, 0, 0).cols).toBeGreaterThan(0);
  });
});

describe('fitFor — never crop faces', () => {
  it('fills the tile when the video shape matches it (landscape webcam in 16:9 tile)', () => {
    expect(fitFor({ width: 1280, height: 720 }, 16 / 9)).toBe('cover');
    expect(fitFor({ width: 640, height: 480 }, 16 / 9)).toBe('cover'); // 4:3 — small crop is fine
  });
  it('shows the whole frame when shapes differ a lot (portrait phone in a landscape tile)', () => {
    expect(fitFor({ width: 720, height: 1280 }, 16 / 9)).toBe('contain');
  });
  it('shows the whole frame when the size is unknown yet', () => {
    expect(fitFor(undefined, 16 / 9)).toBe('contain');
  });
});

describe('stageFor — layout changes only on explicit events, never on who is speaking', () => {
  it('grid by default', () => {
    expect(stageFor({ tileIds: ['a', 'b'], screenIds: [], pinned: null })).toEqual({ kind: 'grid' });
  });
  it('a screen share takes the spotlight', () => {
    expect(stageFor({ tileIds: ['a', 'b'], screenIds: ['b'], pinned: null })).toEqual({ kind: 'spotlight', id: 'b', source: 'screen' });
  });
  it('a pin spotlights that person; a pin on someone who left falls back to the grid', () => {
    expect(stageFor({ tileIds: ['a', 'b'], screenIds: [], pinned: 'a' })).toEqual({ kind: 'spotlight', id: 'a', source: 'camera' });
    expect(stageFor({ tileIds: ['a'], screenIds: [], pinned: 'gone' })).toEqual({ kind: 'grid' });
  });
});

// A structural stand-in for a LiveKit Room (no browser needed).
const pub = (o: { muted?: boolean; w?: number; h?: number } = {}) => ({
  isMuted: !!o.muted,
  track: o.muted ? undefined : { kind: 'video' },
  dimensions: o.w ? { width: o.w, height: o.h! } : undefined,
});
const person = (identity: string, o: { name?: string; cam?: ReturnType<typeof pub>; screen?: ReturnType<typeof pub>; mic?: boolean; speaking?: boolean } = {}) => ({
  identity,
  name: o.name,
  isSpeaking: !!o.speaking,
  isMicrophoneEnabled: o.mic ?? true,
  getTrackPublication: (s: string) => (s === 'camera' ? o.cam : s === 'screen_share' ? o.screen : undefined),
});

describe('tilesFromRoom', () => {
  const room: RoomLike = {
    localParticipant: person('me', { name: 'Payal Rabadia', cam: pub({ w: 1280, h: 720 }) }),
    remoteParticipants: new Map([
      ['p1', person('p1', { name: 'Patient', cam: pub({ w: 720, h: 1280 }), speaking: true })],
      ['p2', person('p2', { name: 'Ritu Roy', mic: false })],
      ['p3', person('p3', { name: 'VICI Healthcare', cam: pub({ muted: true }), screen: pub({ w: 1920, h: 1080 }) })],
    ]),
  };
  const { tiles, screens } = tilesFromRoom(room);
  it('one tile per person, you first, in join order', () => {
    expect(tiles.map((t) => t.id)).toEqual(['me', 'p1', 'p2', 'p3']);
    expect(tiles[0]).toMatchObject({ isLocal: true, label: 'Payal Rabadia (you)' });
  });
  it('people without a live camera get an avatar tile (initials), the same size as video tiles', () => {
    expect(tiles.find((t) => t.id === 'p2')).toMatchObject({ hasVideo: false, initials: 'RR', micOn: false });
    expect(tiles.find((t) => t.id === 'p3')).toMatchObject({ hasVideo: false, initials: 'VH' });
  });
  it('carries speaking state and video size for the fit decision', () => {
    expect(tiles.find((t) => t.id === 'p1')).toMatchObject({ speaking: true, hasVideo: true, dimensions: { width: 720, height: 1280 } });
  });
  it('lists screen shares separately', () => {
    expect(screens.map((s) => s.id)).toEqual(['p3']);
    expect(screens[0]!.label).toBe('VICI Healthcare · screen');
  });
});
