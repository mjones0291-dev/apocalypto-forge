import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import type { SourceFile } from './compile.ts';

/** Node-only: reads layers/<layer>/*.yaml. Not exported from the browser entry point. */
export const LAYERS_DIR = fileURLToPath(new URL('../layers', import.meta.url));
export const COMPILED_DIR = fileURLToPath(new URL('../compiled', import.meta.url));

export function loadLayers(dir = LAYERS_DIR): Map<string, SourceFile[]> {
	const layers = new Map<string, SourceFile[]>();
	for (const name of readdirSync(dir).sort()) {
		const sub = path.join(dir, name);
		if (!statSync(sub).isDirectory()) continue;
		const files: SourceFile[] = [];
		for (const f of readdirSync(sub).sort()) {
			if (!/\.ya?ml$/.test(f)) continue;
			const file = `layers/${name}/${f}`;
			let data: unknown;
			try {
				data = parse(readFileSync(path.join(sub, f), 'utf8'), { prettyErrors: true });
			} catch (e) {
				throw new Error(`${file}: ${(e as Error).message}`);
			}
			files.push({ file, data });
		}
		layers.set(name, files);
	}
	return layers;
}

/** The exact text the build writes for a compiled ruleset (tabs, LF, trailing newline). */
export function serialize(value: unknown): string {
	return JSON.stringify(value, null, '\t') + '\n';
}
