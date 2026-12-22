import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { boardPageDelay, clampPage, FIRST_BOARD_PAGE, stepBoardPage } from './broadcast-board-pages';

export function useBoardPageClock(count: number, { running = true, duration, identity = '' }: {
  running?: boolean; duration?: number; identity?: string;
} = {}) {
  const [selection, setSelection] = useState(() => ({ identity, page: FIRST_BOARD_PAGE }));
  if (selection.identity !== identity) setSelection({ identity, page: FIRST_BOARD_PAGE });

  const page = selection.identity === identity ? selection.page : FIRST_BOARD_PAGE;
  const index = clampPage(page.index, count);
  if (page.index !== index) setSelection({ identity, page: { ...page, index } });

  const delay = boardPageDelay(page, count, running, duration);
  const advance = useEffectEvent((scheduledPage: typeof page, scheduledIdentity: string) => {
    setSelection(current => delay === null || current.identity !== scheduledIdentity || current.page !== scheduledPage ? current : {
      identity: current.identity, page: stepBoardPage(current.page, count, 1),
    });
  });
  useEffect(() => {
    if (delay === null) return;
    const timer = window.setTimeout(() => advance(page, identity), delay);
    return () => window.clearTimeout(timer);
  }, [delay, identity, page]);

  return {
    index, held: page.held,
    reset: useCallback((start = FIRST_BOARD_PAGE) => setSelection({ identity, page: { ...start } }), [identity]),
    step: (direction: 1 | -1) => setSelection(current => ({ identity, page: stepBoardPage(current.page, count, direction) })),
    toggleHold: () => setSelection(current => ({ identity, page: { ...current.page, held: !current.page.held } })),
  };
}
