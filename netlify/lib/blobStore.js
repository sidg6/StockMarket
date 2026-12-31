// The same storage as server/store.js, kept in Netlify Blobs: a function has no disk that lasts.
// Keys are the file names, for example bars/TCS.json.
import { Store } from '../../server/store.js';

export class BlobStore extends Store {
  /** `open` returns a Netlify blob store. It is asked each time, so an old access token is never reused. */
  constructor(open) {
    super('Netlify Blobs');
    this.open = open;
  }

  async read(file, fallback) {
    return (await this.open().get(file, { type: 'json' })) ?? fallback;
  }

  async write(file, value) {
    await this.open().setJSON(file, value);
  }

  async names(folder) {
    const { blobs } = await this.open().list({ prefix: `${folder}/` });
    return blobs
      .map((blob) => blob.key.slice(folder.length + 1))
      .filter((name) => name.endsWith('.json'))
      .map((name) => name.slice(0, -5));
  }

  async remove(file) {
    await this.open().delete(file);
  }
}
