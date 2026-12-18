import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { childEnvironment } from '../qa/policy.mjs';

const exec = promisify(execFile);
const options = { windowsHide: true, env: childEnvironment(process.env), maxBuffer: 65536 };
export async function chooseFolder() {
  const [command, ...args] = process.platform === 'win32' ? [
    'powershell.exe', '-NoProfile', '-STA', '-Command',
    '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; ' +
    '$dialog=New-Object Windows.Forms.FolderBrowserDialog; $dialog.Description="Select your application folder"; ' +
    'if($dialog.ShowDialog() -eq "OK"){[Console]::Write($dialog.SelectedPath)}',
  ] : process.platform === 'darwin'
    ? ['osascript', '-e', 'POSIX path of (choose folder with prompt "Select your application folder")']
    : ['zenity', '--file-selection', '--directory', '--title=Select your application folder'];
  try {
    const { stdout } = await exec(command, args, { ...options, timeout: 120000 });
    return stdout.trim();
  } catch (error) {
    if (error.code === 1) return '';
    throw new Error('Folder picker unavailable. Paste the full folder path instead.');
  }
}

export async function openLink(url) {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/#[a-f0-9]{64}$/.test(url) && !url.startsWith('file:///'))
    throw new Error('Only local reports and the QA dashboard can open.');
  const [command, ...args] = process.platform === 'win32'
    ? ['rundll32.exe', 'url.dll,FileProtocolHandler', url]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', url];
  await exec(command, args, { ...options, timeout: 15000 });
}
