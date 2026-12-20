// Makes site/shared/money.js, the browser copy of src/money.js, so the app's live totals
// are worked out exactly as the server works them out.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export function browserMoney() {
  const src = fs.readFileSync(path.join(root, 'src/money.js'), 'utf8');
  const names = [...src.matchAll(/^export (?:const|function) (\w+)/gm)].map((m) => m[1]);
  return `// Made from src/money.js by scripts/build-money.mjs. Don't edit this copy; run "npm run build".\n(function () {\n'use strict';\n${src.replace(/^export /gm, '')}\nwindow.TailgateMoney = { ${names.join(', ')} };\n})();\n`;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(path.join(root, 'site/shared'), { recursive: true });
  fs.writeFileSync(path.join(root, 'site/shared/money.js'), browserMoney());
  console.log('site/shared/money.js');
}
