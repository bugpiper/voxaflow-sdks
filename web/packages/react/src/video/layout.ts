/**
 * Pure layout logic for the video grid (no DOM, no LiveKit import) — unit-tested in node.
 */

export const TILE_ASPECT = 16 / 9;

export interface Dimensions { width: number; height: number }

export interface Tile {
  /** Participant identity. */
  id: string;
  label: string;
  initials: string;
  isLocal: boolean;
  /** A live (published, unmuted) video track is available. */
  hasVideo: boolean;
  micOn: boolean;
  speaking: boolean;
  dimensions?: Dimensions;
  /** The LiveKit video track to attach (opaque here). */
  videoTrack?: unknown;
}

export interface Grid { cols: number; rows: number; tileWidth: number; tileHeight: number }

/**
 * Pick the column count that gives the LARGEST equal 16:9 tiles inside width × height.
 * Ties go to more columns (side by side reads better than stacked on a wide screen).
 */
export function gridDimensions(count: number, width: number, height: number, gap = 0): Grid {
  if (count <= 0) return { cols: 0, rows: 0, tileWidth: 0, tileHeight: 0 };
  const w = width > 0 ? width : 1280;
  const h = height > 0 ? height : 720;
  let best: Grid = { cols: 1, rows: count, tileWidth: 0, tileHeight: 0 };
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const maxW = (w - gap * (cols - 1)) / cols;
    const maxH = (h - gap * (rows - 1)) / rows;
    const tileWidth = Math.max(0, Math.min(maxW, maxH * TILE_ASPECT));
    if (tileWidth >= best.tileWidth) best = { cols, rows, tileWidth, tileHeight: tileWidth / TILE_ASPECT };
  }
  return best;
}

/**
 * 'cover' fills the tile (crops a little) when the video's shape is close to the tile's;
 * 'contain' shows the whole frame (letterboxed) when it is not — e.g. a portrait phone camera
 * in a landscape tile, where 'cover' would cut off the face. Unknown size → 'contain'.
 */
export function fitFor(dimensions: Dimensions | undefined, tileAspect: number): 'cover' | 'contain' {
  if (!dimensions || !dimensions.width || !dimensions.height) return 'contain';
  const ratio = dimensions.width / dimensions.height / tileAspect;
  return ratio >= 0.7 && ratio <= 1.45 ? 'cover' : 'contain';
}

export type Stage = { kind: 'grid' } | { kind: 'spotlight'; id: string; source: 'camera' | 'screen' };

/** Screen share > pin > grid. Never driven by who is speaking (that only lights the tile's ring). */
export function stageFor({ tileIds, screenIds, pinned }: { tileIds: string[]; screenIds: string[]; pinned: string | null }): Stage {
  const screen = screenIds[0];
  if (screen) return { kind: 'spotlight', id: screen, source: 'screen' };
  if (pinned && tileIds.includes(pinned)) return { kind: 'spotlight', id: pinned, source: 'camera' };
  return { kind: 'grid' };
}

// ---- reading a LiveKit Room (structurally, so tests need no browser) ----

interface PublicationLike {
  isMuted: boolean;
  track?: unknown;
  dimensions?: Dimensions;
}
export interface ParticipantLike {
  identity: string;
  name?: string;
  isSpeaking: boolean;
  isMicrophoneEnabled: boolean;
  getTrackPublication(source: never): PublicationLike | undefined;
}
export interface RoomLike {
  localParticipant: ParticipantLike;
  remoteParticipants: Map<string, ParticipantLike>;
}

// LiveKit Track.Source values.
const CAMERA = 'camera';
const SCREEN = 'screen_share';

export function initialsOf(name: string): string {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '·';
  return words.slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
}

function pubOf(p: ParticipantLike, source: string): PublicationLike | undefined {
  return (p.getTrackPublication as (s: string) => PublicationLike | undefined)(source);
}

export function tilesFromRoom(room: RoomLike): { tiles: Tile[]; screens: Tile[] } {
  const people = [room.localParticipant, ...room.remoteParticipants.values()];
  const tiles: Tile[] = [];
  const screens: Tile[] = [];
  for (const p of people) {
    const isLocal = p === room.localParticipant;
    const name = p.name?.trim() || p.identity;
    const cam = pubOf(p, CAMERA);
    const hasVideo = !!cam && !cam.isMuted && !!cam.track;
    tiles.push({
      id: p.identity,
      label: isLocal ? `${name} (you)` : name,
      initials: initialsOf(name),
      isLocal,
      hasVideo,
      micOn: p.isMicrophoneEnabled,
      speaking: p.isSpeaking,
      dimensions: cam?.dimensions,
      videoTrack: hasVideo ? cam!.track : undefined,
    });
    const scr = pubOf(p, SCREEN);
    if (scr && !scr.isMuted && scr.track) {
      screens.push({
        id: p.identity,
        label: isLocal ? 'Your screen' : `${name} · screen`,
        initials: initialsOf(name),
        isLocal,
        hasVideo: true,
        micOn: p.isMicrophoneEnabled,
        speaking: false,
        dimensions: scr.dimensions,
        videoTrack: scr.track,
      });
    }
  }
  return { tiles, screens };
}
