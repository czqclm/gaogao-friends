const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('friends', {
  onChange(callback) {
    const listener=(_event,changes)=>callback(changes)
    ipcRenderer.on('friends:changed',listener)
    return ()=>ipcRenderer.removeListener('friends:changed',listener)
  },
  async invoke(operation, args = {}) {
    const result = await ipcRenderer.invoke('friends', operation, args)
    if (!result.ok) throw Error(result.message)
    return result.data
  }
})
