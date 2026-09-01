'use strict';
/* Bazanı sıfırla və yenidən seed et:  npm run reset  */
const fs = require('fs');
const path = require('path');

const DB = path.join(__dirname, 'data', 'db.json');
try { fs.unlinkSync(DB); console.log('silindi:', DB); }
catch (e) { console.log('baza yox idi (ok)'); }

const store = require('./store');
const seed = require('./seed');
store.load();
seed.ensure();
store.flushNow();
console.log('baza yenidən quruldu.');
