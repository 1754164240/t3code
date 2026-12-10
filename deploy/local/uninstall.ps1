# 白域（Whitefield）Windows 本机后台服务卸载脚本（PowerShell）
param(
  [string]$HomeDir = (Join-Path $env:USERPROFILE ".whitefield"),
  [switch]$Purge
)

$ErrorActionPreference = "Stop"
$TaskName = "WhitefieldLocalServer"

if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
  Write-Host "==> 已停止并移除 Windows 计划任务: $TaskName"
} else {
  Write-Host "==> 未发现计划任务: $TaskName"
}

if ($Purge -and (Test-Path $HomeDir)) {
  Remove-Item -Recurse -Force $HomeDir
  Write-Host "==> 已清除本机数据目录: $HomeDir"
} else {
  Write-Host "==> 本机数据目录已保留: $HomeDir（如需彻底清理请加 -Purge）"
}
