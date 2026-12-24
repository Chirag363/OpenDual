import { CompanionError } from "@opendual/companion-client";
import { expect, it } from "vitest";
import "./screens.tsx"; // React Native's stand-ins
import { errorText } from "../src/remote";

it("says a change may have worked only when no answer came", () => {
  const silent = new CompanionError(0, "Tried: http://192.0.2.1", true);
  expect(errorText(silent, "Failed.")).toMatch(/may have worked/);
  expect(errorText(silent, "Failed.", true)).toMatch(/^OpenDual did not answer in time\. Check that it is open/);
  expect(errorText(new CompanionError(409, "Check this phone's clock.", true), "Failed.")).toBe("Check this phone's clock.");
  expect(errorText("odd", "Failed.")).toBe("Failed.");
});
