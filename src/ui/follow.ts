/**
 * The follow logic of a log (TASK-721, shared with the strip's terminal by TASK-746): at the end it
 * follows the feed; once the user has scrolled up it stays where it is.
 */
export interface Follow {
  on: boolean;
  atEnd(): boolean;
  /** Put the view at the end. */
  pin(): void;
  /** A scroll event: true when the user made it (`on` says where they are now). */
  scrolled(): boolean;
}

export function createFollow(body: HTMLElement, stickPx: number): Follow {
  /** Where the log put itself at the end. */
  let placed = 0;
  const atEnd = (): boolean => body.scrollHeight - body.scrollTop - body.clientHeight <= stickPx;
  const f: Follow = {
    on: true,
    atEnd,
    pin() {
      body.scrollTop = body.scrollHeight;
      placed = body.scrollTop;
    },
    scrolled() {
      // hidden, or our own move seen late (the box may have changed its height since)
      if (!body.clientHeight || (f.on && body.scrollTop === placed)) return false;
      f.on = atEnd();
      return true;
    },
  };
  return f;
}
