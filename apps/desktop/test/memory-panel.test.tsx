import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DEFAULT_COUNTERPART_ID, type SavedFact } from "@opendual/protocol";
import { FactItem } from "../src/renderer/memory.tsx";

const learnedFact: SavedFact = {
  id: "a".repeat(32),
  owner: DEFAULT_COUNTERPART_ID,
  text: "Prefers checklists with links.",
  recipients: [],
  source: "learned",
  pinned: false,
  createdAt: 1,
  lastUsedAt: 0,
  useCount: 0,
};

const manualFact: SavedFact = {
  ...learnedFact,
  id: "b".repeat(32),
  text: "Lives in Mumbai.",
  source: "owner",
  pinned: true,
};

it("marks learned facts and gives them a one-click Forget action", () => {
  const html = renderToStaticMarkup(
    <FactItem fact={learnedFact} scopeId={DEFAULT_COUNTERPART_ID} profiles={[]} busy={false}
      setConfirm={() => {}} change={() => {}} />,
  );
  expect(html).toContain(">Learned<");
  expect(html).toContain('aria-label="Forget learned fact: Prefers checklists with links."');
  expect(html).not.toContain("Forget for everyone");
});

it("marks pinned owner facts and keeps confirmation for forgetting them", () => {
  const html = renderToStaticMarkup(
    <FactItem fact={manualFact} scopeId={DEFAULT_COUNTERPART_ID} profiles={[]} busy={false}
      confirm={manualFact.id} setConfirm={() => {}} change={() => {}} />,
  );
  expect(html).not.toContain(">Learned<");
  expect(html).toContain(">Pinned<");
  expect(html).toContain("Unpin");
  expect(html).toContain("Forget for everyone");
});
