import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { type PointerEvent, type WheelEvent, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { WellPhoto } from "../../services/wellsApi";
import { wellPhotoAltText, wellPhotoUploadedLabel } from "./wellPhotoUpload";

const maxZoom = 4;
const swipeDistance = 50;
/** Marks the history entry added while the viewer is open, so Back closes it. */
const historyFlag = "wellPhotoViewer";

type Point = { x: number; y: number };
type View = { scale: number; x: number; y: number };
const fitted: View = { scale: 1, x: 0, y: 0 };

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Full-screen view of a well's photos, with zoom, swipe and the full description. */
export function WellPhotoViewer({
  photos,
  position,
  wellName,
  onMove,
  onClose,
}: {
  photos: WellPhoto[];
  position: number;
  wellName: string;
  onMove: (step: number) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [view, setView] = useState<View>(fitted);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<{
    start: Point;
    onPhoto: boolean;
    pinch?: { distance: number; scale: number };
    moved: boolean;
    lastTap?: number;
  }>({ start: { x: 0, y: 0 }, onPhoto: false, moved: false });
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const photo = photos[position];
  const count = photos.length;

  // Open as a modal, lock the page behind and give Back the job of closing it.
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const previousOverflow = document.body.style.overflow;
    const opener = document.activeElement;
    document.body.style.overflow = "hidden";
    element.showModal();
    closeButton.current?.focus();
    window.history.pushState({ ...window.history.state, [historyFlag]: true }, "", window.location.href);
    const onPopState = () => {
      if (!window.history.state?.[historyFlag]) onCloseRef.current();
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
      element.close();
      document.body.style.overflow = previousOverflow;
      if (window.history.state?.[historyFlag]) window.history.back();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  // Every photo starts fitted to the screen.
  useEffect(() => setView(fitted), [photo?.id]);

  if (!photo) return null;

  const requestClose = () => {
    if (window.history.state?.[historyFlag]) window.history.back();
    else onClose();
  };

  /** Keeps a zoomed photo from being dragged out of the screen. */
  const clamp = (next: View): View => {
    const scale = Math.min(maxZoom, Math.max(1, next.scale));
    if (scale === 1) return fitted;
    const rect = stage.current?.getBoundingClientRect();
    const limitX = rect ? (rect.width * (scale - 1)) / 2 : Infinity;
    const limitY = rect ? (rect.height * (scale - 1)) / 2 : Infinity;
    return {
      scale,
      x: Math.min(limitX, Math.max(-limitX, next.x)),
      y: Math.min(limitY, Math.max(-limitY, next.y)),
    };
  };

  const toggleZoom = () => setView((current) => (current.scale > 1 ? fitted : clamp({ scale: 2, x: 0, y: 0 })));

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    // Captured pointers report the stage as their target later: note where the touch began.
    const onPhoto = event.target instanceof HTMLImageElement;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = [...pointers.current.values()];
    if (points.length === 1) {
      gesture.current = { ...gesture.current, start: points[0], onPhoto, pinch: undefined, moved: false };
    } else if (points.length === 2) {
      gesture.current = { ...gesture.current, pinch: { distance: distance(points[0], points[1]), scale: view.scale }, moved: true };
    }
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;
    const point = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, point);
    const points = [...pointers.current.values()];
    const { pinch, start } = gesture.current;
    if (pinch && points.length >= 2) {
      const scale = (pinch.scale * distance(points[0], points[1])) / pinch.distance;
      setView((current) => clamp({ ...current, scale }));
      return;
    }
    if (distance(point, start) > 8) gesture.current.moved = true;
    if (view.scale > 1) {
      setView((current) => clamp({ ...current, x: current.x + point.x - previous.x, y: current.y + point.y - previous.y }));
    }
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const point = pointers.current.get(event.pointerId);
    pointers.current.delete(event.pointerId);
    if (!point || pointers.current.size > 0) return;
    const { start, onPhoto, moved, pinch, lastTap } = gesture.current;
    if (pinch) return;
    const dx = point.x - start.x;
    const dy = point.y - start.y;
    if (view.scale === 1 && count > 1 && Math.abs(dx) > swipeDistance && Math.abs(dx) > Math.abs(dy)) {
      onMove(dx < 0 ? 1 : -1);
      return;
    }
    if (moved) return;
    // A tap on the dark area around the photo closes; a double tap on the photo zooms
    // (a mouse double click is handled by onDoubleClick).
    if (!onPhoto && view.scale === 1) {
      requestClose();
      return;
    }
    if (event.pointerType === "mouse") return;
    const now = event.timeStamp;
    if (onPhoto && lastTap && now - lastTap < 300) {
      toggleZoom();
      gesture.current.lastTap = undefined;
    } else {
      gesture.current.lastTap = now;
    }
  };

  const onPointerCancel = (event: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
  };

  // Trackpad pinch (and Ctrl + wheel) zooms on computers.
  const onWheel = (event: WheelEvent<HTMLDivElement>) => {
    if (!event.ctrlKey) return;
    const scale = view.scale * Math.exp(-event.deltaY / 200);
    setView((current) => clamp({ ...current, scale }));
  };

  const uploaded = wellPhotoUploadedLabel(photo.createdAt, photo.createdByName);
  const description = photo.description?.trim();

  return createPortal(
    <dialog
      ref={dialog}
      className="well-photo-viewer"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
      onKeyDown={(event) => {
        if (count < 2) return;
        if (event.key === "ArrowLeft") onMove(-1);
        else if (event.key === "ArrowRight") onMove(1);
        else return;
        event.preventDefault();
      }}
    >
      <header className="well-photo-viewer-bar">
        <h2 id={titleId}>
          Fotos de {wellName}
          {count > 1 && <span aria-live="polite"> · {position + 1} / {count}</span>}
        </h2>
        <button ref={closeButton} type="button" className="well-photo-viewer-close" aria-label="Cerrar foto ampliada" onClick={requestClose}>
          <X size={22} aria-hidden="true" />
        </button>
      </header>
      <div
        ref={stage}
        className={`well-photo-viewer-stage${view.scale > 1 ? " is-zoomed" : ""}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onWheel={onWheel}
        onDoubleClick={() => {
          if (gesture.current.onPhoto) toggleZoom();
        }}
      >
        <img
          key={photo.id}
          src={photo.url}
          alt={wellPhotoAltText(photo.description, position, count, wellName)}
          draggable={false}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
        />
        {count > 1 && (
          <>
            <button type="button" className="well-photo-viewer-nav is-prev" aria-label="Foto anterior" onPointerDown={(event) => event.stopPropagation()} onClick={() => onMove(-1)}>
              <ChevronLeft size={28} aria-hidden="true" />
            </button>
            <button type="button" className="well-photo-viewer-nav is-next" aria-label="Foto siguiente" onPointerDown={(event) => event.stopPropagation()} onClick={() => onMove(1)}>
              <ChevronRight size={28} aria-hidden="true" />
            </button>
          </>
        )}
      </div>
      {(description || uploaded) && (
        <footer className="well-photo-viewer-caption">
          {description && <p className="well-photo-description">{description}</p>}
          {uploaded && <p className="well-photo-uploaded">{uploaded}</p>}
        </footer>
      )}
    </dialog>,
    document.body,
  );
}
