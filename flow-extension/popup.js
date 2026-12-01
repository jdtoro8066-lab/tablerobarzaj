const status = document.getElementById('status');
document.getElementById('pair').onclick = async () => {
  try {
    const code = (await navigator.clipboard.readText().catch(()=>'' )).trim();
    if (!/^[a-f0-9]{64}$/.test(code)) throw Error('Pulsa Conectar Flow en Barzaj y vuelve a conectar.');
    const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
    const url = new URL(tab.url);
    const project = /^\/project\/([a-f0-9-]{36})\/?$/i.exec(url.pathname)?.[1];
    if (url.origin !== 'https://flow.google.com' || !project) throw Error('Abre primero un proyecto de Google Flow.');
    await chrome.storage.local.set({code,project,tabId:tab.id});
    const reply = await chrome.tabs.sendMessage(tab.id,{op:'check-connection'})
      .catch(()=>{throw Error('Recarga esta pestaña de Flow con Ctrl + R y vuelve a conectar.');});
    if (!reply?.ok) throw Error(reply?.error || 'Barzaj no confirmó la conexión con este proyecto.');
    status.textContent = 'Proyecto conectado.';
  } catch (error) { status.textContent = error.message; }
};
document.getElementById('disconnect').onclick = async () => {
  await chrome.storage.local.remove(['code','project','tabId']);
  status.textContent = 'Proyecto desconectado.';
};

document.getElementById('calibrate').onclick = async () => {
  try {
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
    const reply=await chrome.tabs.sendMessage(tab.id,{op:'calibrate'});
    if (!reply?.ok) throw Error('Abre un proyecto de Flow para calibrar la flecha.');
    window.close();
  } catch {
    status.textContent='Abre o recarga un proyecto de Flow y vuelve a pulsar Calibrar flecha.';
  }
};
