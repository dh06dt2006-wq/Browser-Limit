<#
.SYNOPSIS
  Browser Limit - hard lock for Windows. Run in PowerShell "as Administrator".

.DESCRIPTION
  Force-installs the extension in Chrome, Edge and Brave (and Firefox if you
  give a signed .xpi) through machine policies: the browser hides "Remove"
  and the on/off switch, and only an administrator can undo it. Also closes
  the usual side doors: guest mode, new profiles, incognito/InPrivate,
  and DevTools on the extension's own pages.

  Note: on Windows PCs that are not joined to a domain, Chrome/Edge only
  force-install extensions from their web stores. Publish Browser Limit to
  the Chrome Web Store (unlisted is fine) and pass its ID.

.EXAMPLE
  .\install-windows.ps1 -ExtensionId abcdefghijklmnopabcdefghijklmnop
.EXAMPLE
  .\install-windows.ps1 -ExtensionId abcd... -FirefoxXpi https://example.com/browser-limit.xpi
.EXAMPLE
  .\install-windows.ps1 -ExtensionId abcd... -Uninstall
#>
#Requires -RunAsAdministrator
param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^[a-p]{32}$')]
  [string]$ExtensionId,
  [string]$UpdateUrl = 'https://clients2.google.com/service/update2/crx',
  [string]$FirefoxXpi = '',
  [string]$FirefoxId = 'browser-limit@example.local',
  [switch]$KeepIncognito,
  [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
$entry = "$ExtensionId;$UpdateUrl"

$browsers = @(
  @{ Name = 'Google Chrome';  Key = 'HKLM:\SOFTWARE\Policies\Google\Chrome';        Private = 'IncognitoModeAvailability'; AddProfile = 'BrowserAddPersonEnabled' },
  @{ Name = 'Microsoft Edge'; Key = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge';       Private = 'InPrivateModeAvailability'; AddProfile = 'BrowserAddProfileEnabled' },
  @{ Name = 'Brave';          Key = 'HKLM:\SOFTWARE\Policies\BraveSoftware\Brave';  Private = 'IncognitoModeAvailability'; AddProfile = 'BrowserAddPersonEnabled' }
)

function Ensure-Key([string]$path) {
  # New-Item -Force on an existing registry key would wipe its values, so only create when missing.
  if (-not (Test-Path $path)) { New-Item -Path $path -Force | Out-Null }
}

function Set-Dword([string]$path, [string]$name, [int]$value) {
  New-ItemProperty -Path $path -Name $name -Value $value -PropertyType DWord -Force | Out-Null
}

foreach ($b in $browsers) {
  $forcelist = Join-Path $b.Key 'ExtensionInstallForcelist'
  $managed = @($b.Private, 'BrowserGuestModeEnabled', $b.AddProfile, 'DeveloperToolsAvailability', 'TorDisabled')

  if ($Uninstall) {
    if (Test-Path $forcelist) {
      $props = (Get-ItemProperty $forcelist).PSObject.Properties | Where-Object { $_.Name -match '^\d+$' -and $_.Value -eq $entry }
      foreach ($p in $props) { Remove-ItemProperty -Path $forcelist -Name $p.Name }
    }
    if (Test-Path $b.Key) {
      foreach ($n in $managed) { Remove-ItemProperty -Path $b.Key -Name $n -ErrorAction SilentlyContinue }
    }
    Write-Host "Removed policies for $($b.Name)"
    continue
  }

  Ensure-Key $forcelist
  $existing = (Get-ItemProperty $forcelist).PSObject.Properties | Where-Object { $_.Name -match '^\d+$' }
  if (-not ($existing | Where-Object { $_.Value -eq $entry })) {
    $next = 1
    while ($existing.Name -contains "$next") { $next++ }
    New-ItemProperty -Path $forcelist -Name "$next" -Value $entry -PropertyType String -Force | Out-Null
  }
  if (-not $KeepIncognito) { Set-Dword $b.Key $b.Private 1 }   # 1 = incognito/InPrivate disabled
  Set-Dword $b.Key 'BrowserGuestModeEnabled' 0
  Set-Dword $b.Key $b.AddProfile 0
  Set-Dword $b.Key 'DeveloperToolsAvailability' 0               # 0 = no DevTools on force-installed extensions
  if ($b.Name -eq 'Brave' -and -not $KeepIncognito) { Set-Dword $b.Key 'TorDisabled' 1 }
  Write-Host "Configured $($b.Name)"
}

# Firefox: registry policies (HKLM\SOFTWARE\Policies\Mozilla\Firefox).
$ff = 'HKLM:\SOFTWARE\Policies\Mozilla\Firefox'
if ($Uninstall) {
  if (Test-Path $ff) {
    foreach ($n in @('ExtensionSettings', 'DisablePrivateBrowsing', 'DisableDeveloperTools', 'BlockAboutConfig', 'BlockAboutProfiles')) {
      Remove-ItemProperty -Path $ff -Name $n -ErrorAction SilentlyContinue
    }
    Write-Host 'Removed policies for Firefox'
  }
} elseif ($FirefoxXpi) {
  Ensure-Key $ff
  $settings = @{
    $FirefoxId = @{
      installation_mode = 'force_installed'
      install_url       = $FirefoxXpi
      private_browsing  = $true
    }
  } | ConvertTo-Json -Depth 5 -Compress
  New-ItemProperty -Path $ff -Name 'ExtensionSettings' -Value $settings -PropertyType String -Force | Out-Null
  if (-not $KeepIncognito) { Set-Dword $ff 'DisablePrivateBrowsing' 1 }
  Set-Dword $ff 'DisableDeveloperTools' 1
  Set-Dword $ff 'BlockAboutConfig' 1
  Set-Dword $ff 'BlockAboutProfiles' 1
  Write-Host 'Configured Firefox'
}

Write-Host ''
Write-Host 'Done. Restart the browsers, then check chrome://policy, edge://policy or about:policies.'
