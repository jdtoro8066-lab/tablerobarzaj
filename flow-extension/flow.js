(() => {
  const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
  const groups = () => [...document.querySelectorAll('[role="group"][aria-label]')];
  const findButton = labels => [...document.querySelectorAll('button[aria-label]')].find(button=>
    labels.includes(button.getAttribute('aria-label')) && button.getClientRects().length);
  const sendLabels = ['Iniciar generación','Start generation','Generate'];
  const arrowIcon = button=>/(?:^|\s)arrow_forward(?:\s|$)/.test(button.textContent?.trim() || '');
  const candidateButtons = ()=>[...document.querySelectorAll('button,[role="button"]')];
  function calibratedButton(calibration) {
    if (!calibration) return null;
    const matches=candidateButtons().filter(button=>button.getClientRects().length &&
      button.getAttribute('aria-label') === calibration.label &&
      (sendLabels.includes(calibration.label) || arrowIcon(button)));
    return matches.length===1 ? matches[0] : null;
  }
  let cancelCalibration;
  function calibrate() {
    cancelCalibration?.();
    const panel=document.createElement('aside');
    panel.id='barzaj-calibration';
    panel.setAttribute('role','status');
    const instruction=document.createElement('p');
    instruction.textContent='Arrastra la mira hasta el centro de la flecha de Generar. También puedes seleccionar la flecha con un clic de calibración.';
    const cancel=document.createElement('button');
    cancel.textContent='Cancelar calibración';
    panel.append(instruction,cancel);
    const crosshair=document.createElement('div');
    crosshair.id='barzaj-crosshair';
    crosshair.textContent='⊕';
    document.body.append(panel,crosshair);
    const finish=()=>{
      document.removeEventListener('click',select,true);
      document.removeEventListener('keydown',escape,true);
      crosshair.remove();
      panel.remove();
    };
    cancelCalibration=finish;
    function escape(event) { if (event.key==='Escape') finish(); }
    async function saveTarget(target) {
      const button=target?.closest?.('button,[role="button"]');
      const label=button?.getAttribute('aria-label')?.trim();
      if (!label || label.length>100 || !(sendLabels.includes(label)||arrowIcon(button))) {
        instruction.textContent='La mira debe quedar sobre la flecha de Generar de Flow.';
        return;
      }
      try {
        await chrome.storage.local.set({calibration:{label}});
        finish();
      } catch {
        instruction.textContent='No se pudo guardar la calibración. Vuelve a abrir la extensión.';
      }
    }
    function select(event) {
      if (panel.contains(event.target)||crosshair.contains(event.target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      void saveTarget(event.target);
    }
    cancel.onclick=finish;
    document.addEventListener('click',select,true);
    document.addEventListener('keydown',escape,true);
    crosshair.onpointerdown=event=>crosshair.setPointerCapture(event.pointerId);
    crosshair.onpointermove=event=>{
      if (!crosshair.hasPointerCapture(event.pointerId)) return;
      crosshair.style.left=event.clientX+'px';
      crosshair.style.top=event.clientY+'px';
    };
    crosshair.onpointerup=event=>{
      crosshair.style.visibility='hidden';
      const target=document.elementFromPoint(event.clientX,event.clientY);
      crosshair.style.visibility='';
      void saveTarget(target);
    };
  }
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
  async function upload(message,url) {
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
    await relay({...message,data:encoded,type:blob.type});
  }
  async function generate({id,prompt}) {
    const initialUrl = location.href;
    const {calibration}=await chrome.storage.local.get('calibration');
    const findSend=()=>calibratedButton(calibration)||findButton(sendLabels);
    const agent = findButton(['Agente de Flow','Flow Agent']);
    if (agent?.getAttribute('aria-pressed') === 'true') agent.click();
    await pause(350);
    const editors = () => [...document.querySelectorAll('.ProseMirror[contenteditable="true"][role="textbox"]')]
      .filter(element=>element.getClientRects().length);
    const normalize = value=>value.replace(/\s+/g,' ').trim();
    const editor = editors();
    const send = findSend();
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
    const submitted = normalize(prompt);
    const draft = normalize(editor[0].innerText);
    if (draft && draft !== submitted) throw Error('El editor de Flow tiene otro borrador. Guárdalo o vacíalo antes de generar.');
    if (groups().some(isPending)) {
      throw Error('Ya hay otra generación en curso en el proyecto. Espera a que termine.');
    }
    const baseline = new Set(images());
    const previousGroups = new Set(groups());
    if (!draft) {
      editor[0].focus();
      document.execCommand('insertText',false,submitted);
    }
    async function readyToSend(requireFocus=false) {
      const deadline = Date.now()+4500;
      do {
        if (location.href !== initialUrl) throw Error('El proyecto de Flow cambió antes de enviar.');
        const currentEditors = editors();
        const arrow = findSend();
        if ((!requireFocus || document.hasFocus()) && currentEditors.length === 1 && normalize(currentEditors[0].innerText) === submitted &&
            arrow?.isConnected && !arrow.disabled && arrow.getAttribute('aria-disabled') !== 'true' &&
            !groups().some(isPending)) return arrow;
        await pause(100);
      } while (Date.now() < deadline);
      if (requireFocus && !document.hasFocus()) throw Error('La ventana de Flow no recibió el foco para enviar la instrucción.');
      throw Error('Flow dejó la instrucción como borrador. La flecha no quedó lista para enviarla.');
    }
    await readyToSend();
    const permit = await relay({op:'submit',id});
    if (!permit?.ok) throw Error('La orden de Barzaj ya no está activa.');
    const arrow = await readyToSend(true);
    if (permit.desktop) {
      const response=await relay({op:'desktop-click',id,label:arrow.getAttribute('aria-label')});
      if (response?.clickInTab) {
        const currentArrow=await readyToSend(true);
        currentArrow.click();
      } else if (!response?.ok) throw Error('Windows no confirmó el clic de Flow.');
    } else arrow.click();

    const finishBy = Date.now()+4*60*1000+45000;
    let queued = false;
    const receiptDeadline = Date.now()+16000;
    const delivered = new Set();
    while (Date.now() < finishBy && delivered.size < count) {
      await pause(700);
      if (location.href !== initialUrl) throw Error('El proyecto cambió mientras Flow generaba.');
      queued ||= groups().some(group=>!previousGroups.has(group) && group.getAttribute('aria-label') === submitted) ||
        editors().some(element=>!normalize(element.innerText));
      if (!queued && Date.now() > receiptDeadline) {
        throw Error('La flecha se pulsó con Flow en primer plano, pero Flow no confirmó el envío. La instrucción sigue disponible para revisar.');
      }
      if (!queued) continue;
      for (const url of new Set(images())) {
        if (baseline.has(url) || delivered.has(url)) continue;
        await upload({op:'image',id},url);
        seen.add(url);
        delivered.add(url);
        if (delivered.size >= count) break;
      }
    }
    if (!delivered.size) throw Error('Flow no devolvió imágenes. Revisa si el proyecto muestra un aviso.');
    await relay({op:'done',id});
  }
  const seen = new Set();
  const pending = new Map();
  let syncPage = '';
  let monitored = false;
  function isPending(group) {
    return /^\s*\d{1,3}%\s*$/m.test(group.innerText || '');
  }
  async function syncImages(enabled) {
    if (!enabled) { monitored=false;return; }
    if (!monitored || syncPage!==location.pathname) {
      seen.clear();
      pending.clear();
      images().forEach(url=>seen.add(url));
      syncPage=location.pathname;
      monitored=true;
    }
    const cards=groups();
    cards.forEach((group,index)=>{if(isPending(group)&&!pending.has(group)) pending.set(group,index);});
    for (const [original,index] of pending) {
      const group=original.isConnected?original:cards[index];
      if (!group) {pending.delete(original);continue;}
      const urls=[...group.querySelectorAll('img[src]')].map(data).filter(Boolean);
      for (const url of urls) {
        if (seen.has(url)) continue;
        const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(url));
        const key=[...new Uint8Array(hash)].map(value=>value.toString(16).padStart(2,'0')).join('');
        await upload({op:'sync-image',key},url);
        seen.add(url);
      }
      if (urls.length && !isPending(group)) pending.delete(original);
    }
  }
  async function poll() {
    try {
      if (!/^\/project\/[a-f0-9-]{36}\/?$/i.test(location.pathname)) return;
      const result = await relay({op:'claim'});
      if (!result?.job) { await syncImages(result?.sync===true); }
      else {
        try { await generate(result.job); }
        catch(error) { await relay({op:'error',id:result.job.id,error:describeError(error)}); }
      }
    } catch { /* Barzaj puede estar cerrado o la pestaña desconectada. */ }
    finally { if (chrome.runtime?.id) setTimeout(poll,1500); }
  }
  chrome.runtime.onMessage.addListener((message,sender,respond)=>{
    if (sender.id !== chrome.runtime.id) return;
    if (message?.op === 'calibrate' && /^\/project\/[a-f0-9-]{36}\/?$/i.test(location.pathname)) {
      calibrate();
      respond({ok:true});
      return;
    }
    if (message?.op !== 'check-connection') return;
    relay({op:'ping'}).then(respond,error=>respond({error:describeError(error)}));
    return true;
  });
  poll();
})();
