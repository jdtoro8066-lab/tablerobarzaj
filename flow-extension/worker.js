const bridge = 'http://127.0.0.1:48173';
const projectPattern = /^\/project\/([a-f0-9-]{36})\/?$/i;
async function relay(message,sender) {
  if (!sender.tab || sender.frameId !== 0 || typeof message?.op !== 'string') return {};
  const origin = new URL(sender.url).origin;
  const url = new URL(message.page || sender.url);
  const {code,project,tabId} = await chrome.storage.local.get(['code','project','tabId']);
  if (!code || !project || sender.tab.id !== tabId || origin !== 'https://flow.google.com' || url.origin !== 'https://flow.google.com' ||
      projectPattern.exec(url.pathname)?.[1] !== project) return {};
  let route = '/claim', headers = {Authorization:'Bearer '+code}, body;
  if (message.op === 'ping') route = '/ping';
  else if (message.op === 'sync-image') {
    if (!/^[a-f0-9]{64}$/.test(message.key || '')) return {};
    route = '/sync-image';
    headers['X-Flow-Image'] = message.key;
  } else if (message.op !== 'claim') {
    if (!['submit','image','done','error'].includes(message.op) || !/^[a-f0-9-]{36}$/.test(message.id)) return {};
    route = '/'+message.op+'/'+message.id;
    if (message.op === 'error') headers['X-Flow-Error'] = encodeURIComponent(message.error.slice(0,350));
  }
  if (message.op === 'image' || message.op === 'sync-image') {
    if (typeof message.data !== 'string' || message.data.length > 28*1024*1024) throw Error('Imagen inválida.');
    const raw = atob(message.data);
    body = Uint8Array.from(raw,c=>c.charCodeAt(0));
    headers['Content-Type'] = message.type;
    if (body.byteLength>20*1024*1024) throw Error('La imagen de Flow supera 20 MiB.');
  }
  const response = await fetch(bridge+route,{method:'POST',headers,body,signal:AbortSignal.timeout(8000)})
    .catch(()=>{throw Error('No se pudo contactar con Barzaj. Abre Barzaj y vuelve a conectar.');});
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'Barzaj no aceptó la respuesta.');
  return result;
}
chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
  relay(message,sender).then(sendResponse,error=>sendResponse({error:error.message}));
  return true;
});
