/** "tool_error_streak" → "Tool error streak": readable labels for ids. */
export function words(value: string): string {
  const text = value.replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Time left as "4:05", or in whole hours when there is an hour or more. */
export function timeLeft(seconds: number): string {
  return seconds >= 3600 ? `${Math.floor(seconds / 3600)} h` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** An approval's input as indented JSON, with direction-control characters shown as escapes so text cannot hide. */
export function approvalInput(value: unknown): string {
  return JSON.stringify(value ?? null, null, 2).replace(/\p{Bidi_Control}/gu, (character) =>
    "\\u" + character.charCodeAt(0).toString(16).padStart(4, "0"),
  );
}
