param(
  [int]$Port = 47900
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$log = Join-Path $root 'tunnel.log'
$err = Join-Path $root 'tunnel.err.log'
$cloudflared = Join-Path $root 'cloudflared.exe'

Write-Host "Assistant Sync Server"
Write-Host "Папка: $root"
Write-Host ""

$existing = Get-CimInstance Win32_Process -Filter "name = 'node.exe'" |
  Where-Object { $_.CommandLine -like '*server.mjs*' }
if (-not $existing) {
  $env:PORT = "$Port"
  Start-Process -FilePath 'node' -ArgumentList 'server.mjs' `
    -WorkingDirectory $root -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $root 'server.log') `
    -RedirectStandardError (Join-Path $root 'server.err.log')
  Write-Host "Сервер запущен на порту $Port"
} else {
  Write-Host "Сервер уже запущен"
}

if (-not (Test-Path $cloudflared)) {
  Write-Host "Скачиваю cloudflared…"
  Invoke-WebRequest -UseBasicParsing `
    'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' `
    -OutFile $cloudflared
}

if (Test-Path $log) { Remove-Item $log -Force }
if (Test-Path $err) { Remove-Item $err -Force }

Start-Process -FilePath $cloudflared `
  -ArgumentList 'tunnel', '--url', "http://127.0.0.1:$Port", '--no-autoupdate' `
  -RedirectStandardOutput $log -RedirectStandardError $err -WindowStyle Hidden

$url = $null
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 500
  if (Test-Path $err) {
    $match = Select-String -Path $err -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' |
      Select-Object -First 1
    if ($match) {
      $url = $match.Matches[0].Value
      break
    }
  }
}

Write-Host ""
if ($url) {
  Write-Host "Публичный адрес: $url" -ForegroundColor Green
  Write-Host "Введите его в Assistant → Настройки → Синхронизация → Облако."
} else {
  Write-Host "Туннель ещё запускается. Адрес появится в $err"
}
Write-Host "Локальный адрес: http://127.0.0.1:$Port"
Write-Host ""
Write-Host "Окно можно закрыть — сервер и туннель продолжат работать в фоне."
