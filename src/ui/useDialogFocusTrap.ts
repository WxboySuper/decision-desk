import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not(:disabled)',
  'input:not(:disabled):not([type="hidden"])',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(', ');

const SKIP_INERT_TAGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'TEMPLATE']);

const dialogStack: symbol[] = [];
const inertRefs = new Map<HTMLElement, { count: number; originalInert: boolean }>();
let scrollLockCount = 0;
let priorBodyOverflow: string | null = null;

function isTopDialog(id: symbol): boolean {
  return dialogStack.length > 0 && dialogStack[dialogStack.length - 1] === id;
}

function retainInert(el: HTMLElement): void {
  const existing = inertRefs.get(el);
  if (existing) {
    existing.count += 1;
    el.inert = true;
    return;
  }
  inertRefs.set(el, { count: 1, originalInert: el.inert });
  el.inert = true;
}

function releaseInert(el: HTMLElement): void {
  const existing = inertRefs.get(el);
  if (!existing) return;
  existing.count -= 1;
  if (existing.count <= 0) {
    el.inert = existing.originalInert;
    inertRefs.delete(el);
  }
}

function isFocusableVisible(el: HTMLElement): boolean {
  if (el.hidden) return false;
  if (el.closest('[inert], [aria-hidden="true"], [hidden]')) return false;
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
  }
  return true;
}

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isFocusableVisible);
}

export interface UseDialogFocusTrapOptions {
  /** Whether the focus trap and modal stack entry are active (defaults to true). */
  active?: boolean;
  /** Called when the user presses Escape (if closeOnEscape is enabled). */
  onClose?: () => void;
  /** Whether pressing Escape invokes onClose (defaults to Boolean(onClose)). */
  closeOnEscape?: boolean;
  /** Optional ref to focus when the dialog opens. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Whether to lock document.body scroll while active (defaults to true). */
  lockScroll?: boolean;
}

/**
 * Traps keyboard focus inside a modal dialog container, manages a lightweight stack
 * for nested dialogs, marks outside siblings inert, handles Escape dismissal for the
 * topmost dialog, and restores focus to the previously focused element on unmount.
 * Safe during SSR (never touches `document` or `window` during render).
 */
export function useDialogFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  options: UseDialogFocusTrapOptions = {},
): void {
  const { active = true, onClose, closeOnEscape, initialFocusRef, lockScroll = true } = options;

  const onCloseRef = useRef(onClose);
  const closeOnEscapeRef = useRef(closeOnEscape ?? Boolean(onClose));
  const initialFocusRefHolder = useRef(initialFocusRef);

  onCloseRef.current = onClose;
  closeOnEscapeRef.current = closeOnEscape ?? Boolean(onClose);
  initialFocusRefHolder.current = initialFocusRef;

  useEffect(() => {
    if (!active || typeof document === 'undefined' || typeof window === 'undefined') return;
    const container = containerRef.current;
    if (!container) return;

    const id = Symbol('accessible-dialog');
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    dialogStack.push(id);

    // Mark every sibling along the ancestor chain up to document.body inert,
    // without ever marking any ancestor of the active dialog inert.
    const inerted: HTMLElement[] = [];
    let node: HTMLElement | null = container;
    while (node && node !== document.body) {
      const parent: HTMLElement | null = node.parentElement;
      if (!parent) break;
      for (const child of Array.from(parent.children)) {
        if (child !== node && child instanceof HTMLElement && !SKIP_INERT_TAGS.has(child.tagName)) {
          retainInert(child);
          inerted.push(child);
        }
      }
      node = parent;
    }

    if (lockScroll) {
      if (scrollLockCount === 0) {
        priorBodyOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
      }
      scrollLockCount += 1;
    }

    // Move initial focus inside the dialog if focus isn't already there.
    const preferred = initialFocusRefHolder.current?.current;
    if (preferred && container.contains(preferred) && isFocusableVisible(preferred)) {
      preferred.focus({ preventScroll: true });
    } else if (!container.contains(document.activeElement)) {
      const auto = container.querySelector<HTMLElement>('[autofocus]');
      if (auto && isFocusableVisible(auto)) {
        auto.focus({ preventScroll: true });
      } else {
        const focusables = getFocusableElements(container);
        if (focusables.length > 0) {
          focusables[0].focus({ preventScroll: true });
        } else {
          container.focus({ preventScroll: true });
        }
      }
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTopDialog(id)) return;
      if (event.key === 'Escape') {
        if (!closeOnEscapeRef.current || !onCloseRef.current || event.defaultPrevented) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        onCloseRef.current();
        return;
      }
      if (event.key === 'Tab') {
        const focusables = getFocusableElements(container);
        if (focusables.length === 0) {
          event.preventDefault();
          container.focus({ preventScroll: true });
          return;
        }
        const current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const idx = current ? focusables.indexOf(current) : -1;
        if (idx === -1) {
          event.preventDefault();
          (event.shiftKey ? focusables[focusables.length - 1] : focusables[0]).focus();
        } else if (event.shiftKey && idx === 0) {
          event.preventDefault();
          focusables[focusables.length - 1].focus();
        } else if (!event.shiftKey && idx === focusables.length - 1) {
          event.preventDefault();
          focusables[0].focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);

    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      const stackIdx = dialogStack.lastIndexOf(id);
      if (stackIdx !== -1) dialogStack.splice(stackIdx, 1);

      // Restore inert state BEFORE restoring focus so the previous trigger is focusable again.
      for (const el of inerted) releaseInert(el);

      if (lockScroll) {
        scrollLockCount = Math.max(0, scrollLockCount - 1);
        if (scrollLockCount === 0 && priorBodyOverflow !== null) {
          document.body.style.overflow = priorBodyOverflow;
          priorBodyOverflow = null;
        }
      }

      if (previous?.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [active, containerRef, lockScroll]);
}
