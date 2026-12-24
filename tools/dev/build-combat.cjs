'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = fs.realpathSync.native(path.resolve(__dirname, '../..'));
const source = path.join(root, 'native', 'combat');

function outputDirectory(args) {
  if (args.length !== 2 || args[0] !== '--out' || !path.isAbsolute(args[1]) ||
      path.parse(args[1]).root.length === 1) {
    throw new Error('Usage: node tools/dev/build-combat.cjs --out <absolute empty directory outside project>');
  }
  const out = fs.realpathSync.native(args[1]);
  const relative = path.relative(root, out);
  if (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`)) {
    throw new Error('Output directory must be outside the project');
  }
  if (fs.readdirSync(out).length) throw new Error('Output directory must be empty');
  return out;
}

function vcvars64() {
  const installer = process.env['ProgramFiles(x86)'] || process.env.ProgramFiles;
  const vswhere = path.join(installer, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  const installation = execFileSync(vswhere, [
    '-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
    '-property', 'installationPath', '-utf8',
  ], { encoding: 'utf8' }).trim();
  if (!installation) throw new Error('MSVC x64 build tools not found');
  return path.join(installation, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat');
}

function compile(cwd) {
  const flags = ['/nologo', '/std:c++17', '/EHsc', '/utf-8', '/MT', '/O2', '/Fe:combat.exe'];
  // Use the x64 baseline; do not inherit /arch:AVX2 or other local compiler overrides.
  const env = { ...process.env, CL: '', _CL_: '' };
  const options = { cwd, env, stdio: 'inherit' };
  if (env.VSCMD_ARG_TGT_ARCH === 'x64') {
    execFileSync('cl.exe', [...flags, path.join(source, 'main.cpp'), path.join(source, 'opencl.cpp')], options);
    return;
  }

  env.COMBAT_VCVARS = vcvars64();
  env.COMBAT_SOURCE = source;
  const command = '"%COMBAT_VCVARS%" >nul && cl.exe ' + flags.join(' ') +
    ' "%COMBAT_SOURCE%\\main.cpp" "%COMBAT_SOURCE%\\opencl.cpp"';
  execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/v:off', '/s', '/c', `"${command}"`],
    { ...options, windowsVerbatimArguments: true });
}

async function build(args) {
  if (process.platform !== 'win32') throw new Error('Windows and MSVC x64 are required');
  const out = outputDirectory(args);
  const work = fs.mkdtempSync(path.join(out, '.build-'));
  try {
    compile(work);
    // The GPU compiler receives source, not a search path into the source tree.
    const read = file => fs.readFileSync(path.join(source, file), 'utf8');
    const kernel = read('battle.cl').replace(/#include "((?:air|launch|day|night|base|ground|dynamic|combined|submarine|results|morale|route)[.]cl)"/g, (_, name) => read(name));
    fs.writeFileSync(path.join(out, 'battle.cl'), kernel, { flag: 'wx' });
    fs.copyFileSync(path.join(work, 'combat.exe'), path.join(out, 'combat.exe'), fs.constants.COPYFILE_EXCL);
  } finally {
    // The compiler can briefly retain the working directory on Windows.
    // Use the asynchronous retry path so a successful build leaves no .obj files.
    await fs.promises.rm(work, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  }
}

build(process.argv.slice(2)).catch(error => {
  console.error(`build-combat: ${error.message}`);
  process.exitCode = 1;
});
