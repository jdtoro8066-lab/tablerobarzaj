const http = require('node:http');
const { randomBytes, randomUUID, timingSafeEqual } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const port = 48173;
const imageLimit = 20 * 1024 * 1024;
const types = {'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/avif':'avif'};

function createFlowBridge(root, assetPath) {
  let token, server, active, lastPoll = 0;
  let availability = 'Iniciando conexión local…';

  function finish(error, files) {
    if (!active) return;
    const job = active;
    active = undefined;
    clearTimeout(job.timer);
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
    if (req.url === '/ping') {
      lastPoll = Date.now();
      return reply(200,{ok:true});
    }
    if (req.url === '/claim') {
      lastPoll = Date.now();
      const job = active && !active.claimed ? {id:active.id,prompt:active.prompt} : null;
      if (job) active.claimed = true;
      return reply(200,{job});
    }
    const match = /^\/(image|done|error)\/([a-f0-9-]{36})$/.exec(req.url);
    if (!match || !active?.claimed || match[2] !== active.id) return reply(409,{error:'La solicitud ya no está activa.'});
    const job = active;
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
      const chunks = [];
      let length = 0;
      for await (const chunk of req) {
        length += chunk.length;
        if (length > imageLimit) throw Error('La imagen supera 20 MiB.');
        chunks.push(chunk);
      }
      if (!length || active !== job) return reply(409,{error:'La solicitud caducó o está vacía.'});
      const id = randomUUID()+'.'+ext;
      await fs.writeFile(assetPath(id),Buffer.concat(chunks));
      job.files.push({id,preview:id,name:'Google Flow '+(job.files.length+1)+'.'+ext});
      return reply(200,{ok:true});
    } finally { job.uploading = false; }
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
    pairingCode() { if (availability) throw Error(availability); return token; },
    generate(prompt) {
      if (availability) throw Error(availability);
      if (Date.now()-lastPoll > 75000) throw Error('Abre el proyecto conectado en Flow y comprueba que la extensión esté activa.');
      if (active) throw Error('Ya hay una solicitud de Flow en curso.');
      if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 12000) throw Error('Escribe una instrucción de hasta 12.000 caracteres.');
      return new Promise((resolve,reject)=>{
        const timer = setTimeout(()=>finish(Error('Flow tardó demasiado en responder. Revisa el proyecto antes de volver a enviar.')),6*60*1000);
        active = {id:randomUUID(),prompt:prompt.trim(),files:[],resolve,reject,timer};
      });
    }
  };
}
module.exports = { createFlowBridge };
