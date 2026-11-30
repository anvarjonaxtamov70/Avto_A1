'use strict';
// Textual inventory of the delivered HTML, not a bug count or AST analysis.
// Comments/strings may contribute to these counts; each occurrence needs review.
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const patterns = {
  emptyCatch: /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/g,
  innerHTML: /\binnerHTML\b/g,
  mutationObserver: /\bnew\s+MutationObserver\s*\(/g,
  setInterval: /\bsetInterval\s*\(/g,
  important: /!\s*important\b/gi
};
const counts = Object.fromEntries(Object.entries(patterns).map(([key,re])=>[key,(source.match(re)||[]).length]));
console.log('AVTO_A1_SOURCE_INVENTORY '+JSON.stringify(counts));
