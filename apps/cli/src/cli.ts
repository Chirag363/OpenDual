import { parseArgs } from "node:util";
import { hostChat, listChats, listCounterparts } from "./host-chat.ts";
import { openTerminal, terminalText } from "./terminal.ts";

const USAGE = `Usage: pnpm chat [options]

  --counterpart <name>  Chat with one of your bots (default: your Dual)
  --list                Show your Dual and its bots, by area
  --chats               List chats for the selected counterpart
  --resume <id>         Read and reopen an existing chat
  --direct              Chat without the host. Counterparts and what they may use
                        are saved by the host, so they are not available here.
  --help                Show this help

On a server, "opendual setup" chooses the model. See "opendual setup --help".
`;

let terminal: ReturnType<typeof openTerminal> | undefined;

async function chat(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: { chats: { type: "boolean" }, resume: { type: "string" }, counterpart: { type: "string" }, list: { type: "boolean" }, direct: { type: "boolean" }, help: { type: "boolean" } },
  });
  if ([values.list, values.chats, values.resume !== undefined, values.direct].filter(Boolean).length > 1) {
    throw new Error('Choose one of --list, --chats, --resume or --direct.');
  }
  if ((values.direct || values.resume !== undefined) && values.counterpart !== undefined) {
    throw new Error("Counterparts are saved by the host. Leave out --direct to use them.");
  }
  if (values.help) console.log(USAGE);
  else if (values.list) await listCounterparts();
  else if (values.chats) await listChats(values.counterpart);
  else {
    terminal = openTerminal();
    console.log("OpenDual. Type a message. Ctrl+C stops a run or exits when idle.\n");
    // Loaded only when asked for: it brings in the whole agent, which more than doubles the normal chat's startup.
    if (values.direct) await (await import("./direct.ts")).directChat(terminal);
    else await hostChat(terminal, values.counterpart, values.resume);
  }
}

try {
  const args = process.argv.slice(2).filter((arg) => arg !== "--"); // pnpm chat -- --list passes the separator on
  if (args[0] === "setup") await (await import("./setup.ts")).setup(args.slice(1));
  else await chat(args);
} catch (error) {
  console.error(error instanceof Error ? terminalText(error.message) : "OpenDual could not finish.");
  process.exitCode = 1;
} finally {
  terminal?.close();
}
