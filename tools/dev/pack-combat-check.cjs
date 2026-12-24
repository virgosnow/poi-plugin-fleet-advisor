'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { cases } = require('../bench/combat-cases.cjs');
const { MAGIC, SUMMARY_MAGIC, VERSION, STRIDE, compile, packet } = require('../../native/combat/packet.cjs');
const { reference } = require('../../native/combat/reference.cjs');
const { summarize } = require('../../native/combat/summary.cjs');

const coverage = 'FAC1 detail + FAS1 summary, 8 scenarios x (1024 + 65 samples)';

function runnerDirectory(args) {
  if (args.length !== 2 || args[0] !== '--dir' || !path.isAbsolute(args[1]) ||
      (process.platform === 'win32' && path.parse(args[1]).root.length === 1)) {
    throw Error('Usage: node tools/dev/pack-combat-check.cjs --dir <absolute runner directory>');
  }
  const dir = fs.realpathSync.native(args[1]);
  const relative = path.relative(fs.realpathSync.native(path.resolve(__dirname, '../..')), dir);
  if (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`)) {
    throw Error('Runner directory must be outside the project');
  }
  const files = fs.readdirSync(dir, { withFileTypes: true });
  if (files.length !== 2 || !['combat.exe', 'battle.cl'].every(name =>
    files.some(file => file.name === name && file.isFile()))) {
    throw Error('Runner directory must contain only combat.exe and battle.cl');
  }
  return dir;
}

function checker(expected) {
  // Emit a readable, continued command instead of a .ps1 requiring script execution privileges.
  const command = String.raw`$ErrorActionPreference = 'Stop'
$expected = '${expected}'
$frames = [IO.File]::ReadAllBytes((Join-Path $env:COMBAT_DIR 'cases.bin'))
$failed = $false
<# Prevent .NET Framework from prefixing redirected stdin with a BOM. #>
if ([Console]::InputEncoding.GetPreamble().Length) {
    [Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
}

function Invoke-Combat($options) {
    $p = New-Object Diagnostics.Process
    $p.StartInfo.FileName = Join-Path $env:COMBAT_DIR 'combat.exe'
    $p.StartInfo.Arguments = $options
    $p.StartInfo.UseShellExecute = $false
    $p.StartInfo.RedirectStandardInput = $true
    $p.StartInfo.RedirectStandardOutput = $true
    $p.StartInfo.RedirectStandardError = $true
    $output = New-Object IO.MemoryStream
    $started = $false
    try {
        $started = $p.Start()
        $timer = [Diagnostics.Stopwatch]::StartNew()
        $stderr = $p.StandardError.ReadToEndAsync()
        <# Drain stdout while sending frames to prevent pipe deadlock. #>
        $read = $p.StandardOutput.BaseStream.CopyToAsync($output)
        $stdin = $p.StandardInput.BaseStream
        if ($options -ne '--list') {
            $write = $stdin.WriteAsync($frames, 0, $frames.Length)
            if (!$write.Wait(60000)) { throw 'Input timeout' }
        }
        $stdin.Close()
        if (!$p.WaitForExit([Math]::Max(0L, 60000L - $timer.ElapsedMilliseconds))) { throw 'Process timeout' }
        if (!$stderr.Wait(5000) -or !$read.Wait(5000)) { throw 'Output timeout' }
        if ($p.ExitCode -ne 0) { throw ('Exit code {0}: {1}' -f $p.ExitCode, $stderr.Result.Trim()) }
        return ,$output.ToArray()
    } finally {
        if ($started -and !$p.HasExited) { $p.Kill() }
        $p.Dispose()
        $output.Dispose()
    }
}

function Test-Backend($options, $label) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        $bytes = Invoke-Combat $options
        $hash = [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-', '')
        if ($hash -ne $expected) { throw ('SHA256 {0}, expected {1}' -f $hash, $expected) }
        Write-Host PASS $label '(${coverage}) SHA256' $hash
    } catch {
        Write-Host FAIL $label '(${coverage}) -' $_
        $script:failed = $true
    } finally { $sha.Dispose() }
}

Test-Backend '--cpu 2' 'CPU (2 threads)'
try {
    $json = [Text.Encoding]::UTF8.GetString((Invoke-Combat '--list'))
    $devices = ConvertFrom-Json -InputObject $json
    if ($devices -isnot [array]) { throw 'Invalid GPU list' }
    if (!$devices.Count) { Write-Host 'SKIP GPU - no OpenCL GPU found' }
    for ($i = 0; $i -lt $devices.Count; $i++) {
        Test-Backend ('--gpu ' + $i) ('GPU {0} ({1})' -f $i, $devices[$i])
    }
} catch {
    if ($_ -like '*cannot load System32\OpenCL.dll*') {
        Write-Host 'SKIP GPU -' $_
    } else {
        Write-Host 'FAIL --list -' $_
        $failed = $true
    }
}
exit [int]$failed`;
  const lines = command.split('\n').filter(Boolean).map(line =>
    `  "${line}${line.endsWith('{') || line.endsWith('#>') ? '' : ';'}"`);
  return String.raw`@echo off
setlocal DisableDelayedExpansion
set "COMBAT_DIR=%~dp0"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command ^
${lines.join(' ^\n')}
set "result=%errorlevel%"
pause
exit /b %result%
`;
}

function pack(dir) {
  if (require('node:os').endianness() !== 'LE') throw Error('A little-endian host is required');
  const allSeeds = Uint32Array.from({ length: 1024 + 65 }, (_, i) => Math.imul(i, 0x9e3779b1));
  const batches = [allSeeds.subarray(0, 1024), allSeeds.subarray(1024)];
  const inputs = [], hash = createHash('sha256');
  const scenarios = cases();
  if (scenarios.length !== 8) throw Error('Expected eight scenarios');
  for (const { name, prepared, options } of scenarios) {
    const compiled = compile(prepared, options);
    if (!compiled) throw Error(`Unsupported scenario: ${name}`);
    for (const seeds of batches) {
      const detail = reference(prepared, options, seeds);
      if (!(detail instanceof Uint32Array) || detail.length !== seeds.length * STRIDE) {
        throw Error(`Invalid detail reference: ${name} (${seeds.length} samples)`);
      }
      inputs.push(Buffer.from(packet(compiled, seeds).buffer));
      hash.update(Uint32Array.of(MAGIC, VERSION, 4 + detail.length, seeds.length));
      hash.update(detail);

      const summary = summarize(prepared, detail, seeds, options);
      if (!(summary instanceof Uint32Array) || summary.length !== Math.ceil(seeds.length / 64) * 24) {
        throw Error(`Invalid summary reference: ${name} (${seeds.length} samples)`);
      }
      inputs.push(Buffer.from(packet(compiled, seeds, { summary: true }).buffer));
      hash.update(Uint32Array.of(SUMMARY_MAGIC, VERSION, 4 + summary.length, seeds.length));
      hash.update(summary);
    }
  }
  const digest = hash.digest('hex');
  const write = (name, data) => fs.writeFileSync(path.join(dir, name), data, { flag: 'wx' });
  write('cases.bin', Buffer.concat(inputs));
  write('check.cmd', checker(digest).replace(/\n/g, '\r\n'));
  console.log(`Created ${path.join(dir, 'check.cmd')} (${coverage}; expected JS SHA256 ${digest})`);
}

try {
  pack(runnerDirectory(process.argv.slice(2)));
} catch (error) {
  console.error(`pack-combat-check: ${error.message}`);
  process.exitCode = 1;
}
