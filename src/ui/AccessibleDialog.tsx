import { useRef, type HTMLAttributes, type ReactNode, type RefObject } from 'react';
import { useDialogFocusTrap } from './useDialogFocusTrap';

export { useDialogFocusTrap, getFocusableElements, type UseDialogFocusTrapOptions } from './useDialogFocusTrap';

export interface AccessibleDialogProps extends Omit<HTMLAttributes<HTMLElement>, 'role'> {
  /** Underlying element tag to preserve existing semantic/CSS layout (defaults to 'div'). */
  as?: 'div' | 'section';
  /** Whether the dialog behaves as a modal with focus trap and aria-modal="true" (defaults to true). */
  modal?: boolean;
  /** Programmatic accessible name when no visible heading is referenced via ariaLabelledBy. */
  ariaLabel?: string;
  /** ID of the heading element that labels this dialog. */
  ariaLabelledBy?: string;
  /** Optional ID of an element that describes this dialog. */
  ariaDescribedBy?: string;
  /** Called when dismissed via Escape (when closeOnEscape is true). */
  onClose?: () => void;
  /** Whether Escape triggers onClose (defaults to Boolean(onClose)). */
  closeOnEscape?: boolean;
  /** Optional ref to focus when the dialog opens. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Whether to lock body scroll while modal is open (defaults to true). */
  lockScroll?: boolean;
  children?: ReactNode;
}

/**
 * Shared accessible modal dialog wrapper providing role="dialog", aria-modal,
 * programmatic labeling, focus trapping, nested modal stack management, Escape
 * dismissal, and focus restoration without changing existing CSS class names.
 */
export function AccessibleDialog({
  as = 'div',
  modal = true,
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  onClose,
  closeOnEscape,
  initialFocusRef,
  lockScroll = true,
  tabIndex,
  children,
  ...rest
}: AccessibleDialogProps) {
  const containerRef = useRef<HTMLDivElement & HTMLElement>(null);

  useDialogFocusTrap(containerRef, {
    active: modal,
    onClose,
    closeOnEscape,
    initialFocusRef,
    lockScroll,
  });

  const sharedProps = {
    ...rest,
    ref: containerRef,
    role: 'dialog' as const,
    'aria-modal': (modal ? 'true' : 'false') as 'true' | 'false',
    'aria-label': ariaLabel,
    'aria-labelledby': ariaLabelledBy,
    'aria-describedby': ariaDescribedBy,
    tabIndex: tabIndex ?? (modal ? -1 : undefined),
  };

  if (as === 'section') {
    return <section {...sharedProps}>{children}</section>;
  }
  return <div {...sharedProps}>{children}</div>;
}
