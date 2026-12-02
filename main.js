const {app, BrowserWindow, ipcMain, dialog, shell, clipboard} = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {randomUUID} = require('node:crypto');
const {createFlowBridge} = require('./flow-bridge');
const {createDesktopClick} = require('./flow-desktop');
const {createHorde} = require('./horde');
const {createUpdater} = require('./updater');
const {setTimeout: pause} = require('node:timers/promises');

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
const nextGenUpOrigin = 'http://127.0.0.1:18790';
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

async function nextGenUpRequest(route, options) {
  let response;
  try {
    response = await fetch(nextGenUpOrigin + route, {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(30_000)
    });
  } catch {
    throw Error('No se pudo comunicar con NextGenUp. Abre su aplicación de escritorio y déjala abierta.');
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw Error(data.error || 'NextGenUp respondió con código ' + response.status + '.');
  }
  return response;
}

async function enhanceWithNextGenUp(bytes, filename, mode, reportProgress = () => {}) {
  if (mode !== 'ai' && mode !== 'ai-enhance') throw Error('Modo de mejora inválido.');
  const capabilities = await (await nextGenUpRequest('/api/capabilities')).json();
  if (!capabilities.server_ai) throw Error('El motor de IA de NextGenUp no está disponible.');

  const form = new FormData();
  form.append('image', new Blob([bytes]), filename);
  const {task_id: taskId} = await (await nextGenUpRequest('/api/image/upload', {method:'POST', body:form})).json();
  if (typeof taskId !== 'string' || !/^img_[a-f0-9]{12}$/.test(taskId)) {
    throw Error('NextGenUp no devolvió una tarea válida.');
  }

  try {
    await nextGenUpRequest('/api/image/upscale', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({task_id:taskId, scale:2, mode})
    });
    const deadline = Date.now() + 15 * 60_000;
    while (Date.now() < deadline) {
      const job = await (await nextGenUpRequest('/api/image/status/' + taskId)).json();
      if (job.status === 'completed') {
        const response = await nextGenUpRequest('/api/image/download/' + taskId);
        const result = Buffer.from(await response.arrayBuffer());
        if (!result.subarray(0, 8).equals(pngSignature)) throw Error('NextGenUp no devolvió una imagen PNG.');
        return result;
      }
      if (job.status === 'error' || job.status === 'cancelled') {
        throw Error(job.message || 'NextGenUp no pudo terminar la mejora.');
      }
      if (Number.isFinite(job.progress)) reportProgress(Math.max(0, Math.min(100, job.progress)));
      await pause(1000);
    }
    throw Error('NextGenUp superó el tiempo máximo de procesamiento.');
  } catch (error) {
    await nextGenUpRequest('/api/image/cancel/' + taskId, {method:'POST'}).catch(() => {});
    throw error;
  }
}

