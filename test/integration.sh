#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
node --input-type=module <<'JS'
import {Session} from './src/core.mjs';import {readFile,mkdtemp} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import assert from 'node:assert/strict';
const s=new Session(await mkdtemp(join(tmpdir(),'pic-integration-')));try{await s.start(await readFile('guest/setup.sh'),await readFile('guest/worker.py'));await s.record(true);const b=await s.action({type:'screenshot'});assert.equal(b.subarray(1,4).toString(),'PNG');await s.action({type:'wait',ms:1500});await s.record(false);assert.equal((await readFile(join(s.dir,'demo.mp4'))).subarray(4,8).toString(),'ftyp');console.log(s.dir);}finally{await s.stop();}
JS
