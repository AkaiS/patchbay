import type { KeyboardEvent } from "react";

/**
 * The key rule for every Discussion text box (SPEC §7.3): Enter sends, Shift+Enter adds a
 * line, and Enter while an input method is composing text (e.g. Japanese) confirms the
 * text instead of sending.
 */
export function sendsOnEnter(e: { key: string; shiftKey: boolean; isComposing: boolean }): boolean {
  return e.key === "Enter" && !e.shiftKey && !e.isComposing;
}

/** An `onKeyDown` handler that calls `send` by `sendsOnEnter`. */
export function onEnterSend(send: () => void) {
  return (e: KeyboardEvent) => {
    if (!sendsOnEnter({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing })) { return; }
    e.preventDefault();
    send();
  };
}
