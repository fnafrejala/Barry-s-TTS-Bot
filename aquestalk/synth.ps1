# Calls the 32-bit AquesTalk1 DLL and writes the WAV file to standard output.
# Must run in 32-bit PowerShell.
param([string]$Dll, [string]$Text, [int]$Speed = 100)
$ErrorActionPreference = 'Stop'

Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class Aq {
  [DllImport("kernel32", CharSet = CharSet.Unicode)] public static extern IntPtr LoadLibrary(string path);
  [DllImport("AquesTalk.dll")] public static extern IntPtr AquesTalk_Synthe_Utf8(byte[] koe, int speed, out int size);
  [DllImport("AquesTalk.dll")] public static extern void AquesTalk_FreeWave(IntPtr wav);
  [DllImport("AquesTalk.dll")] public static extern int AquesTalk_SetDevKey(byte[] key);
}
'@

if ([Aq]::LoadLibrary($Dll) -eq [IntPtr]::Zero) { throw "Could not load $Dll" }
if ($env:AQUESTALK_KEY) { [void][Aq]::AquesTalk_SetDevKey([Text.Encoding]::ASCII.GetBytes($env:AQUESTALK_KEY + "`0")) }

# $Text is base64 of the UTF-8 phonetic string
$koe = [Convert]::FromBase64String($Text) + [byte]0
$size = 0
$ptr = [Aq]::AquesTalk_Synthe_Utf8([byte[]]$koe, $Speed, [ref]$size)
if ($ptr -eq [IntPtr]::Zero) { throw "AquesTalk error code $size" }

$wav = New-Object byte[] $size
[Runtime.InteropServices.Marshal]::Copy($ptr, $wav, 0, $size)
[Aq]::AquesTalk_FreeWave($ptr)
$out = [Console]::OpenStandardOutput()
$out.Write($wav, 0, $wav.Length)
$out.Flush()