let enhancingImage = false;
handle('nextgenup-enhance', async (imageId, originalName, mode) => {
  if (enhancingImage) throw Error('Ya hay una imagen procesándose.');
  const source = asset(imageId);
  const ext = path.extname(source).toLowerCase();
  if (!/^[.](png|jpe?g|webp|bmp|tiff?)$/.test(ext)) {
    throw Error('Selecciona un PNG, JPG, WebP, BMP o TIFF.');
  }
  enhancingImage = true;
  try {
    if ((await fs.stat(source)).size > 100 * 1024 * 1024) throw Error('Usa una imagen de hasta 100 MB.');
    const label = path.parse(path.basename(String(originalName))).name;
    const bytes = await enhanceWithNextGenUp(await fs.readFile(source), 'barzaj' + ext, mode, percent => {
      if (window && !window.isDestroyed()) window.webContents.send('nextgenup-progress', percent);
    });
    const id = randomUUID() + '.png';
    await fs.writeFile(asset(id), bytes, {flag:'wx'});
    const suffix = mode === 'ai' ? ' · NextGenUp 2x' : ' · NextGenUp mejorada';
    return {id, name:label + suffix + '.png', preview:id};
  } finally {
    enhancingImage = false;
  }
});
const horde=createHorde(app.getVersion(),message=>{
  if (window && !window.isDestroyed()) window.webContents.send('horde-progress',message);
},async ({bytes,ext})=>{
  const id=randomUUID()+'.'+ext;
  await fs.writeFile(asset(id),bytes);
  return {id,name:'Imagen de AI Horde.'+ext,preview:id};
});
handle('horde-generate',prompt=>horde.generate(prompt));
handle('horde-cancel',()=>horde.cancel());
let flow;
handle('flow', () => shell.openExternal('https://flow.google.com/'));
handle('flow-copy-code', () => clipboard.writeText(flow.pairingCode()));
handle('flow-generate', prompt => flow.generate(prompt));
handle('flow-cancel', () => flow.cancel());
handle('flow-sync', enabled => flow.sync(enabled));
handle('flow-sync-state', () => flow.syncState());
const updater = createUpdater(app,message=>{
  if (window && !window.isDestroyed()) window.webContents.send('update-ready',message);
});
let quittingForUpdate=false;
app.on('before-quit',event=>{
  if (quittingForUpdate || !updater.hasUpdate()) {flow?.stop();return;}
  event.preventDefault();
  quittingForUpdate=true;
  saveQueue.then(()=>updater.apply()).catch(error=>console.error('Actualización:',error.message))
    .finally(()=>app.quit());
});
handle('check-update',()=>updater.check());
handle('key', key => {sessionKey = String(key).trim();});
function ollamaBase(endpoint) {
  const url=new URL(endpoint);
  if (!['localhost','127.0.0.1','[::1]'].includes(url.hostname) || url.port!=='11434' ||
      url.protocol!=='http:' || url.username || url.password || url.search || url.hash ||
      !['/v1','/v1/'].includes(url.pathname)) throw Error('Dirección de Ollama incompatible.');
  return url.origin;
}
handle('ollama-models',async endpoint=>{
  const response=await fetch(ollamaBase(endpoint)+'/api/tags',{signal:AbortSignal.timeout(3000),redirect:'error'});
  if (!response.ok) throw Error('Ollama no respondió.');
  return (await response.json()).models.map(item=>item.name);
});
const warming=new Map();
handle('ollama-warm',async (endpoint,model)=>{
  const origin=ollamaBase(endpoint);
  const key=JSON.stringify([origin,model]);
  if (!warming.has(key)) {
    warming.set(key,fetch(origin+'/api/generate',{
      method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({model,stream:false,keep_alive:'15m'}),signal:AbortSignal.timeout(300000)
    }).then(async response=>{
      const result=await response.json();
      return response.ok && result.done===true;
    }).finally(()=>warming.delete(key)));
  }
  return warming.get(key);
});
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
  const local=base.protocol==='http:' && loopback;
  const signal=AbortSignal.timeout(local?300000:120000);
  let response,data;
  try {
    response=await fetch(route,{method:'POST',headers,body:JSON.stringify(body),redirect:'error',signal});
    data=await response.json().catch(error=>{
      if(signal.aborted) throw error;
      return null;
    });
  } catch(error) {
    if(signal.aborted) throw Error(local
      ? 'Ollama tardó más de 5 minutos. Prueba un mensaje corto con «Incluir tablero» desactivado.'
      : 'El proveedor de IA tardó más de 2 minutos en responder.');
    if(local && error.cause?.code==='ECONNREFUSED') throw Error('No se pudo conectar a Ollama. Abre Ollama en Windows y comprueba el puerto.');
    throw error;
  }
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
  flow = createFlowBridge(root(),asset,app.getVersion(),createDesktopClick());
  flow.start().catch(error=>console.error('Flow:',error.message));
  window = new BrowserWindow({width:1450,height:900,minWidth:900,minHeight:600,title:'Barzaj · El Octavo Nombre',backgroundColor:'#171419',autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,sandbox:true}});
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  window.webContents.on('will-navigate',e=>e.preventDefault());
  window.loadFile(path.join(__dirname,'index.html')).then(()=>fs.readFile(path.join(root(),'actualizacion-error.txt'),'utf8'))
    .then(message=>window.webContents.send('update-ready',message.trim())).catch(()=>{});
  const check=()=>updater.check().catch(error=>console.error('Actualización:',error.message));
  setTimeout(check,15000).unref();
  setInterval(check,4*60*60*1000).unref();
});
app.on('window-all-closed',()=>app.quit());
