# Liga a operação do Minha Mente (Tarefa 10): cria a configuração, registra as três tarefas agendadas e roda tudo uma vez.
# Rodar UMA vez, depois que este código estiver no main do checkout do site (o que o publicar.ps1 usa):
#   powershell -NoProfile -ExecutionPolicy Bypass -File C:\Users\satan\Downloads\minha-mente\scripts\operacao\registrar-tarefas.ps1
# Rodar de novo é seguro: a configuração existente é mantida e as tarefas são substituídas.
#
#   Minha Mente - backup                 todo dia às 03:00 (e assim que o PC ligar, se estava desligado nessa hora)
#   Minha Mente - teste de restauração   domingo às 04:00
#   Minha Mente - monitor                a cada 5 minutos
#
# As tarefas rodam "sem janela" (com ou sem alguém logado; o Windows pede permissão de administrador para isso).
# Sem administrador, elas rodam só com a sessão aberta e uma janela pisca por um instante a cada execução.
param([string]$Repo = "C:\Users\satan\Downloads\minha-mente")
$ErrorActionPreference = "Stop"
$servicos = "C:\Users\satan\minha-mente-servicos"
$configFile = Join-Path $servicos "operacao.json"
$node = "C:\Users\satan\node_modules\node\bin\node.exe"
$tsx = Join-Path $Repo "node_modules\tsx\dist\cli.mjs"
$cli = Join-Path $Repo "scripts\operacao\cli.ts"
foreach ($f in @($node, $tsx, $cli)) { if (-not (Test-Path $f)) { throw "não encontrei $f" } }

function Get-Bytes([int]$quantos) {
  $b = New-Object byte[] $quantos
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  return ,$b
}
function Get-Hex([int]$quantos) { return [BitConverter]::ToString((Get-Bytes $quantos)).Replace("-", "").ToLower() }

# 1) configuração (segredos ficam fora do repositório)
$novo = -not (Test-Path $configFile)
if ($novo) {
  $topico = "minha-mente-" + (Get-Hex 12)
  $config = [ordered]@{
    repo         = $Repo
    pastaBackups = "C:\Users\satan\minha-mente-backups"
    pastaFora    = "C:\Users\satan\OneDrive\Minha Mente - backups"
    chave        = [Convert]::ToBase64String((Get-Bytes 32))
    pastaEstado  = "C:\Users\satan\minha-mente-logs"
    ntfy         = [ordered]@{ servidor = "https://ntfy.sh"; topico = $topico }
    sites        = @(
      [ordered]@{ nome = "local"; url = "http://127.0.0.1:3000/api/saude" },
      [ordered]@{ nome = "minhamente.space"; url = "https://minhamente.space/api/saude" }
    )
    saudeToken   = (Get-Hex 24)
    limites      = [ordered]@{}
  }
  # UTF-8 sem BOM (o JSON.parse do Node não aceita o BOM)
  [System.IO.File]::WriteAllText($configFile, ($config | ConvertTo-Json -Depth 5), (New-Object System.Text.UTF8Encoding $false))
  Write-Host "configuração criada em $configFile"
} else {
  Write-Host "configuração mantida: $configFile"
}
$config = Get-Content $configFile -Raw -Encoding UTF8 | ConvertFrom-Json

# 2) tarefas
$usuario = "$env:USERDOMAIN\$env:USERNAME"
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
function Register-Operacao($nome, $comando, $gatilho, $limite) {
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit $limite -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  if ($admin) {
    # S4U: roda na sessão de serviço, sem janela, mesmo com a tela bloqueada ou ninguém logado. Não guarda senha.
    $acao = New-ScheduledTaskAction -Execute $node -Argument "`"$tsx`" `"$cli`" $comando" -WorkingDirectory $Repo
    $principal = New-ScheduledTaskPrincipal -UserId $usuario -LogonType S4U -RunLevel Limited
  } else {
    $acao = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -Command `"& '$node' '$tsx' '$cli' $comando; exit `$LASTEXITCODE`"" -WorkingDirectory $Repo
    $principal = New-ScheduledTaskPrincipal -UserId $usuario -LogonType Interactive -RunLevel Limited
  }
  Register-ScheduledTask -TaskName $nome -Action $acao -Trigger $gatilho -Settings $settings -Principal $principal -Force | Out-Null
  Write-Host "tarefa registrada: $nome"
}
Register-Operacao "Minha Mente - backup" "backup" (New-ScheduledTaskTrigger -Daily -At "03:00") (New-TimeSpan -Hours 1)
Register-Operacao "Minha Mente - teste de restauração" "restauracao" (New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At "04:00") (New-TimeSpan -Hours 1)
Register-Operacao "Minha Mente - monitor" "monitor" (New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)) (New-TimeSpan -Minutes 4)
if (-not $admin) { Write-Host "(sem administrador: as tarefas só rodam com a sessão aberta; rode este script como administrador para tirar isso)" }

# 3) primeira rodada: um backup, o teste de restauração dele e um aviso de teste no celular
Push-Location $Repo
try {
  foreach ($comando in @("backup", "restauracao", "teste-aviso")) {
    & $node $tsx $cli $comando
    Write-Host ("{0}: {1}" -f $comando, $(if ($LASTEXITCODE -eq 0) { "ok" } else { "FALHOU (veja C:\Users\satan\minha-mente-logs\operacao.log)" }))
  }
} finally { Pop-Location }

Write-Host ""
Write-Host "Falta fazer à mão (uma vez):"
Write-Host "  1. No celular, instale o app ntfy e assine o tópico: $($config.ntfy.topico)"
Write-Host "     (servidor $($config.ntfy.servidor)). O nome do tópico é a senha dos avisos: não divulgue."
Write-Host "  2. Guarde no gerenciador de senhas a chave dos backups do OneDrive (sem ela a cópia não abre):"
Write-Host "     $($config.chave)"
Write-Host "  3. Acrescente ao .env do site e publique (libera o gasto do dia para o monitor):"
Write-Host "     SAUDE_TOKEN=$($config.saudeToken)"
