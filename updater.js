const fs = require('node:fs/promises');
const { createWriteStream } = require('node:fs');
const { createHash } = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const path = require('node:path');

const repository = 'jdtoro8066-lab/tablerobarzaj';
const zipName = 'Barzaj-Windows-x64.zip';
const parseVersion = value => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(value)?.slice(1).map(Number);
function newer(candidate, installed) {
  const next = parseVersion(candidate), current = parseVersion(installed);
  if (!next || !current) return false;
  const diff = next.findIndex((part,i)=>part!==current[i]);
  return diff !== -1 && next[diff] > current[diff];
}

async function download(asset, tag, destination) {
  const expected = 'https://github.com/'+repository+'/releases/download/'+tag+'/'+zipName;
  const size = asset.size;
  if (asset.browser_download_url !== expected || !/^sha256:[a-f\d]{64}$/i.test(asset.digest || '') ||
      !Number.isSafeInteger(size) || size<1 || size>500*1024*1024) {
    throw Error('GitHub no proporcionó un ZIP verificable para Barzaj.');
  }
  const response = await fetch(expected,{signal:AbortSignal.timeout(10*60*1000)});
  if (!response.ok || !response.body) throw Error('No se pudo descargar la actualización de Barzaj.');
  const hash = createHash('sha256');
  let received = 0;
  const verify = new Transform({transform(chunk,_encoding,callback){
    received+=chunk.length;
    if (received>size) return callback(Error('El tamaño de la descarga no coincide.'));
    hash.update(chunk);
    callback(null,chunk);
  }});
  await pipeline(Readable.fromWeb(response.body),verify,createWriteStream(destination,{flags:'wx'}));
  if (received!==size || 'sha256:'+hash.digest('hex')!==asset.digest.toLowerCase()) {
    throw Error('La verificación del ZIP de Barzaj falló.');
  }
}

function createUpdater(app, notify) {
  const install = path.dirname(app.getPath('exe'));
  const dataRelative = path.relative(install,app.getPath('userData'));
  const dataOutside = dataRelative==='..' || dataRelative.startsWith('..'+path.sep) || path.isAbsolute(dataRelative);
  const supported = process.platform==='win32' && app.isPackaged && path.basename(app.getPath('exe')).toLowerCase()==='barzaj.exe' && dataOutside;
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  let checking, prepared;

  async function checkRelease() {
    if (!supported) return 'La actualización automática está disponible en la edición portátil de Barzaj para Windows.';
    if (prepared) return 'Barzaj '+prepared.version+' se instalará al cerrar.';
    const response = await fetch('https://api.github.com/repos/'+repository+'/releases/latest',{signal:AbortSignal.timeout(15000)});
    if (!response.ok) throw Error('GitHub respondió con código '+response.status+'.');
    const release=await response.json();
    if (release.draft || release.prerelease || !newer(release.tag_name,app.getVersion())) {
      return 'Ya tienes Barzaj '+app.getVersion()+'.';
    }
    const asset=release.assets?.find(file=>file.name===zipName && file.state==='uploaded');
    if (!asset) throw Error('La versión nueva aún no tiene el paquete de Windows.');
    const stage=await fs.mkdtemp(path.join(path.dirname(install),'.barzaj-update-'));
    try {
      const archive=path.join(stage,zipName);
      await download(asset,release.tag_name,archive);
      await promisify(execFile)(powershell,['-NoProfile','-NonInteractive','-Command',
        "$ErrorActionPreference='Stop'; Expand-Archive -LiteralPath $env:BARZAJ_ARCHIVE -DestinationPath $env:BARZAJ_STAGE"],
        {env:{...process.env,BARZAJ_ARCHIVE:archive,BARZAJ_STAGE:stage},windowsHide:true,timeout:180000});
      const next=path.join(stage,'Barzaj');
      const metadata=JSON.parse(await fs.readFile(path.join(next,'resources','app','package.json'),'utf8'));
      if (metadata.name!=='barzaj-tablero' || 'v'+metadata.version!==release.tag_name) throw Error('El paquete no contiene la versión anunciada.');
      await Promise.all([fs.access(path.join(next,'Barzaj.exe')),fs.access(path.join(next,'flow-extension','manifest.json'))]);
      await fs.unlink(archive);
      const script=await fs.readFile(path.join(__dirname,'apply-update.ps1'),'utf8');
      prepared={stage,version:metadata.version,script};
      const message='Barzaj '+prepared.version+' se instalará al cerrar.';
      notify(message);
      return message;
    } catch(error) {
      await fs.rm(stage,{recursive:true,force:true}).catch(()=>{});
      throw error;
    }
  }
  return {
    check() {
      if (!checking) checking=checkRelease().finally(()=>{checking=null;});
      return checking;
    },
    hasUpdate() {return Boolean(prepared);},
    async apply() {
      if (!prepared) return;
      const {stage,script}=prepared;
      const child=spawn(powershell,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{
        detached:true,stdio:'ignore',windowsHide:true,cwd:path.dirname(install),
        env:{...process.env,BARZAJ_INSTALL:install,BARZAJ_STAGE:stage,BARZAJ_PID:String(process.pid),BARZAJ_INSTALL_LOG:path.join(app.getPath('userData'),'actualizacion-error.txt')}
      });
      await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
      child.unref();
    }
  };
}
module.exports={createUpdater,newer,download};
