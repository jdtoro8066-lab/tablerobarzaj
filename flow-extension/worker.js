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
    if (!['submit','desktop-click','image','done','error'].includes(message.op) || !/^[a-f0-9-]{36}$/.test(message.id)) return {};
    route = '/'+message.op+'/'+message.id;
    if (message.op === 'desktop-click') {
      headers['X-Flow-Project']=project;
      if (typeof message.label==='string' && message.label.length<=100) headers['X-Flow-Label']=encodeURIComponent(message.label);
    }
    if (message.op === 'error') headers['X-Flow-Error'] = encodeURIComponent(message.error.slice(0,350));
  }
  if (message.op === 'image' || message.op === 'sync-image') {
    if (typeof message.data !== 'string' || message.data.length > 28*1024*1024) throw Error('Imagen inválida.');
    const raw = atob(message.data);
    body = Uint8Array.from(raw,c=>c.charCodeAt(0));
    headers['Content-Type'] = message.type;
    if (body.byteLength>20*1024*1024) throw Error('La imagen de Flow supera 20 MiB.');
  }
  const response = await fetch(bridge+route,{method:'POST',headers,body,signal:AbortSignal.timeout(message.op === 'desktop-click' ? 15000 : 8000)})
    .catch(()=>{throw Error('No se pudo contactar con Barzaj. Abre Barzaj y vuelve a conectar.');});
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'Barzaj no aceptó la respuesta.');
  if (message.op === 'submit' && result.ok) {
    try {
      const tab=await chrome.tabs.update(tabId,{active:true});
      await chrome.windows.update(tab.windowId,{focused:true});
    } catch {
      throw Error('Edge o Chrome no pudo poner el proyecto de Flow en primer plano.');
    }
  }
  if (message.op === 'claim' && !result.job && result.version && result.version !== chrome.runtime.getManifest().version) {
    await refreshBundledExtension(result.version);
  }
  return result;
}
chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
  relay(message,sender).then(sendResponse,error=>sendResponse({error:error.message}));
  return true;
});


async function refreshBundledExtension(version) {
  try {
    const response=await fetch(chrome.runtime.getURL('manifest.json'),{cache:'no-store'});
    if (!response.ok || (await response.json()).version !== version) return;
    chrome.runtime.reload();
  } catch { /* Una extensión cargada desde otra carpeta conserva su versión. */ }
}

chrome.runtime.onInstalled.addListener(({reason})=>{
  if (reason !== 'update') return;
  chrome.storage.local.get(['tabId','project']).then(async ({tabId,project})=>{
    if (!Number.isInteger(tabId) || !project) return;
    const tab=await chrome.tabs.get(tabId);
    const url=new URL(tab.url);
    if (url.origin === 'https://flow.google.com' && projectPattern.exec(url.pathname)?.[1] === project) {
      await chrome.scripting.insertCSS({target:{tabId},files:['calibration.css']});
      await chrome.scripting.executeScript({target:{tabId},files:['flow.js']});
    }
  }).catch(()=>{});
});


const watchName='barzaj-flow-watch';
let checkingProject;
function maintainWatch() {
  chrome.alarms.get(watchName).then(alarm=>{
    if (!alarm) return chrome.alarms.create(watchName,{periodInMinutes:0.5});
  }).catch(()=>{});
}
function recoveryTick() {
  if (!checkingProject) checkingProject=recoverProject().catch(()=>{}).finally(()=>{checkingProject=null;});
  return checkingProject;
}
async function recoverProject() {
  const {code,project,tabId}=await chrome.storage.local.get(['code','project','tabId']);
  if (!code || !/^[a-f0-9-]{36}$/i.test(project || '')) return;
  const response=await fetch(bridge+'/watch',{method:'POST',headers:{Authorization:'Bearer '+code},signal:AbortSignal.timeout(7000)});
  if (!response.ok) return;
  const result=await response.json();
  if (result.version && result.version!==chrome.runtime.getManifest().version) {
    await refreshBundledExtension(result.version);
    return;
  }
  if (!result.pending) return;
  const projectURL='https://flow.google.com/project/'+project;
  const matches=tab=>{
    if (!tab?.url) return false;
    const url=new URL(tab.url);
    return url.origin==='https://flow.google.com' && projectPattern.exec(url.pathname)?.[1]===project;
  };
  const tabs=await chrome.tabs.query({url:'https://flow.google.com/project/*'});
  const existing=tabs.filter(matches);
  if (existing.some(tab=>tab.id===tabId)) return;
  const current=await chrome.storage.local.get(['code','project','tabId']);
  if (current.code!==code || current.project!==project || current.tabId!==tabId) return;
  const target=existing[0] || await chrome.tabs.create({url:projectURL,active:false});
  await chrome.storage.local.set({tabId:target.id});
}
chrome.alarms.onAlarm.addListener(alarm=>{if (alarm.name===watchName) void recoveryTick();});
chrome.runtime.onStartup.addListener(()=>{maintainWatch();void recoveryTick();});
chrome.storage.onChanged.addListener((changes,area)=>{
  if (area==='local' && (changes.code || changes.project)) void recoveryTick();
});
maintainWatch();
