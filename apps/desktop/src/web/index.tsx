// OpenDual in a browser tab: the sign-in page, then the desktop app's own screens.
import { createRoot } from "react-dom/client";
import { App } from "../renderer/app.tsx";
import { OpenDualMark } from "../renderer/brand-mark.tsx";
import { applyTheme, readTheme } from "../renderer/theme.ts";
import { errorText } from "../shared/model-setup.ts";
import { signedIn, webApi } from "./api.ts";
import { SignInPage } from "./sign-in.tsx";
import "../renderer/style.css";

const root = createRoot(document.getElementById("root")!);
const show = (signed: boolean, code?: string, problem?: string) => root.render(<>
  <div className="title-bar"><OpenDualMark /><span>OpenDual</span></div>
  {signed ? <App api={window.openDual} /> : <SignInPage code={code} problem={problem} done={() => show(true)} />}
</>);

window.openDual = webApi(() => show(false));
applyTheme(readTheme());

// A link pasted into this tab only changes what is after the #, which does not load the page again.
addEventListener("hashchange", () => { if (location.hash.startsWith("#code=")) location.reload(); });
const code = new URLSearchParams(location.hash.slice(1)).get("code") ?? undefined;
// Out of the address bar and the history, where someone could read it.
if (code) history.replaceState(null, "", location.pathname);
signedIn().then((signed) => show(signed, code), (error: unknown) => show(false, code, errorText(error, "OpenDual can't be reached.")));
