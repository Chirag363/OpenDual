// Run by `opendual setup` as the opendual user, so Codex's files in its own folder belong to that account.
// With no argument it prints the models the ChatGPT plan offers, one per line; with a model ID it checks that one is there.
import { chatGptSignIn, findCodex, listCodexModels } from "./codex.ts";

try {
  const find = () => findCodex(process.env);
  const status = await chatGptSignIn(find, process.env, () => {}).status();
  if (!status.found) throw new Error("Codex is not installed on this server.");
  if (!status.signedIn) throw new Error(status.problem ?? "ChatGPT is not signed in on this server.");
  const models = await listCodexModels((await find())!, process.env);
  const wanted = process.argv[2];
  if (wanted === undefined) console.log(models.map(({ id }) => id).join("\n"));
  else if (!models.some(({ id }) => id === wanted)) throw new Error(`Your ChatGPT plan does not offer ${wanted}.`);
  else console.error(`Signed in as ${status.signedIn}.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not check Codex.");
  process.exitCode = 1;
}
