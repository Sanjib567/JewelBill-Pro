const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', async (name, arg) => {
  const r = await ipcRenderer.invoke('api', name, arg);
  if (r.error) throw new Error(r.error);
  return r.ok;
});
