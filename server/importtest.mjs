/** Validate the entry page actually shipped by soulroom, rather than the old labsoul web tree. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../dist/',import.meta.url));
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const scripts=[...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(m=>m[1]);
const styles=[...html.matchAll(/<link\b[^>]*\bhref="([^"]+\.css)"/g)].map(m=>m[1]);
assert.ok(scripts.length>20);assert.equal(new Set(scripts).size,scripts.length);
for(const name of [...scripts,...styles]){const full=path.resolve(root,name);assert.ok(full.startsWith(root));assert.ok(fs.statSync(full).isFile(),name);if(name.endsWith('.js'))new vm.Script(fs.readFileSync(full,'utf8'),{filename:name})}
assert.ok(scripts.indexOf('service-library.js')>scripts.indexOf('track-import.js'));
assert.ok(scripts.indexOf('track-import.js')>scripts.indexOf('playlists.js'));
console.log(`PASS: ${scripts.length} current scripts and ${styles.length} styles exist; scripts parse and import extensions follow their dependencies.`);
