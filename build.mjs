import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

export const buildOptions = ({ dev = false } = {}) => ({
  absWorkingDir: root,
  entryPoints: { app: 'src/main.jsx' },
  outdir: 'public/dist',
  bundle: true,
  format: 'iife',
  target: ['es2021', 'safari15'],
  jsx: 'automatic',
  minify: !dev,
  sourcemap: dev,
  define: { 'process.env.NODE_ENV': JSON.stringify(dev ? 'development' : 'production') },
  logLevel: 'info',
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await build(buildOptions());
}
