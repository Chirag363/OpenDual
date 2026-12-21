import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { DesktopApi } from "../src/shared/bridge.ts";
import { PhoneSection } from "../src/renderer/phone.tsx";

it("offers a server's own phone access, not this computer's, while a server is in use", () => {
  const html = renderToStaticMarkup(<PhoneSection api={{} as DesktopApi} server="Home server" />);
  expect(html).toContain("reach OpenDual on Home server");
  expect(html).toContain("Tailscale");
  expect(renderToStaticMarkup(<PhoneSection api={{} as DesktopApi} />)).toContain("on this network");
});
