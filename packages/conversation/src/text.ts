/** "tool_error_streak" → "Tool error streak": readable labels for ids. */
export function words(value: string): string {
  const text = value.replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** An approval's input as indented JSON, with direction-control characters shown as escapes so text cannot hide. */
export function approvalInput(value: unknown): string {
  return JSON.stringify(value ?? null, null, 2).replace(/\p{Bidi_Control}/gu, (character) =>
    "\\u" + character.charCodeAt(0).toString(16).padStart(4, "0"),
  );
}
