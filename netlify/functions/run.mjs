// One scan, run in the background for up to 15 minutes. The screen gets an empty "202" at once.
import { getStore } from '@netlify/blobs';
import { createHosted } from '../lib/hosted.js';

const app = createHosted({ open: () => getStore({ name: 'breakout-desk', consistency: 'strong' }) });

export default (request) => app.run(request);

export const config = { path: '/api/run', method: 'POST', background: true };
