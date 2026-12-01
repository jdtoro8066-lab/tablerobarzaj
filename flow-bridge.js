const http = require('node:http');
const { randomBytes, randomUUID, timingSafeEqual } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const port = 48173;
const imageLimit = 20 * 1024 * 1024;
const types = {'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/avif':'avif'};

function createFlowBridge(root, assetPath, version, desktopClick) {
  let token, server, active, lastPoll = 0, lastWatch = 0;
  let syncEnabled = false;
  const synced = [];
  const syncKeys = new Set();
  let availability = 'Iniciando conexión local…';

  function finish(error, files) {
    if (!active) return;
    const job = active;
    active = undefined;
    clearTimeout(job.timer);
    job.clickAbort?.abort();
    if (error) job.reject(error);
    else job.resolve(files);
  }

  async function request(req, res) {
    const reply = (code, data) => {
      res.writeHead(code, {'Content-Type':'application/json','Cache-Control':'no-store'});
      res.end(JSON.stringify(data));
    };
    const supplied = Buffer.from(req.headers.authorization || '');
    const expected = Buffer.from('Bearer '+token);
    if (req.headers.host !== '127.0.0.1:'+port || req.method !== 'POST' ||
        supplied.length !== expected.length || !timingSafeEqual(supplied,expected)) {
      return reply(403,{error:'El código de conexión es incorrecto.'});
    }
    if (req.url === '/watch') {
      lastWatch=Date.now();
      return reply(200,{pending:Boolean(active && !active.claimed),version});
    }
    if (req.url === '/ping') {
      lastPoll = Date.now();
      return reply(200,{ok:true,version});
    }
    if (req.url === '/claim') {
      lastPoll = Date.now();
      const job = active && !active.claimed ? {id:active.id,prompt:active.prompt} : null;
      if (job) {
        active.claimed = true;
        clearTimeout(active.timer);
        active.timer = setTimeout(()=>finish(Error('La extensión recibió la orden, pero no pudo enviarla a Flow.')),30000);
      }
      return reply(200,{job,sync:syncEnabled,version});
    }
    if (req.url === '/sync-image') {
      const key = req.headers['x-flow-image'];
      const ext = types[req.headers['content-type']];
      if (!syncEnabled) return reply(409,{error:'La importación automática está desactivada.'});
      if (!ext || !/^[a-f0-9]{64}$/.test(key || '')) return reply(415,{error:'Imagen inválida.'});
      if (syncKeys.has(key)) return reply(200,{ok:true});
      if (synced.length >= 40) return reply(429,{error:'Barzaj todavía está incorporando las imágenes anteriores.'});
      syncKeys.add(key);
      try {
        const file = await receiveImage(req,ext,'Google Flow');
        synced.push(file);
      } catch(error) {
        syncKeys.delete(key);
        throw error;
      }
      if (syncKeys.size > 2000) syncKeys.delete(syncKeys.values().next().value);
      return reply(200,{ok:true});
    }
    const match = /^\/(submit|desktop-click|image|done|error)\/([a-f0-9-]{36})$/.exec(req.url);
    if (!match || !active?.claimed || match[2] !== active.id) return reply(409,{error:'La solicitud ya no está activa.'});
    const job = active;
    if (match[1] === 'submit') {
      if (job.submitted) return reply(409,{error:'La orden ya fue enviada.'});
      job.submitted = true;
      clearTimeout(job.timer);
      job.timer = setTimeout(()=>finish(job.files.length ? null : Error('Flow no devolvió la imagen. Revisa el estado en el proyecto.'),job.files),5*60*1000);
      return reply(200,{ok:true,desktop:Boolean(desktopClick)});
    }
    if (match[1] === 'desktop-click') {
      const project=req.headers['x-flow-project'];
      if (!desktopClick || !job.submitted || job.clickAbort || !/^[a-f0-9-]{36}$/i.test(project || '')) {
        return reply(409,{error:'El clic de Windows no está disponible para esta orden.'});
      }
      job.clickAbort=new AbortController();
      const label=decodeURIComponent(req.headers['x-flow-label'] || '').trim();
      if (label.length>100 || /[\u0000-\u001f]/.test(label)) return reply(400,{error:'La flecha calibrada tiene un nombre inválido.'});
      const clicked=await desktopClick(project,job.clickAbort.signal,label);
      if (active!==job || job.clickAbort.signal.aborted) return reply(409,{error:'La orden ya no está activa.'});
      if (clicked===false) return reply(200,{ok:false,clickInTab:true});
      return reply(200,{ok:true});
    }
    if (match[1] === 'done') {
      if (job.files.length) finish(null,job.files);
      else finish(Error('Flow no entregó ninguna imagen.'));
      return reply(200,{ok:true});
    }
    if (match[1] === 'error') {
      const message = String(req.headers['x-flow-error'] || 'Flow no pudo completar la solicitud.');
      finish(job.files.length ? null : Error(decodeURIComponent(message)),job.files);
      return reply(200,{ok:true});
    }
    const ext = types[req.headers['content-type']];
    if (!ext || job.files.length >= 4 || job.uploading) return reply(415,{error:'Formato o cantidad de imágenes incompatible.'});
    job.uploading = true;
    try {
      const file = await receiveImage(req,ext,'Google Flow '+(job.files.length+1));
      if (active !== job) {
        await fs.unlink(assetPath(file.id));
        return reply(409,{error:'La solicitud se canceló.'});
      }
      job.files.push(file);
      return reply(200,{ok:true});
    } finally { job.uploading = false; }
  }

  async function receiveImage(req,ext,name) {
    const chunks = [];
    let length = 0;
    for await (const chunk of req) {
      length += chunk.length;
      if (length > imageLimit) throw Error('La imagen supera 20 MiB.');
      chunks.push(chunk);
    }
    if (!length) throw Error('Flow devolvió un archivo vacío.');
    const id = randomUUID()+'.'+ext;
    await fs.writeFile(assetPath(id),Buffer.concat(chunks));
    return {id,preview:id,name:name+'.'+ext};
  }

  return {
    async start() {
      const tokenPath = path.join(root,'flow-bridge.key');
      try { token = (await fs.readFile(tokenPath,'utf8')).trim(); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (!/^[a-f0-9]{64}$/.test(token || '')) {
        token = randomBytes(32).toString('hex');
        await fs.writeFile(tokenPath,token,{mode:0o600});
      }
      server = http.createServer((req,res) => {
        request(req,res).catch(error=>{
          if (!res.headersSent) res.writeHead(400,{'Content-Type':'application/json'});
          res.end(JSON.stringify({error:error.message}));
        });
      });
      server.on('error',()=>{availability='El puerto local de Flow está ocupado o no está disponible.';});
      server.listen(port,'127.0.0.1',()=>{availability='';});
    },
    stop() { finish(Error('Barzaj se cerró.')); server?.close(); },
    sync(enabled) {
      if (availability) throw Error(availability);
      syncEnabled = enabled === true;
    },
    syncState() {
      return {connected:Date.now()-lastPoll<=75000,files:synced.splice(0)};
    },
    cancel() {
      if (!active) return false;
      finish(Error('Se canceló la espera en Barzaj. Si Flow ya empezó, la generación puede seguir en el navegador.'));
      return true;
    },
    pairingCode() { if (availability) throw Error(availability); return token; },
    generate(prompt) {
      if (availability) throw Error(availability);
      if (Date.now()-Math.max(lastPoll,lastWatch) > 75000) throw Error('Abre el proyecto conectado en Flow y comprueba que la extensión esté activa.');
      if (active) throw Error('Ya hay una solicitud de Flow en curso.');
      if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 12000) throw Error('Escribe una instrucción de hasta 12.000 caracteres.');
      return new Promise((resolve,reject)=>{
        const timer = setTimeout(()=>finish(Error('Flow tardó demasiado en responder. Revisa el proyecto antes de volver a enviar.')),85000);
        active = {id:randomUUID(),prompt:prompt.trim(),files:[],resolve,reject,timer};
      });
    }
  };
}
module.exports = { createFlowBridge };
