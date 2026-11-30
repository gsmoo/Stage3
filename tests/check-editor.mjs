import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
await build({entryPoints:['tests/editor-state.test.ts'],bundle:true,platform:'node',format:'esm',packages:'external',outfile:'.stage3/editor-state.test.mjs',
  plugins:[{name:'raw-source',setup(build){
    build.onResolve({filter:/\?raw$/},args=>({path:path.resolve(args.resolveDir,args.path.replace(/\?raw$/,'')),namespace:'raw'}));
    build.onLoad({filter:/.*/,namespace:'raw'},async args=>({contents:await fs.readFile(args.path,'utf8'),loader:'text'}));
  }}]});
await import('../.stage3/editor-state.test.mjs');
