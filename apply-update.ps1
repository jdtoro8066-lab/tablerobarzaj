$ErrorActionPreference = 'Stop'
$install = $env:BARZAJ_INSTALL
$stage = $env:BARZAJ_STAGE
$incoming = Join-Path $stage 'Barzaj'
$backup = Join-Path $stage 'Version anterior'
$log = $env:BARZAJ_INSTALL_LOG
try {
    $oldProcess = Get-Process -Id ([int]$env:BARZAJ_PID) -ErrorAction SilentlyContinue
    if ($oldProcess -and !$oldProcess.WaitForExit(30000)) {
        throw 'Barzaj no terminó de cerrar.'
    }
    Move-Item -LiteralPath $install -Destination $backup
    try {
        Move-Item -LiteralPath $incoming -Destination $install
    } catch {
        Move-Item -LiteralPath $backup -Destination $install
        throw
    }
    Remove-Item -LiteralPath $log -ErrorAction SilentlyContinue
} catch {
    Set-Content -LiteralPath $log -Value ("No se aplicó la actualización: " + $_.Exception.Message)
}
