import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const CLOSE_DELAY_MS = 150;
const VIEWPORT_MARGIN = 8;
const GAP = 6;

type HoverPopoverProps = {
  /** Accessible name of the trigger button. */
  label: string;
  trigger: ReactNode;
  children: ReactNode;
  triggerClassName?: string;
  popoverClassName?: string;
};

/**
 * Opens on hover (mouse), tap/click (touch, keyboard) and focus. Stays open while the
 * pointer is over the trigger or the popover, so links inside it can be clicked.
 * Closes on pointer leave (short delay), outside tap or Escape. Positioned with
 * `position: fixed` in a portal (panels keep a transform from their entry animation,
 * which would otherwise clip it) and clamped to the viewport. Opened from the keyboard,
 * focus moves into the popover so its links stay reachable.
 */
export function HoverPopover({ label, trigger, children, triggerClassName = "", popoverClassName = "" }: HoverPopoverProps) {
  const id = useId();
  const root = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number>();
  const lastPointer = useRef<string>("mouse");
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const focusOnOpen = useRef(false);
  const isInside = (node: Node | null) => !!node && (!!root.current?.contains(node) || !!popover.current?.contains(node));

  const cancelClose = useCallback(() => window.clearTimeout(closeTimer.current), []);
  const show = useCallback(() => { cancelClose(); setOpen(true); }, [cancelClose]);
  const scheduleClose = useCallback(() => {
    cancelClose();
    closeTimer.current = window.setTimeout(() => setOpen(false), CLOSE_DELAY_MS);
  }, [cancelClose]);

  useEffect(() => cancelClose, [cancelClose]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!isInside(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setOpen(false); button.current?.focus(); }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) { setPosition(null); return; }
    const place = () => {
      if (!button.current || !popover.current) return;
      const anchor = button.current.getBoundingClientRect();
      const tip = popover.current.getBoundingClientRect();
      const left = Math.max(VIEWPORT_MARGIN, Math.min(window.innerWidth - VIEWPORT_MARGIN - tip.width, anchor.left + anchor.width / 2 - tip.width / 2));
      const below = anchor.bottom + GAP;
      const above = anchor.top - GAP - tip.height;
      const fitsBelow = below + tip.height <= window.innerHeight - VIEWPORT_MARGIN;
      const top = fitsBelow || above < VIEWPORT_MARGIN ? Math.max(VIEWPORT_MARGIN, Math.min(below, window.innerHeight - VIEWPORT_MARGIN - tip.height)) : above;
      setPosition({ left, top });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open]);

  // Focus only once positioned: a `visibility: hidden` element cannot take focus.
  useEffect(() => {
    if (position && focusOnOpen.current) { focusOnOpen.current = false; popover.current?.focus(); }
  }, [position]);

  const onPointerLeave = (event: React.PointerEvent) => { if (event.pointerType === "mouse") scheduleClose(); };

  return (
    <span className="hover-popover" ref={root}>
      <button
        ref={button}
        type="button"
        className={`hover-popover-trigger ${triggerClassName}`}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onPointerDown={(event) => { lastPointer.current = event.pointerType; }}
        onPointerEnter={(event) => { if (event.pointerType === "mouse") show(); }}
        onPointerLeave={onPointerLeave}
        onClick={(event) => {
          if (event.detail === 0) {
            // Keyboard activation: open and move focus inside so links are reachable.
            focusOnOpen.current = !open;
            setOpen((current) => !current);
          } else if (lastPointer.current === "mouse") show(); // already opened by hover; keep it open
          else setOpen((current) => !current);
          lastPointer.current = "mouse";
        }}
        onBlur={(event) => { if (!isInside(event.relatedTarget as Node)) setOpen(false); }}
      >
        {trigger}
      </button>
      {open && createPortal(
        <div
          id={id}
          ref={popover}
          role="dialog"
          aria-label={label}
          tabIndex={-1}
          className={`hover-popover-panel ${popoverClassName}`}
          style={position ?? { left: 0, top: 0, visibility: "hidden" }}
          onPointerEnter={(event) => { if (event.pointerType === "mouse") cancelClose(); }}
          onPointerLeave={onPointerLeave}
          onBlur={(event) => { if (!isInside(event.relatedTarget as Node)) setOpen(false); }}
        >
          {children}
        </div>,
        document.body,
      )}
    </span>
  );
}
