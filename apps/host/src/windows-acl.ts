import { execFileSync } from "node:child_process";
import { join } from "node:path";

const windowsAclScript = `
  $ErrorActionPreference = 'Stop'
  $owner = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
  $system = [System.Security.Principal.SecurityIdentifier]::new('S-1-5-18')
  $section = [System.Security.AccessControl.AccessControlSections]::Access
  function Get-DataAccess($path, $directory) {
    if ($directory) { [System.IO.Directory]::GetAccessControl($path, $section) }
    else { [System.IO.File]::GetAccessControl($path, $section) }
  }
  foreach ($path in (ConvertFrom-Json $env:OPENDUAL_ACL_TARGETS)) {
    $directory = [System.IO.Directory]::Exists($path)
    # A new list, not an edit of the old one: Windows refuses to edit one whose rules are out of order.
    $acl = if ($directory) { [System.Security.AccessControl.DirectorySecurity]::new() }
      else { [System.Security.AccessControl.FileSecurity]::new() }
    $acl.SetAccessRuleProtection($true, $false)
    $inherit = if ($directory) { 'ContainerInherit, ObjectInherit' } else { 'None' }
    foreach ($identity in @($owner, $system)) {
      $rule = [System.Security.AccessControl.FileSystemAccessRule]::new(
        $identity, 'FullControl', $inherit, 'None', 'Allow')
      $acl.AddAccessRule($rule)
    }
    if ($directory) { [System.IO.Directory]::SetAccessControl($path, $acl) }
    else { [System.IO.File]::SetAccessControl($path, $acl) }
    $verified = Get-DataAccess $path $directory
    $other = @($verified.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier]) |
      Where-Object { $_.IdentityReference -ne $owner -and $_.IdentityReference -ne $system })
    if (-not $verified.AreAccessRulesProtected -or $other.Count) { throw 'Access restrictions could not be verified.' }
  }
`;

/** Leaves only the current user and SYSTEM with access to these paths, and checks that it worked. */
export function restrictWindowsAccess(paths: readonly string[]): void {
  const powershell = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const command = Buffer.from(windowsAclScript, "utf16le").toString("base64");
  try {
    execFileSync(powershell, ["-NoProfile", "-NonInteractive", "-EncodedCommand", command], {
      env: { ...process.env, OPENDUAL_ACL_TARGETS: JSON.stringify(paths) },
      windowsHide: true, timeout: 15_000, stdio: "pipe",
    });
  } catch (cause) {
    throw new Error("Could not restrict access to the OpenDual data directory.", { cause });
  }
}
