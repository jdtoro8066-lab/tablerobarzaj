const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

function createDesktopClick() {
  if (process.platform !== 'win32') return undefined;
  const powershell=path.join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  return async (project,signal,label)=>{
    const script=await fs.readFile(path.join(__dirname,'flow-desktop.ps1'),'utf8');
    return promisify(execFile)(powershell,[
      '-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')
    ],{windowsHide:true,timeout:12000,signal,env:{...process.env,BARZAJ_FLOW_PROJECT:project,BARZAJ_FLOW_LABEL:label}})
      .then(()=>true)
      .catch(error=>{
        if (error.code===42 && !signal.aborted && String(error.stdout).trim()==='BARZAJ_CLICK_NOT_SENT') return false;
        const message=String(error.stderr || '').split(/\r?\n/).find(line=>/^(No hay|Edge o Chrome|Windows|La flecha|Cambió|El cursor)/.test(line.trim()));
        throw Error(message?.trim() || 'Windows no pudo pulsar la flecha de Flow. Comprueba que el proyecto esté visible en Edge o Chrome.');
      });
  };
}
module.exports={createDesktopClick};
