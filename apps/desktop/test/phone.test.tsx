import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { RemotePhone } from "../src/renderer/phone.tsx";

it("points a remote desktop at pairing on the server, with no local toggle or Pair button", () => {
  const html = renderToStaticMarkup(<RemotePhone remote={{ name: "Home server", target: "ops@vps.example" }} />);
  expect(html).toContain("Home server");
  expect(html).toContain("ops@vps.example");
  expect(html).toContain("Phone pairing is done on the server.");
  expect(html).toContain("sudo opendual phone-access tailscale");
  expect(html).toContain("sudo opendual pair");
  expect(html).not.toContain("Pair a phone");
  expect(html).not.toContain('type="checkbox"');
});
