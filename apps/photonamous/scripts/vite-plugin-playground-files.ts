import { createReadStream, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Development only: serves the playground's stand-in set from a
 * git-ignored folder (`playground-files/`, made by
 * `scripts/playground-set.mjs`) at `/playground-files/`, with its length
 * (the Edit view's download progress) and byte ranges, as R2 serves the
 * real set. Never part of a build: the RAW files stay out of git and out
 * of the Pages upload.
 */

const TYPES: Readonly<Record<string, string>> = {
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
};

export function playgroundFilesPlugin(options: { readonly dir: string; readonly path: string }): Plugin {
  const root = resolve(options.dir);
  return {
    name: 'photonamous-playground-files',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(options.path, (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        const name = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/');
        const file = resolve(root, `.${name}`);
        if (file !== root && !file.startsWith(root + sep)) return next();
        let size: number;
        try {
          const stat = statSync(file);
          if (!stat.isFile()) return next();
          size = stat.size;
        } catch {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.setHeader('Content-Type', TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream');
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cache-Control', 'no-cache');
        const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
        let start = 0;
        let end = size - 1;
        if (range) {
          start = Number(range[1]);
          end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
          if (start > end) {
            res.statusCode = 416;
            res.setHeader('Content-Range', `bytes */${size}`);
            res.end();
            return;
          }
          res.statusCode = 206;
          res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
        }
        res.setHeader('Content-Length', String(end - start + 1));
        if (req.method === 'HEAD') return void res.end();
        createReadStream(file, { start, end }).pipe(res);
      });
    },
  };
}
