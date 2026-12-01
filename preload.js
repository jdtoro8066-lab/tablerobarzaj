const {contextBridge,ipcRenderer} = require('electron');
const commands = ['load','save','import','asset-url','download','flow','flow-copy-code','flow-generate','flow-cancel','flow-sync','flow-sync-state','check-update','key','ai','copy-text','read-text','reference'];
const desktop=Object.fromEntries(commands.map(name=>[name,(...args)=>ipcRenderer.invoke(name,...args)]));
desktop.onUpdateReady=callback=>ipcRenderer.on('update-ready',(_event,message)=>callback(message));
contextBridge.exposeInMainWorld('desktop',desktop);
