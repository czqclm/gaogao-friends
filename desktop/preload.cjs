const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('friends', {
  async invoke(operation, args = {}) {
    const result = await ipcRenderer.invoke('friends', operation, args)
    if (!result.ok) throw Error(result.message)
    return result.data
  }
})
