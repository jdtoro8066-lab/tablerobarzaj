const { setTimeout: delay } = require('node:timers/promises');

const endpoint='https://aihorde.net/api/v2/generate';
const anonymousKey='0000000000';
const idPattern=/^[a-f0-9-]{36}$/i;
const maximumBytes=10*1024*1024;

function readImage(value) {
  if (typeof value!=='string' || value.length>Math.ceil(maximumBytes*4/3)+4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw Error('AI Horde devolvió una imagen en un formato inesperado.');
  }
  const bytes=Buffer.from(value,'base64');
  let ext;
  if (bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) ext='png';
  else if (bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex'))) ext='jpg';
  else if (bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP') ext='webp';
  if (!ext || bytes.length>maximumBytes) throw Error('AI Horde devolvió una imagen incompatible.');
  return {bytes,ext};
}

function createHorde(version,notify,saveImage,fetchRequest=fetch,sleep=delay) {
  let active;
  const headers={apikey:anonymousKey,'Client-Agent':'Barzaj:'+version+':github.com/jdtoro8066-lab/tablerobarzaj'};
  async function request(route,options={},signal) {
    const timeout=AbortSignal.timeout(15000);
    const response=await fetchRequest(endpoint+route,{
      ...options,headers:{...headers,...options.headers},redirect:'error',
      signal:signal ? AbortSignal.any([signal,timeout]) : timeout
    });
    const result=await response.json().catch(()=>null);
    if (!response.ok) {
      const detail=typeof result?.message==='string' ? result.message.slice(0,300) : 'HTTP '+response.status;
      throw Error('AI Horde: '+detail);
    }
    if (!result) throw Error('AI Horde devolvió una respuesta inválida.');
    return result;
  }
  return {
    cancel() {
      if (!active) return false;
      active.abort();
      return true;
    },
    async generate(prompt) {
      if (active) throw Error('Ya hay una solicitud de AI Horde en curso.');
      if (typeof prompt!=='string' || !prompt.trim() || prompt.length>4000) throw Error('Escribe una instrucción de hasta 4.000 caracteres.');
      const controller=new AbortController();
      active=controller;
      const limit=AbortSignal.timeout(8*60*1000);
      const signal=AbortSignal.any([controller.signal,limit]);
      let id, finished=false;
      try {
        notify('Enviando a AI Horde…');
        const created=await request('/async',{
          method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({prompt:prompt.trim(),params:{n:1,width:512,height:512,steps:20},nsfw:false,censor_nsfw:true,r2:false,allow_downgrade:true})
        });
        if (!idPattern.test(created.id || '')) throw Error('AI Horde no devolvió un identificador válido.');
        id=created.id;
        while (!signal.aborted) {
          const state=await request('/check/'+id,{},signal);
          if (state.faulted) throw Error('La generación falló en AI Horde.');
          if (state.done) break;
          const position=Number.isInteger(state.queue_position) && state.queue_position>0
            ? ' En cola, posición '+state.queue_position+'.' : '';
          notify(position.trim() || 'Esperando a un equipo de AI Horde…');
          await sleep(5000,undefined,{signal});
        }
        signal.throwIfAborted();
        const result=await request('/status/'+id,{},signal);
        finished=true;
        const output=result.generations?.find(image=>!image.censored && (!image.state || image.state==='ok') && image.img);
        if (!output) throw Error('AI Horde no entregó una imagen utilizable.');
        return await saveImage(readImage(output.img));
      } catch(error) {
        if (controller.signal.aborted) throw Error('Cancelaste la generación en Barzaj.');
        if (limit.aborted) throw Error('AI Horde no terminó en 8 minutos. Puedes volver a intentarlo.');
        throw error;
      } finally {
        if (id && !finished) await request('/status/'+id,{method:'DELETE'}).catch(()=>{});
        active=null;
      }
    }
  };
}
module.exports={createHorde};
