import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { prepareDataDirectory } from "../src/private-data.ts";

vi.unmock("../src/windows-acl.ts"); // the real access change is what this file tests

it("makes an existing data directory and legacy runtime files private", async () => {
  const directory = await mkdtemp(join(tmpdir(), "opendual-permissions-"));
  const notes = join(directory, "notes.md");
  try {
    await writeFile(notes, "Test note", { mode: 0o644 });
    prepareDataDirectory(directory);
    if (process.platform === "win32") {
      const powershell = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
      const script = `
        $ErrorActionPreference = 'Stop'
        $owner = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
        foreach ($path in (ConvertFrom-Json $env:OPENDUAL_ACL_CHECK_TARGETS)) {
          $section = [System.Security.AccessControl.AccessControlSections]::Access
          $acl = if ([System.IO.Directory]::Exists($path)) { [System.IO.Directory]::GetAccessControl($path, $section) }
            else { [System.IO.File]::GetAccessControl($path, $section) }
          $rules = $acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])
          if (-not $acl.AreAccessRulesProtected -or @($rules | Where-Object {
            $_.IdentityReference.Value -ne $owner -and $_.IdentityReference.Value -ne 'S-1-5-18'
          }).Count) { throw 'The runtime artifact has a broader ACL than expected.' }
        }
      `;
      expect(() => execFileSync(powershell, ["-NoProfile", "-NonInteractive", "-Command", script], {
        env: { ...process.env, OPENDUAL_ACL_CHECK_TARGETS: JSON.stringify([directory, notes]) },
        windowsHide: true, timeout: 15_000, // what the host allows its own PowerShell
      })).not.toThrow();
    } else {
      expect((await stat(directory)).mode & 0o777).toBe(0o700);
      expect((await stat(notes)).mode & 0o777).toBe(0o600);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 35_000); // two PowerShell runs

it.runIf(process.platform === "win32")("replaces a permission list Windows will not edit, as sandbox tools leave behind", async () => {
  const directory = await mkdtemp(join(tmpdir(), "opendual-acl-order-"));
  try {
    // An allow rule before a deny rule is out of order: Windows applies it but refuses to change it.
    const script = `
      $ErrorActionPreference = 'Stop'
      $me = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
      $acl = [System.Security.AccessControl.DirectorySecurity]::new()
      $acl.SetSecurityDescriptorSddlForm("D:P(A;OICI;FA;;;$me)(D;OICI;FW;;;BG)", 'Access')
      [System.IO.Directory]::SetAccessControl($env:OPENDUAL_ACL_CHECK_TARGET, $acl)
      [System.IO.Directory]::GetAccessControl($env:OPENDUAL_ACL_CHECK_TARGET, 'Access').AreAccessRulesCanonical
    `;
    const powershell = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const canonical = execFileSync(powershell, ["-NoProfile", "-NonInteractive", "-Command", script], {
      env: { ...process.env, OPENDUAL_ACL_CHECK_TARGET: directory }, windowsHide: true, timeout: 15_000, encoding: "utf8",
    });
    expect(canonical.trim()).toBe("False");
    expect(() => prepareDataDirectory(directory)).not.toThrow();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 35_000); // two PowerShell runs

it("keeps starting when unknown files appear in its own directory", async () => {
  const directory = await mkdtemp(join(tmpdir(), "opendual-owned-"));
  try {
    // Legacy layout: OpenDual's files plus OS clutter, no marker yet.
    await writeFile(join(directory, "notes.md"), "Test note");
    await writeFile(join(directory, "desktop.ini"), "[.ShellClassInfo]");
    prepareDataDirectory(directory);
    expect(existsSync(join(directory, ".opendual-data"))).toBe(true);
    // Once marked, files OpenDual does not know about no longer block startup.
    await writeFile(join(directory, "notes.md~"), "Editor backup");
    expect(() => prepareDataDirectory(directory)).not.toThrow();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 35_000); // two PowerShell runs

it("still refuses a directory that holds someone else's files", async () => {
  const directory = await mkdtemp(join(tmpdir(), "opendual-foreign-"));
  try {
    await writeFile(join(directory, "report.docx"), "Not OpenDual's");
    expect(() => prepareDataDirectory(directory)).toThrow("dedicated OpenDual data directory");
    expect(existsSync(join(directory, ".opendual-data"))).toBe(false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it("adopts a data directory that already holds Codex's folder, as a server's setup leaves it", async () => {
  const directory = await mkdtemp(join(tmpdir(), "opendual-codex-folder-"));
  try {
    await mkdir(join(directory, "codex"));
    expect(() => prepareDataDirectory(directory)).not.toThrow();
    await mkdir(join(directory, "other"));
    await rm(join(directory, ".opendual-data"));
    expect(() => prepareDataDirectory(directory)).toThrow("dedicated OpenDual data directory");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
