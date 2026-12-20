# Deja el actualizador escuchando ahora y en cada inicio de sesion de este usuario.
$ErrorActionPreference = "Stop"
Set-Location -Path $PSScriptRoot

$script = Join-Path $PSScriptRoot "actualizar.ps1"
$inicio = [Environment]::GetFolderPath("Startup")
$acceso = Join-Path $inicio "Mapa de Red actualizaciones.lnk"

$shell = New-Object -ComObject WScript.Shell
$atajo = $shell.CreateShortcut($acceso)
$atajo.TargetPath = "powershell.exe"
$atajo.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`" -Escuchar"
$atajo.WorkingDirectory = $PSScriptRoot
$atajo.WindowStyle = 7
$atajo.Save()

Start-Process -FilePath "powershell.exe" -ArgumentList "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`" -Escuchar" -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
Write-Host "El actualizador quedo escuchando y se iniciara con la sesion de Windows."
Write-Host "Acceso directo: $acceso"
