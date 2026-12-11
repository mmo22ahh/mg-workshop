const fs = require('fs');
const path = require('path');
const server = require('../server.js');

const bundle = server.computeAppBundle(null);
const out = { version: bundle.version, hash: bundle.hash, at: Date.now() };
fs.writeFileSync(path.join(__dirname, '..', 'app', 'build-hash.json'), JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log('Generated app/build-hash.json:', out.version, out.hash);
