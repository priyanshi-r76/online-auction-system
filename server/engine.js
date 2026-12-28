// Talks to the C engine: one command line in, one JSON line out.
const { spawn } = require('node:child_process');
const readline = require('node:readline');
const path = require('node:path');

function startEngine() {
  const file = path.join(__dirname, '..', 'engine', process.platform === 'win32' ? 'engine.exe' : 'engine');
  const child = spawn(file);
  const waiting = [];
  let dead = null;
  const fail = () => {
    dead = new Error('Bidding engine is not running. Did you compile it?');
    waiting.splice(0).forEach(w => w.reject(dead));
  };
  child.on('error', fail);
  child.on('exit', fail);
  child.stdin.on('error', fail);
  readline.createInterface({ input: child.stdout })
    .on('line', line => waiting.shift()?.resolve(JSON.parse(line)));
  return {
    send: (...parts) => new Promise((resolve, reject) => {
      if (dead) return reject(dead);
      waiting.push({ resolve, reject });
      child.stdin.write(parts.join(' ') + '\n');
    }),
    stop: () => child.kill(),
  };
}
module.exports = { startEngine };
