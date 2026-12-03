import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { defineConfig } from 'vite';

function staticShell() {
  return {
    name: 'spectov-static-shell',
    generateBundle: {
      order: 'post',
      async handler(_options, bundle) {
        const files = Object.values(bundle).filter(file =>
          file.fileName === 'index.html' || file.fileName.startsWith('assets/'));
        if (!files.some(file => file.fileName === 'index.html')) {
          this.error('Static shell requires the compiled index.html');
        }
        const manifest = files.map(file => {
          const content = file.type === 'chunk' ? file.code : file.source;
          return ['/' + file.fileName, 'sha256-' + createHash('sha256').update(content).digest('base64')];
        }).sort(([left], [right]) => left.localeCompare(right));
        const worker = await readFile(new URL('./client/shell-worker.js', import.meta.url), 'utf8');
        const manifestSource = JSON.stringify(manifest);
        const version = createHash('sha256').update(manifestSource).update(worker).digest('hex');
        this.emitFile({
          type: 'asset', fileName: 'shell-worker.js',
          source: 'const version = ' + JSON.stringify(version) + ';\n' +
            'const manifest = ' + manifestSource + ';\n' + worker,
        });
      },
    },
    enforce: 'post',
    apply: 'build',
  };
}

export default defineConfig({
  plugins: [staticShell()],
  build: { outDir: 'dist/client' },
});
