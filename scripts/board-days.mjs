#!/usr/bin/env node
// Runs after `vite build`. Writes dist/board-days.json: which Moose Droppings board each
// day has (droppings-physics.js boardDays), from yesterday to 40 days on. The store's
// Worker plays members' drops on the server, and checking a board by simulation takes
// longer than it has to answer one, so it reads the answer from here instead
// (worker/economy.js). The deploy rebuilds daily, so the days ahead never run out; past
// them, the Worker checks the board itself.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardDays, dayNumber } from '../src/droppings-physics.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DAYS = 40;

const customFile = resolve(ROOT, 'public/custom/custom.json');
const custom = existsSync(customFile) ? JSON.parse(readFileSync(customFile, 'utf8')) : {};
const boards = Array.isArray(custom.boards) ? custom.boards : [];
const first = dayNumber() - 1;
const out = resolve(ROOT, 'dist/board-days.json');
writeFileSync(out, JSON.stringify(boardDays(first, DAYS, boards)));
console.log(`board-days.json: ${DAYS} days from day ${first}`);
