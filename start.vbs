' Starts the trainer in the background, without a console window.
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
folder = files.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = folder
If Not files.FolderExists(folder & "\data") Then files.CreateFolder(folder & "\data")

' The installer brings its own Node.js.
node = "node"
If files.FileExists(folder & "\node\node.exe") Then
  node = "node\node.exe"
ElseIf shell.Run("cmd /c where node", 0, True) <> 0 Then
  MsgBox "Node.js 22 or newer is required: https://nodejs.org", 48, "Chess trainer"
  WScript.Quit 1
End If

flags = ""
For Each argument In WScript.Arguments
  flags = flags & " " & argument
Next
If shell.Run("cmd /c " & node & " server\launch.mjs --background" & flags & " > data\launch.log 2>&1", 0, True) <> 0 Then
  MsgBox "The trainer did not start. The reason is in data\launch.log", 48, "Chess trainer"
  WScript.Quit 1
End If
