import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { updateComponent, type Component, type Design } from '../model/design';
import { formatLength } from '../model/dimensions';
import { sceneFromDesign } from '../scene/scene';
import { outlineOf } from '../text/fonts';
import { boundsOf, resizeBox, rotationToward, snapMove, type Handle, type Point } from './geometry';
import { inkSizeOf } from './inkSize';

interface Props {
  design: Design;
  pictureUrls: Map<string, string>;
  fontsReady: boolean;
  selectedId: string | null;
  flaggedIds: string[];
  onSelect: (id: string | null) => void;
  onPreview: (design: Design | null) => void;
  onCommit: (design: Design) => void;
}
interface View {
  zoom: number;
  cx: number;
  cy: number;
}
type Gesture =
  | { kind: 'move'; item: Component; start: Point }
  | { kind: 'resize'; item: Component; handle: Handle; grip: Point }
  | { kind: 'rotate'; item: Component }
  | { kind: 'pan'; start: Point; view: View }
  | { kind: 'pinch'; distance: number; middle: Point; view: View };

const CORNERS: Handle[] = [{ hx: -1, hy: -1 }, { hx: 1, hy: -1 }, { hx: -1, hy: 1 }, { hx: 1, hy: 1 }];
const EDGES: Handle[] = [{ hx: 0, hy: -1 }, { hx: 0, hy: 1 }, { hx: -1, hy: 0 }, { hx: 1, hy: 0 }];
const MARGIN_PX = 40;
const SNAP_PX = 7;
const DRAG_START_PX = 4;
const MAX_ZOOM = 12;

const handlesOf = (item: Component) => (item.kind === 'shape' ? [...CORNERS, ...EDGES] : CORNERS);

