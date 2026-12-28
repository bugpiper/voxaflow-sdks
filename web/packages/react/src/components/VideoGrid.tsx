import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Room } from 'livekit-client';
import { TILE_ASPECT, fitFor, gridDimensions, stageFor, tilesFromRoom, type RoomLike, type Tile } from '../video/layout.js';

const GAP = 8;
const STRIP_HEIGHT = 96;

export interface VideoGridViewProps {
  width: number;
  height: number;
  tiles: Tile[];
  /** Remote screen shares (your own share is not spotlighted back to you). */
  screens: Tile[];
  pinned: string | null;
  onPin: (id: string | null) => void;
  renderVideo: (tile: Tile, fit: 'cover' | 'contain') => ReactNode;
}

/**
 * Presentational grid: equal 16:9 tiles sized to the container, avatar tiles the same size as
 * video tiles, a speaking ring that never moves anyone, and a spotlight + strip for a screen share
 * or a pinned person.
 */
export function VideoGridView({ width, height, tiles, screens, pinned, onPin, renderVideo }: VideoGridViewProps): JSX.Element {
  const stage = stageFor({ tileIds: tiles.map((t) => t.id), screenIds: screens.map((s) => s.id), pinned });

  if (stage.kind === 'spotlight') {
    const main = stage.source === 'screen' ? screens.find((s) => s.id === stage.id)! : tiles.find((t) => t.id === stage.id)!;
    const mainH = Math.max(0, height - STRIP_HEIGHT - GAP);
    const stripW = STRIP_HEIGHT * TILE_ASPECT;
    return (
      <div data-voxa-stage="spotlight" style={{ ...root, width, height }}>
        <div style={{ ...tileBox, width, height: mainH }} onClick={() => stage.source === 'camera' && onPin(null)}>
          {renderTileBody(main, stage.source === 'screen' ? 'contain' : fitFor(main.dimensions, width / Math.max(1, mainH)), renderVideo)}
        </div>
        <div data-voxa-strip style={{ display: 'flex', gap: GAP, height: STRIP_HEIGHT, marginTop: GAP, overflowX: 'auto' }}>
          {tiles.map((t) => (
            <div key={t.id} data-voxa-tile={t.id} style={{ ...tileBox, width: stripW, height: STRIP_HEIGHT, flex: '0 0 auto' }} data-speaking={t.speaking ? 'true' : 'false'} onClick={() => onPin(t.id)}>
              {renderTileBody(t, fitFor(t.dimensions, TILE_ASPECT), renderVideo)}
            </div>
          ))}
        </div>
      </div>
    );
  }

  const g = gridDimensions(tiles.length, width, height, GAP);
  return (
    <div data-voxa-stage="grid" style={{ ...root, width, height, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${g.cols}, 1fr)`, gap: GAP, justifyItems: 'center' }}>
        {tiles.map((t) => (
          <div key={t.id} data-voxa-tile={t.id} style={{ ...tileBox, width: Math.floor(g.tileWidth), height: Math.floor(g.tileHeight) }} data-speaking={t.speaking ? 'true' : 'false'} onClick={() => onPin(t.id)}>
            {renderTileBody(t, fitFor(t.dimensions, TILE_ASPECT), renderVideo)}
          </div>
        ))}
      </div>
    </div>
  );
}

function renderTileBody(t: Tile, fit: 'cover' | 'contain', renderVideo: VideoGridViewProps['renderVideo']): ReactNode {
  return (
    <>
      {t.hasVideo ? renderVideo(t, fit) : (
        <div style={avatarWrap}><span style={avatar}>{t.initials}</span></div>
      )}
      {t.speaking && <div aria-hidden style={speakingRing} />}
      <div style={labelBar}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.label}</span>
        {!t.micOn && <span aria-label={`${t.label} muted`} title="Muted" style={{ marginLeft: 6 }}>🔇</span>}
      </div>
    </>
  );
}

interface AttachableTrack { attach(el: HTMLMediaElement): HTMLMediaElement; detach(el?: HTMLMediaElement): unknown }

/** Plays a LiveKit video track via track.attach() (so LiveKit manages playback/visibility). */
export function TrackVideo({ track, fit, mirror }: { track: unknown; fit: 'cover' | 'contain'; mirror?: boolean }): JSX.Element {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    const t = track as AttachableTrack | undefined;
    if (!el || !t?.attach) return;
    t.attach(el);
    return () => { t.detach(el); };
  }, [track]);
  return <video ref={ref} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: fit, background: '#000', transform: mirror ? 'scaleX(-1)' : undefined, display: 'block' }} />;
}

const ROOM_EVENTS = [
  'participantConnected', 'participantDisconnected', 'trackSubscribed', 'trackUnsubscribed',
  'trackPublished', 'trackUnpublished', 'localTrackPublished', 'localTrackUnpublished',
  'trackMuted', 'trackUnmuted', 'activeSpeakersChanged', 'participantNameChanged',
  'trackStreamStateChanged', 'reconnected', 'connectionStateChanged',
];

export interface VideoGridProps {
  /** The LiveKit room to show — e.g. `call.lkRoom` from `useVoxaCall()`, or a meeting's room. */
  room: Room | null | undefined;
  /** Mirror your own camera like a mirror (default true). */
  mirrorSelf?: boolean;
  style?: CSSProperties;
  className?: string;
}

/**
 * Drop-in video layout for a call or meeting: `<VideoGrid room={call?.lkRoom} />`.
 * Equal tiles that resize with the number of people and the space available, faces not cropped,
 * screen share in the spotlight, click a tile to pin it.
 */
export function VideoGrid({ room: roomProp, mirrorSelf = true, style, className }: VideoGridProps): JSX.Element {
  const room = (roomProp ?? null) as unknown as (RoomLike & { on?: Function; off?: Function }) | null;
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [, setTick] = useState(0);
  const [pinned, setPinned] = useState<string | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => { if (e) setSize({ width: e.contentRect.width, height: e.contentRect.height }); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!room?.on) return;
    const bump = () => setTick((n) => n + 1);
    for (const ev of ROOM_EVENTS) room.on(ev, bump);
    return () => { for (const ev of ROOM_EVENTS) room.off?.(ev, bump); };
  }, [room]);

  const { tiles, screens } = room ? tilesFromRoom(room) : { tiles: [], screens: [] };
  const remoteScreens = screens.filter((s) => !s.isLocal);

  return (
    <div ref={boxRef} className={className} style={{ width: '100%', height: '100%', minHeight: 200, ...style }}>
      {room && (
        <VideoGridView
          width={size.width || 1280}
          height={size.height || 720}
          tiles={tiles}
          screens={remoteScreens}
          pinned={pinned}
          onPin={(id) => setPinned((cur) => (cur === id ? null : id))}
          renderVideo={(t, fit) => <TrackVideo track={t.videoTrack} fit={fit} mirror={mirrorSelf && t.isLocal && !remoteScreens.some((s) => s.videoTrack === t.videoTrack)} />}
        />
      )}
    </div>
  );
}

const root: CSSProperties = { position: 'relative', overflow: 'hidden', boxSizing: 'border-box' };
const tileBox: CSSProperties = { position: 'relative', overflow: 'hidden', borderRadius: 10, background: '#1f2937', cursor: 'pointer' };
const avatarWrap: CSSProperties = { position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' };
const avatar: CSSProperties = { width: 64, height: 64, borderRadius: '50%', background: '#374151', color: '#e5e7eb', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, fontWeight: 600, fontFamily: 'system-ui, sans-serif' };
const speakingRing: CSSProperties = { position: 'absolute', inset: 0, borderRadius: 10, boxShadow: 'inset 0 0 0 3px #22c55e', pointerEvents: 'none' };
const labelBar: CSSProperties = { position: 'absolute', left: 8, bottom: 8, maxWidth: 'calc(100% - 16px)', display: 'flex', alignItems: 'center', padding: '2px 8px', borderRadius: 6, background: 'rgba(0,0,0,0.6)', color: '#fff', fontSize: 12, fontFamily: 'system-ui, sans-serif' };
