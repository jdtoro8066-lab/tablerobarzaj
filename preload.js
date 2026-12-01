const {contextBridge,ipcRenderer} = require('electron');
const commands = ['load','save','import','asset-url','download','flow','flow-copy-code','flow-generate','flow-cancel','flow-sync','flow-sync-state','check-update','key','ollama-models','ollama-warm','ai','copy-text','read-text','reference','horde-generate','horde-cancel'];
const desktop=Object.fromEntries(commands.map(name=>[name,(...args)=>ipcRenderer.invoke(name,...args)]));
desktop.onUpdateReady=callback=>ipcRenderer.on('update-ready',(_event,message)=>callback(message));
desktop.onHordeProgress=callback=>ipcRenderer.on('horde-progress',(_event,message)=>callback(message));
contextBridge.exposeInMainWorld('desktop',desktop);
