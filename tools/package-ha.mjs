// Copies the built app into homeassistant/app, ready for the image to be built from it.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createCanvas, loadImage } from '@napi-rs/canvas';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const out = 'homeassistant/app';
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync('dist', `${out}/web`, { recursive: true });
cpSync('dist-server/main.js', `${out}/main.js`);
cpSync('dist-server/fonts', `${out}/fonts`, { recursive: true });
cpSync('THIRD-PARTY.md', `${out}/THIRD-PARTY.md`);
const canvas = JSON.parse(readFileSync('node_modules/@napi-rs/canvas/package.json', 'utf8')).version;
writeFileSync(`${out}/package.json`, JSON.stringify({ name: 'bigcal-server', version, private: true, type: 'module', dependencies: { '@napi-rs/canvas': canvas } }, null, 2) + '\n');
execFileSync('npm', ['install', '--package-lock-only', '--no-audit', '--no-fund'], { cwd: out, stdio: 'inherit' });

const config = 'homeassistant/config.yaml';
writeFileSync(config, readFileSync(config, 'utf8').replace(/^version: .*$/m, `version: "${version}"`));

// Home Assistant shows this one beside each update.
cpSync('CHANGELOG.md', 'homeassistant/CHANGELOG.md');

const icon = createCanvas(128, 128);
icon.getContext('2d').drawImage(await loadImage('public/icon.svg'), 0, 0, 128, 128);
writeFileSync('homeassistant/icon.png', icon.toBuffer('image/png'));
console.log(`Packaged ${version}. The image can be built from homeassistant/.`);
