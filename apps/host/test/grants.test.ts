import { expect, it } from "vitest";
import { createGrantSchema, DEFAULT_COUNTERPART_ID as ID, grantFolderSchema } from "@opendual/protocol";
import { SqliteStore } from "../src/sqlite-store.ts";

const ROOT = "/project";
const DAY = 86_400_000;
const file = (path: string) => ({ path, content: "x" });

function fixture(input: object = {}) {
  const store = new SqliteStore(":memory:");
  store.grants.create(ID, ROOT, createGrantSchema.parse({ folder: "reports/weekly", ...input }), 0);
  return { store, use: (path: string, now = 1, root = ROOT) => store.grants.use(ID, root, file(path), now) };
}

it("covers files inside the folder and nothing around it", () => {
  const { store, use } = fixture();
  expect(use("reports/weekly/one.md")).toBeDefined();
  expect(use("./reports\\weekly/deep/two.md")).toBeDefined();
  for (const path of ["reports/weekly", "reports/other.md", "reports/weekly-2/x.md", "x.md", "Reports/weekly/x.md", "reports/weekly./x.md",
    "reports/weekly/../../x.md", "/reports/weekly/x.md", "C:/reports/weekly/x.md", "reports/weekly/.git/hooks/x", "reports/weekly/.env",
    "reports/weekly/GIT~1/hooks/pre-commit", "reports/weekly/ENV~1", "reports/weekly/.\u200cgit/x", "reports/weekly/\u200c.git/x"]) {
    expect(use(path), path).toBeUndefined();
  }
  expect(use("reports/weekly/one.md", 1, "/another-project")).toBeUndefined();
  expect(store.grants.use(ID, ROOT, { content: "x" }, 1)).toBeUndefined();
  store.close();
});

it("ends at its expiry, at its daily count and when the owner removes it, and keeps the folder name for the record", () => {
  const { store, use } = fixture({ days: 1, perDay: 2 });
  const id = use("reports/weekly/1.md", 10)!;
  expect(use("reports/weekly/2.md", 20)).toBe(id);
  expect(use("reports/weekly/3.md", 30)).toBeUndefined();
  expect(store.grants.list(ID, ROOT, 30)).toMatchObject([{ folder: "reports/weekly", usedToday: 2, expiresAt: DAY }]);
  // Allowing it again replaces it without resetting what it did today.
  store.grants.create(ID, ROOT, createGrantSchema.parse({ folder: "reports/weekly", days: 7, perDay: 3 }), 40);
  expect(store.grants.list(ID, ROOT, 40)).toHaveLength(1);
  const next = use("reports/weekly/3.md", 50)!;
  expect(use("reports/weekly/4.md", 60)).toBeUndefined();
  expect(use("reports/weekly/4.md", DAY + 60)).toBe(next);
  expect(use("reports/weekly/5.md", 8 * DAY)).toBeUndefined();
  expect(store.grants.revoke(next, 70)).toBe(ID);
  expect(use("reports/weekly/5.md", DAY + 70)).toBeUndefined();
  expect(store.grants.folderOf(next)).toBe("reports/weekly");
  store.close();
});

it("accepts only named folders inside the project", () => {
  expect(grantFolderSchema.parse("./reports//weekly\\ ")).toBe("reports/weekly");
  for (const path of ["", ".", "./", "/", "..", "a/../b", "/etc", "\\\\server\\share", "C:\\x", ".git", "a/.github", "GIT~1/hooks", "a.", "a\nb"]) {
    expect(grantFolderSchema.safeParse(path).success, JSON.stringify(path)).toBe(false);
  }
});
