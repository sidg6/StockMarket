// Just enough of the ZIP format to open NSE's report downloads, using Node's own zlib.

import { inflateRawSync } from 'node:zlib';

const MAX_FILE = 30e6; // far above any NSE report, so a crafted zip can't fill the memory

export const isZip = (buffer) => buffer.length > 3 && buffer.readUInt32LE(0) === 0x04034b50;

/** The files inside, as { name, read() }, so only the wanted ones are unpacked. */
export function unzip(buffer) {
  // The list of files is at the end. Find the record that points to it, searching back over any comment.
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('The zip file is incomplete. Download it again.');
  const files = [];
  let at = buffer.readUInt32LE(end + 16);
  for (let i = buffer.readUInt16LE(end + 10); i > 0; i--) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) throw new Error('The zip file is damaged. Download it again.');
    const method = buffer.readUInt16LE(at + 10);
    const size = buffer.readUInt32LE(at + 20);
    const header = buffer.readUInt32LE(at + 42);
    const nameEnd = at + 46 + buffer.readUInt16LE(at + 28);
    const name = buffer.toString('utf8', at + 46, nameEnd);
    files.push({
      name,
      read() {
        const start = header + 30 + buffer.readUInt16LE(header + 26) + buffer.readUInt16LE(header + 28);
        const packed = buffer.subarray(start, start + size);
        if (method === 0) return packed;
        if (method === 8) return inflateRawSync(packed, { maxOutputLength: MAX_FILE });
        throw new Error(`${name} is packed in a way this app can't open`);
      },
    });
    at = nameEnd + buffer.readUInt16LE(at + 30) + buffer.readUInt16LE(at + 32);
  }
  return files;
}
