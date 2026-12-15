import { hostChat } from "./host-chat.ts";
import { openTerminal, terminalText } from "./terminal.ts";

const terminal = openTerminal();
try {
  console.log("OpenDual. Type a message. Ctrl+C stops a run or exits when idle.\n");
  // Loaded only when asked for: it brings in the whole agent, which more than doubles the normal chat's startup.
  if (process.argv.includes("--direct", 2)) await (await import("./direct.ts")).directChat(terminal);
  else await hostChat(terminal);
} catch (error) {
  console.error(error instanceof Error ? terminalText(error.message) : "OpenDual could not finish the chat.");
  process.exitCode = 1;
} finally {
  terminal.close();
}
