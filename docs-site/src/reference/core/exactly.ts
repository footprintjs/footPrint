/** `text` for a pattern that must find these letters and nothing else. */
export const exactly = (text: string) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
