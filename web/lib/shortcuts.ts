/**
 * The owner's hidden shortcuts: Alt+Shift+R (refresh) and Alt+Shift+T (role
 * tracks).
 *
 * Matched on the physical key (`event.code`), not the character it typed.
 * On Windows Alt+Shift also switches the input language, so with a second
 * layout installed (Telugu, Hindi, ...) the same key can arrive as another
 * character and `event.key === "t"` would never match. The character is still
 * accepted as a fallback for keyboards that report no code. Ctrl/Meta combos
 * are left alone, and the shortcut works with the cursor in a text field: an
 * Alt+Shift chord types nothing there.
 */
export interface ShortcutEvent {
  altKey: boolean;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  code?: string;
  key?: string;
}

export function isOwnerShortcut(event: ShortcutEvent, letter: "r" | "t"): boolean {
  if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) return false;
  if (event.code === `Key${letter.toUpperCase()}`) return true;
  return (event.key ?? "").toLowerCase() === letter;
}
