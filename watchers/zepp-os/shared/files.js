// The note files on the watch (needs @zos/fs, so node --test does not import it). One copy for the sender
// (app.js) and the silence check (page/talk.js), so both read a file the same way.
import { statSync, openSync, readSync, closeSync, O_RDONLY } from '@zos/fs'

export function fileSize(file) {
  try {
    const info = statSync({ path: file })
    return (info && info.size) || 0
  } catch (e) {
    return 0
  }
}

// → bytes [offset, offset + length) of file as an ArrayBuffer, shorter if the file ends sooner (a firmware
// that returns no count keeps the whole buffer). Throws if the file cannot be opened or read.
export function readAt(file, offset, length) {
  const fd = openSync({ path: file, flag: O_RDONLY })
  try {
    const buffer = new ArrayBuffer(length)
    const got = readSync({ fd, buffer, options: { position: offset } })
    return typeof got === 'number' && got < length ? buffer.slice(0, Math.max(got, 0)) : buffer
  } finally {
    try {
      closeSync(fd)
    } catch (e) {
      // the handle goes with the app anyway
    }
  }
}
