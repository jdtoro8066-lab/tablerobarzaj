const {app, BrowserWindow, ipcMain, dialog, shell, clipboard} = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {randomUUID} = require('node:crypto');
const {createFlowBridge} = require('./flow-bridge');

let window;
let sessionKey = '';
const assetId = /^[a-f0-9-]{36}\.[a-z0-9]{1,8}$/i;
const previews = new Set(['png','jpg','jpeg','webp','gif','bmp','avif','ico']);
const root = () => app.getPath('userData');
const asset = id => {
  if (!assetId.test(id)) throw Error('Archivo inválido.');
  return path.join(root(), 'archivos', id);
};
async function copyAsset(original) {
  const ext = path.extname(original).slice(1).toLowerCase();
  if (!/^[a-z0-9]{1,8}$/.test(ext)) throw Error('Extensión inválida.');
  const id = randomUUID() + '.' + ext;
  await fs.copyFile(original, asset(id));
  return {id, name:path.basename(original), preview:previews.has(ext) ? id : ''};
}
function handle(name, callback) {
  ipcMain.handle(name, (e,...args) => {
    if (e.sender !== window?.webContents || e.senderFrame !== e.sender.mainFrame) throw Error('Ventana inválida.');
    return callback(...args);
  });
}
let saveQueue = Promise.resolve();
handle('load', async () => {
  try { return JSON.parse(await fs.readFile(path.join(root(),'tablero.json'),'utf8')); }
  catch(e) { if(e.code !== 'ENOENT') throw e; return null; }
});
handle('save', state => {
  const next = saveQueue.catch(()=>{}).then(async () => {
    const target = path.join(root(),'tablero.json');
    await fs.writeFile(target+'.tmp',JSON.stringify(state));
    await fs.rename(target+'.tmp',target);
  });
  saveQueue = next;
  return next;
});
handle('import', async preview => {
  const result = await dialog.showOpenDialog(window,{properties:preview ? ['openFile'] : ['openFile','multiSelections'],filters:[{name:'Imágenes y archivos Photoshop',extensions:preview ? [...previews] : [...previews,'psd','psb']}]});
  const files = [], errors = [];
  for (const file of result.filePaths) {
    try { files.push(await copyAsset(file)); }
    catch(e) { errors.push(path.basename(file)+': '+e.message); }
  }
  return {files,errors};
});
handle('asset-url', id => pathToFileURL(asset(id)).href);
handle('download', async (id,name) => {
  const {filePath} = await dialog.showSaveDialog(window,{defaultPath:path.basename(name)});
  if (filePath) { await fs.copyFile(asset(id),filePath); return true; }
  return false;
});
let flow;
handle('flow', () => shell.openExternal('https://flow.google.com/'));
handle('flow-copy-code', () => clipboard.writeText(flow.pairingCode()));
handle('flow-generate', prompt => flow.generate(prompt));
handle('flow-cancel', () => flow.cancel());
handle('flow-sync', enabled => flow.sync(enabled));
handle('flow-sync-state', () => flow.syncState());
app.on('before-quit',()=>flow?.stop());
handle('check-update', async repo => {
  if(!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw Error('Escribe el repositorio como usuario/barzaj-tablero.');
  const response = await fetch('https://api.github.com/repos/'+repo+'/releases/latest',{signal:AbortSignal.timeout(15000)});
  if(response.status === 404) throw Error('El repositorio debe ser público y tener una versión publicada.');
  if(!response.ok) throw Error('GitHub respondió con código '+response.status+'.');
  const release = await response.json();
  const parse = tag => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(tag)?.slice(1).map(Number);
  const installed = parse(app.getVersion()), available = parse(release.tag_name);
  if(!available) throw Error('Usa una etiqueta como v0.2.0 para publicar versiones.');
  const diff = available.findIndex((value,i)=>value!==installed[i]);
  if(diff < 0 || available[diff] < installed[diff]) return 'Ya tienes la versión más reciente ('+app.getVersion()+').';
  const result = await dialog.showMessageBox(window,{message:'Barzaj '+release.tag_name+' está disponible',detail:'Descarga y extrae la nueva versión desde GitHub. El tablero seguirá guardado en este equipo.',buttons:['Abrir descarga','Cerrar'],cancelId:1});
  if(result.response===0) await shell.openExternal('https://github.com/'+repo+'/releases/tag/'+encodeURIComponent(release.tag_name));
  return 'Disponible '+release.tag_name+'.';
});
handle('key', key => {sessionKey = String(key).trim();});
async function ask(settings, messages, image) {
  const base = new URL(settings.endpoint);
  const loopback = ['localhost','127.0.0.1','[::1]'].includes(base.hostname);
  if(base.username || base.password || base.search || base.hash || !(base.protocol==='https:' || (base.protocol==='http:' && loopback))) throw Error('Usa HTTPS o una dirección local HTTP.');
  const route = base.href.replace(/\/$/,'') + (image ? '/images/generations' : '/chat/completions');
  const headers = {'Content-Type':'application/json'};
  if(sessionKey) headers.Authorization = 'Bearer '+sessionKey;
  const body = image
    ? {model:settings.imageModel,prompt:messages[0].content,n:1}
    : {model:settings.model,messages};
  const response = await fetch(route,{method:'POST',headers,body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(120000)});
  const data = await response.json().catch(()=>null);
  if(!response.ok) throw Error(data?.error?.message || 'El proveedor respondió con código '+response.status+'.');
  if(!image) {
    const reply = data?.choices?.[0]?.message?.content;
    if(typeof reply !== 'string') throw Error('El proveedor devolvió una respuesta incompatible.');
    return reply;
  }
  const encoded = data?.data?.[0]?.b64_json;
  if(!encoded) throw Error('La API debe devolver la imagen como b64_json.');
  const id = randomUUID()+'.png';
  await fs.writeFile(asset(id),Buffer.from(encoded,'base64'));
  return {id,name:'Imagen generada.png',preview:id};
}
handle('ai',ask);
handle('copy-text', text => clipboard.writeText(String(text)));
handle('read-text', () => clipboard.readText());
handle('reference', async (settings,id,brief) => {
  const source=asset(id);
  const ext=path.extname(source).slice(1);
  const types={jpg:'jpeg',jpeg:'jpeg',png:'png',webp:'webp',gif:'gif'};
  if(!types[ext]) throw Error('Para el análisis, usa PNG, JPG, WebP o GIF.');
  if((await fs.stat(source)).size>20000000) throw Error('Usa una referencia de hasta 20 MB.');
  const encoded=(await fs.readFile(source)).toString('base64');
  return ask(settings,[{role:'user',content:[
    {type:'text',text:'Redacta una instrucción en español para generar otra imagen manteniendo la paleta, el estilo y los rasgos visibles del personaje de esta referencia. Describe proporciones, peinado, facciones, vestuario, iluminación y textura cuando sean visibles. Incorpora este cambio si se solicitó: '+brief},
    {type:'image_url',image_url:{url:'data:image/'+types[ext]+';base64,'+encoded}}
  ]}],false);
});
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance',()=>{if(window?.isMinimized()) window.restore();window?.focus();});
app.whenReady().then(async () => {
  await fs.mkdir(path.join(root(),'archivos'),{recursive:true});
  flow = createFlowBridge(root(),asset);
  flow.start().catch(error=>console.error('Flow:',error.message));
  window = new BrowserWindow({width:1450,height:900,minWidth:900,minHeight:600,title:'Barzaj · El Octavo Nombre',backgroundColor:'#171419',autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,sandbox:true}});
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  window.webContents.on('will-navigate',e=>e.preventDefault());
  window.loadFile(path.join(__dirname,'index.html'));
});
app.on('window-all-closed',()=>app.quit());
