const {contextBridge,ipcRenderer} = require('electron');
const commands = ['load','save','import','asset-url','download','flow','flow-copy-code','flow-generate','check-update','key','ai','copy-text','read-text','reference'];
contextBridge.exposeInMainWorld('desktop',Object.fromEntries(commands.map(name=>[name,(...args)=>ipcRenderer.invoke(name,...args)])));
