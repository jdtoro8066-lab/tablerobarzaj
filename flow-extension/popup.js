const status = document.getElementById('status');
document.getElementById('pair').onclick = async () => {
  try {
    const code = document.getElementById('code').value.trim();
    if (!/^[a-f0-9]{64}$/.test(code)) throw Error('Pega el código que copiaste en Barzaj.');
    const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
    const url = new URL(tab.url);
    const project = /^\/project\/([a-f0-9-]{36})\/?$/i.exec(url.pathname)?.[1];
    if (url.origin !== 'https://flow.google.com' || !project) throw Error('Abre primero un proyecto de Google Flow.');
    await chrome.storage.local.set({code,project,tabId:tab.id});
    const reply = await chrome.tabs.sendMessage(tab.id,{op:'check-connection'})
      .catch(()=>{throw Error('Recarga esta pestaña de Flow con Ctrl + R y vuelve a conectar.');});
    if (!reply?.ok) throw Error(reply?.error || 'Barzaj no confirmó la conexión con este proyecto.');
    document.getElementById('code').value = '';
    status.textContent = 'Proyecto conectado. Mantén esta pestaña abierta.';
  } catch (error) { status.textContent = error.message; }
};
document.getElementById('disconnect').onclick = async () => {
  await chrome.storage.local.clear();
  status.textContent = 'Proyecto desconectado.';
};
