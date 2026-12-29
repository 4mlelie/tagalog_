import { readFileSync } from 'node:fs';
const j = (n) => JSON.parse(readFileSync(new URL(`../content/${n}.json`, import.meta.url)));
export const [items, scenes, pairs, respect] = ['items', 'scenes', 'minimal-pairs', 'respect'].map(j);
export const content = { items, scenes: scenes.scenes, pairs, respect };
