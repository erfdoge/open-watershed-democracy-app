#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { world } from './lib.mjs';
const f = join(world('main').dir, 'start.pid');
if (existsSync(f)) { try { process.kill(+readFileSync(f, 'utf8'), 'SIGTERM'); console.log('Stopped.'); } catch { console.log('It was not running.'); } } else console.log('It was not running.');
