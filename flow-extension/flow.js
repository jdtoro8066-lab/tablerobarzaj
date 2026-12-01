(() => {
  const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
  const groups = () => [...document.querySelectorAll('[role="group"][aria-label]')];
  const findButton = labels => [...document.querySelectorAll('button[aria-label]')].find(button=>
    labels.includes(button.getAttribute('aria-label')) && button.getClientRects().length);
  const data = image => {
    const url = new URL(image.currentSrc || image.src,location.href);
    return url.origin === location.origin && url.pathname.startsWith('/asb/') ? url.href : '';
  };
  const images = () => groups().flatMap(group=>[...group.querySelectorAll('img[src]')]).map(data).filter(Boolean);
  async function relay(message) {
    const result = await chrome.runtime.sendMessage({...message,page:location.href});
    if (result?.error) throw Error(result.error);
    return result;
  }
  function describeError(error) {
    return error instanceof Error ? error.message : String(error);
  }
  async function upload(id,url) {
    const response = await fetch(url,{credentials:'same-origin',signal:AbortSignal.timeout(20000)});
    if (!response.ok) throw Error('La imagen de Flow no se pudo recuperar.');
    const blob = await response.blob();
    if (blob.size > 20*1024*1024) throw Error('La imagen de Flow supera 20 MiB.');
    if (!['image/png','image/jpeg','image/webp','image/avif'].includes(blob.type)) throw Error('Flow devolvió un formato de imagen incompatible.');
    const encoded = await new Promise((resolve,reject)=>{
      const reader = new FileReader();
      reader.onload = ()=>resolve(reader.result.split(',',2)[1]);
      reader.onerror = ()=>reject(Error('La imagen de Flow no se pudo leer.'));
      reader.readAsDataURL(blob);
    });
    await relay({op:'image',id,data:encoded,type:blob.type});
  }
  async function generate({id,prompt}) {
    const initialUrl = location.href;
    const sendLabels = ['Iniciar generación','Start generation','Generate'];
    const agent = findButton(['Agente de Flow','Flow Agent']);
    if (agent?.getAttribute('aria-pressed') === 'true') agent.click();
    await pause(350);
    const editor = [...document.querySelectorAll('.ProseMirror[contenteditable="true"][role="textbox"]')].filter(e=>e.getClientRects().length);
    const send = findButton(sendLabels);
    if (editor.length !== 1 || !send) throw Error('No encontré el cuadro de generación de imágenes de Flow.');
    const modelName = /nano[\s\u200b-]*banana|imagen\s*4/i;
    const buttonLabel = button=>[button.innerText,button.getAttribute('aria-label'),button.title].filter(Boolean).join(' ');
    let controls = send?.parentElement;
    let settings;
    while (controls && controls !== document.body && !settings) {
      const candidates = [...controls.querySelectorAll('button,[role="button"]')].filter(button=>
        button.getClientRects().length && modelName.test(buttonLabel(button)));
      if (candidates.length > 1) break;
      settings = candidates[0];
      controls = controls.parentElement;
    }
    if (!settings) throw Error('Flow no muestra un modelo de imagen junto al botón de generar. En el proyecto, selecciona Imagen y Nano Banana.');
    const count = Math.min(4,Number(/[x×]\s*([1-4])\b/i.exec(buttonLabel(settings))?.[1] || 1));
    if (editor[0].innerText.trim()) throw Error('El editor de Flow tiene un borrador. Vacíalo antes de generar desde Barzaj.');
    if (groups().some(group=>/^\s*\d{1,3}%\s*$/m.test(group.innerText || ''))) {
      throw Error('Ya hay otra generación en curso en el proyecto. Espera a que termine.');
    }
    const baseline = new Set(images());
    const submitted = prompt.replace(/\s+/g,' ').trim();
    editor[0].focus();
    document.execCommand('insertText',false,submitted);
    await pause(200);
    if (location.href !== initialUrl || send.disabled || send.getAttribute('aria-disabled') === 'true' ||
        editor[0].innerText.trim() !== submitted) throw Error('Flow no aceptó la instrucción. Revisa el proyecto antes de reintentar.');
    send.click();

    const finishBy = Date.now()+5*60*1000;
    let queued = false;
    const delivered = new Set();
    while (Date.now() < finishBy && delivered.size < count) {
      await pause(700);
      if (location.href !== initialUrl) throw Error('El proyecto cambió mientras Flow generaba.');
      queued ||= groups().some(group=>group.getAttribute('aria-label') === submitted);
      if (!queued) continue;
      for (const url of new Set(images())) {
        if (baseline.has(url) || delivered.has(url)) continue;
        await upload(id,url);
        delivered.add(url);
        if (delivered.size >= count) break;
      }
    }
    if (!delivered.size) throw Error('Flow no devolvió imágenes. Revisa si el proyecto muestra un aviso.');
    await relay({op:'done',id});
  }
  async function poll() {
    try {
      if (!/^\/project\/[a-f0-9-]{36}\/?$/i.test(location.pathname)) return;
      const result = await relay({op:'claim'});
      if (result?.job) {
        try { await generate(result.job); }
        catch(error) { await relay({op:'error',id:result.job.id,error:describeError(error)}); }
      }
    } catch { /* Barzaj puede estar cerrado o la pestaña desconectada. */ }
    finally { setTimeout(poll,1500); }
  }
  chrome.runtime.onMessage.addListener((message,sender,respond)=>{
    if (sender.id !== chrome.runtime.id || message?.op !== 'check-connection') return;
    relay({op:'ping'}).then(respond,error=>respond({error:describeError(error)}));
    return true;
  });
  poll();
})();
