/** How long the save-to-board popup stays up after a confirmed save. */
export const SAVE_TO_BOARD_AUTO_CLOSE_MS = 2000;

type Schedule = (fn: () => void, ms: number) => unknown;
type Cancel = (id: unknown) => void;

export type SaveToBoardAutoClose = {
  /** Start or replace the single pending close. A later save does not stack timers. */
  arm: (close: () => void) => void;
  /** Revert, manual close, unmount, or a save that must not dismiss the popup. */
  clear: () => void;
};

/**
 * Confirmed save (success copy, revert available) may arm the close.
 * A failed save, a revert, or a close/unmount that bumped the session must not.
 */
export function shouldArmSaveToBoardAutoClose(
  saved: boolean,
  sessionAtStart: number,
  sessionNow: number,
): boolean {
  return saved && sessionAtStart === sessionNow;
}

export function createSaveToBoardAutoClose(
  delayMs = SAVE_TO_BOARD_AUTO_CLOSE_MS,
  schedule: Schedule = (fn, ms) => setTimeout(fn, ms),
  cancel: Cancel = (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
): SaveToBoardAutoClose {
  let pending: unknown = null;
  return {
    arm(close) {
      if (pending != null) cancel(pending);
      const scheduled = schedule(() => {
        // A cleared or replaced timer must not close, and must not drop the newer one.
        if (pending !== scheduled) return;
        pending = null;
        close();
      }, delayMs);
      pending = scheduled;
    },
    clear() {
      if (pending == null) return;
      cancel(pending);
      pending = null;
    },
  };
}
