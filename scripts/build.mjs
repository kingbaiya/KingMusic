import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
export function buildClient({ write = true } = {}) {
  return build({
    write,
    metafile: true,
    entryPoints: ['src/client/main.jsx'],
    bundle: true,
    outdir: 'public',
    format: 'esm',
    splitting: true,
    entryNames: 'app',
    chunkNames: 'chunks/[name]-[hash]',
    loader: { '.css': 'text' },
    minify: true,
    legalComments: 'eof',
    target: 'es2020',
    plugins: [
      {
        name: 'amll-lyrics-only',
        setup(builder) {
          // AMLL also exports a Pixi background renderer. Use its Isolation renderer and DOM lyrics only.
          builder.onResolve(
            { filter: /^@pixi\// },
            async ({ importer, path, resolveDir, kind }) => {
              if (!importer.endsWith('amll-core.mjs')) return;
              return {
                ...(await builder.resolve(path, { resolveDir, kind })),
                sideEffects: false,
              };
            },
          );
        },
      },
    ],
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await Promise.all([
    buildClient(),
    import('./build-netease.mjs').then((m) => m.buildNetease()),
  ]);
