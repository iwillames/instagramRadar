' Sobe o vigia do Radar sem abrir janela. Espera o vigia terminar (a tarefa fica "Em execucao").
Set fso = CreateObject("Scripting.FileSystemObject")
pasta = fso.GetParentFolderName(WScript.ScriptFullName)
cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & pasta & "\radar-servico.ps1"""
CreateObject("WScript.Shell").Run cmd, 0, True
