// Everything under /api, except the background job.
import { getStore } from '@netlify/blobs';
import { createHosted } from '../lib/hosted.js';

// "strong": what was just saved must be read back at once.
const app = createHosted({ open: () => getStore({ name: 'breakout-desk', consistency: 'strong' }) });

export default (request) => app.api(request);

export const config = { path: '/api/*', excludedPath: '/api/run' };