export function SignCanvas({ design, pictureUrls, fontsReady, selectedId, flaggedIds, onSelect, onPreview, onCommit }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);
  const latest = useRef<Design | null>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View>({ zoom: 1, cx: 0.5, cy: 0.5 });
  const [guides, setGuides] = useState<{ x: number | null; y: number | null }>({ x: null, y: null });
  const { sign } = design;

  useEffect(() => {
    if (!svg.current) return;
    const observer = new ResizeObserver(([entry]) => entry && setArea({ w: entry.contentRect.width, h: entry.contentRect.height }));
    observer.observe(svg.current);
    return () => observer.disconnect();
  }, []);

  const fit = Math.max(0.0001, Math.min((area.w - 2 * MARGIN_PX) / sign.widthMm, (area.h - 2 * MARGIN_PX) / sign.heightMm));
  const pxPerMm = fit * view.zoom;
  const px = (value: number) => value / pxPerMm;
  const left = view.cx * sign.widthMm - px(area.w) / 2;
  const top = view.cy * sign.heightMm - px(area.h) / 2;

  // `fontsReady` is a dependency because outlineOf returns nothing until the fonts are loaded.
  const scene = useMemo(() => sceneFromDesign(design, outlineOf), [design, fontsReady]);
  const selected = design.components.find(({ id }) => id === selectedId) ?? null;

  const screenPoint = (event: PointerEvent): Point => {
    const rect = svg.current?.getBoundingClientRect();
    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
  };
  const signPoint = (point: Point): Point => ({ x: left + px(point.x), y: top + px(point.y) });

  const begin = (event: PointerEvent, next: Gesture | null) => {
    event.stopPropagation();
    pointers.current.set(event.pointerId, screenPoint(event));
    svg.current?.setPointerCapture(event.pointerId);
    const [first, second] = [...pointers.current.values()];
    if (first && second) {
      latest.current = null;
      onPreview(null);
      setGuides({ x: null, y: null });
      gesture.current = { kind: 'pinch', distance: Math.hypot(first.x - second.x, first.y - second.y), middle: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 }, view };
      return;
    }
    gesture.current = next;
  };

  const show = (next: Design) => {
    latest.current = next;
    onPreview(next);
  };

  const zoomTo = (zoom: number, anchor: Point, target: Point, from: View) => {
    const next = Math.min(MAX_ZOOM, Math.max(1, zoom));
    // Keeps the point of the sign that was under `anchor` under `target`.
    const at = { x: from.cx * sign.widthMm + (anchor.x - area.w / 2) / (fit * from.zoom), y: from.cy * sign.heightMm + (anchor.y - area.h / 2) / (fit * from.zoom) };
    const clamp = (value: number) => (next === 1 ? 0.5 : Math.min(1, Math.max(0, value)));
    setView({
      zoom: next,
      cx: clamp((at.x - (target.x - area.w / 2) / (fit * next)) / sign.widthMm),
      cy: clamp((at.y - (target.y - area.h / 2) / (fit * next)) / sign.heightMm),
    });
  };

  const moveItem = (item: Component, start: Point, now: Point) => {
    const [dx, dy] = [px(now.x - start.x), px(now.y - start.y)];
    if (!latest.current && Math.hypot(now.x - start.x, now.y - start.y) < DRAG_START_PX) return;
    const moved = { ...item, x: item.x + dx, y: item.y + dy };
    const others = design.components.filter(({ id }) => id !== item.id).map(boundsOf);
    const snap = snapMove(boundsOf(moved), others, sign, px(SNAP_PX));
    setGuides({ x: snap.guideX, y: snap.guideY });
    show(updateComponent(design, item.id, { x: moved.x + snap.dx, y: moved.y + snap.dy }));
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!pointers.current.has(event.pointerId)) return;
    const now = screenPoint(event);
    pointers.current.set(event.pointerId, now);
    const current = gesture.current;
    if (!current) return;
    switch (current.kind) {
      case 'move':
        return moveItem(current.item, current.start, now);
      case 'resize': {
        const pointer = signPoint({ x: now.x - current.grip.x, y: now.y - current.grip.y });
        const isCorner = current.handle.hx !== 0 && current.handle.hy !== 0;
        return show(updateComponent(design, current.item.id, resizeBox(current.item, current.handle, pointer, current.item.kind !== 'shape' && isCorner)));
      }
      case 'rotate':
        return show(updateComponent(design, current.item.id, { rotation: rotationToward(current.item, signPoint(now)) }));
      case 'pan':
        return zoomTo(current.view.zoom, current.start, now, current.view);
      case 'pinch': {
        const [first, second] = [...pointers.current.values()];
        if (!first || !second) return;
        const distance = Math.hypot(first.x - second.x, first.y - second.y);
        return zoomTo((current.view.zoom * distance) / Math.max(1, current.distance), current.middle, { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 }, current.view);
      }
    }
  };

  const onPointerEnd = (event: PointerEvent) => {
    pointers.current.delete(event.pointerId);
    gesture.current = null;
    setGuides({ x: null, y: null });
    const result = latest.current;
    latest.current = null;
    if (result && event.type === 'pointerup') onCommit(result);
    else onPreview(null);
  };

  const startMove = (event: PointerEvent, item: Component) => {
    onSelect(item.id);
    begin(event, item.locked ? null : { kind: 'move', item, start: screenPoint(event) });
  };
  const startResize = (event: PointerEvent, item: Component, handle: Handle, at: Point) => {
    // The finger rarely hits the exact corner; keep that offset during the drag.
    const now = screenPoint(event);
    begin(event, { kind: 'resize', item, handle, grip: { x: now.x - (at.x - left) * pxPerMm, y: now.y - (at.y - top) * pxPerMm } });
  };

  const ink = selected && inkSizeOf(selected);
  return (
    <div className="relative h-full w-full overflow-hidden bg-stone-300">
      <svg ref={svg} className="block h-full w-full touch-none select-none" viewBox={`${left} ${top} ${px(area.w) || 1} ${px(area.h) || 1}`}
        role="group" aria-label={`Biển ${design.name}`}
        onPointerDown={(event) => { onSelect(null); begin(event, { kind: 'pan', start: screenPoint(event), view }); }}
        onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd}
        onWheel={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const at = { x: event.clientX - rect.left, y: event.clientY - rect.top };
          zoomTo(view.zoom * (event.deltaY < 0 ? 1.15 : 1 / 1.15), at, at, view);
        }}>
        <clipPath id="sign-area"><rect width={sign.widthMm} height={sign.heightMm} /></clipPath>
        <rect data-testid="background" width={sign.widthMm} height={sign.heightMm} fill={design.background} />
        <g clipPath="url(#sign-area)" pointerEvents="none">
          {scene.map((item) => item.kind === 'path'
            ? <path key={item.id} d={item.d} fill={item.color} transform={`matrix(${item.matrix.join(' ')})`} />
            : <image key={item.id} href={pictureUrls.get(item.pictureId)} width={item.w} height={item.h} preserveAspectRatio="none" transform={`matrix(${item.matrix.join(' ')})`} />)}
        </g>
        {design.components.map((item) => (
          <rect key={item.id} data-component={item.id} x={item.x} y={item.y} width={item.w} height={item.h} fill="transparent"
            stroke={flaggedIds.includes(item.id) ? '#dc2626' : 'none'} strokeWidth={px(3)} strokeDasharray={`${px(8)} ${px(5)}`}
            transform={`rotate(${item.rotation} ${item.x + item.w / 2} ${item.y + item.h / 2})`}
            className={item.locked ? '' : 'cursor-move'} onPointerDown={(event) => startMove(event, item)} />
        ))}
        {guides.x !== null && <line x1={guides.x} x2={guides.x} y1={top} y2={top + px(area.h)} stroke="#db2777" strokeWidth={px(1)} />}
        {guides.y !== null && <line y1={guides.y} y2={guides.y} x1={left} x2={left + px(area.w)} stroke="#db2777" strokeWidth={px(1)} />}
        {selected && (
          <g transform={`rotate(${selected.rotation} ${selected.x + selected.w / 2} ${selected.y + selected.h / 2})`}>
            <rect x={selected.x} y={selected.y} width={selected.w} height={selected.h} fill="none" stroke="#fff" strokeWidth={px(4)} pointerEvents="none" />
            <rect x={selected.x} y={selected.y} width={selected.w} height={selected.h} fill="none" stroke="#0f766e" strokeWidth={px(2)} pointerEvents="none" />
            {!selected.locked && handlesOf(selected).map((handle) => {
              const at = { x: selected.x + ((handle.hx + 1) / 2) * selected.w, y: selected.y + ((handle.hy + 1) / 2) * selected.h };
              const rotated = rotatedAround(at, selected);
              return (
                <g key={`${handle.hx}${handle.hy}`} data-handle={`${handle.hx},${handle.hy}`} className="cursor-pointer" onPointerDown={(event) => startResize(event, selected, handle, rotated)}>
                  <circle cx={at.x} cy={at.y} r={px(handle.hx && handle.hy ? 18 : 12)} fill="transparent" />
                  <circle cx={at.x} cy={at.y} r={px(handle.hx && handle.hy ? 7 : 5)} fill="#fff" stroke="#0f766e" strokeWidth={px(2)} pointerEvents="none" />
                </g>
              );
            })}
            {!selected.locked && (
              <g data-handle="rotate" className="cursor-grab" onPointerDown={(event) => begin(event, { kind: 'rotate', item: selected })}>
                <circle cx={selected.x + selected.w / 2} cy={selected.y - px(28)} r={px(16)} fill="transparent" />
                <circle cx={selected.x + selected.w / 2} cy={selected.y - px(28)} r={px(8)} fill="#0f766e" stroke="#fff" strokeWidth={px(2)} pointerEvents="none" />
              </g>
            )}
          </g>
        )}
      </svg>
      {ink && <output className="absolute top-2 left-2 rounded bg-black/70 px-2 py-1 text-xs text-white">{formatLength(ink.w)} × {formatLength(ink.h)}</output>}
      {view.zoom > 1 && <button type="button" className="btn absolute top-2 right-2" onClick={() => setView({ zoom: 1, cx: 0.5, cy: 0.5 })}>Xem cả biển</button>}
    </div>
  );
}

function rotatedAround(point: Point, item: Component): Point {
  const angle = (item.rotation * Math.PI) / 180;
  const [cx, cy] = [item.x + item.w / 2, item.y + item.h / 2];
  const [dx, dy] = [point.x - cx, point.y - cy];
  return { x: cx + dx * Math.cos(angle) - dy * Math.sin(angle), y: cy + dx * Math.sin(angle) + dy * Math.cos(angle) };
}
