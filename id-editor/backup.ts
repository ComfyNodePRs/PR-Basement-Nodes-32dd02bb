type Backup = { name: string; graph: unknown }

// One recovery snapshot per browser origin. No workflow data in localStorage,
// no backup directories to clean up, and no access to the live editor.
export function backup(value?: Backup): Promise<Backup | undefined> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('basement-id-editor', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('original')
    open.onerror = () => reject(Error('Cannot access browser storage for the backup.'))
    open.onblocked = () => reject(Error('Backup storage is locked. Close any older copies of the editor.'))
    open.onsuccess = () => {
      const db = open.result
      try {
        const tx = db.transaction('original', value ? 'readwrite' : 'readonly')
        const store = tx.objectStore('original')
        const req = value ? store.put(value, 'latest') : store.get('latest')
        tx.oncomplete = () => resolve(value || req.result)
        tx.onabort = () => reject(Error('Could not save the backup. Check browser storage.'))
      } catch (error) {
        reject(error)
      } finally {
        db.close()
      }
    }
  })
}
