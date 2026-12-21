/**
 * For the tests: enough of Roll20's Mod API to run `roll20/apoc-import.js` in Node. Timers run
 * when `settle` is called, in order.
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

type Props = Record<string, unknown>;

export interface MockObj {
	id: string;
	type: string;
	props: Props;
	get(name: string, cb?: (v: unknown) => void): unknown;
	set(name: string | Props, value?: unknown): void;
	setWithWorker(values: Props): void;
	remove(): void;
}

export class MockRoll20 {
	objs: MockObj[] = [];
	chat: string[] = [];
	logs: string[] = [];
	gm = true;
	/** Called for every setWithWorker, as Roll20 would run the sheet's scripts. */
	onWorker?: (attr: MockObj, before: Props) => void;
	private script: { read: (text: string) => unknown };
	private handlers: Record<string, ((msg?: unknown) => void)[]> = {};
	private timers: { at: number; n: number; fn: () => void }[] = [];
	private now = 0;
	private count = 0;

	constructor() {
		const api = {
			on: (e: string, fn: () => void) => (this.handlers[e] ??= []).push(fn),
			log: (s: string) => this.logs.push(s),
			sendChat: (_: string, text: string) => this.chat.push(text),
			playerIsGM: () => this.gm,
			setTimeout: (fn: () => void, ms: number) =>
				this.timers.push({ at: this.now + ms, n: this.count++, fn }),
			createObj: (type: string, props: Props) => this.create(type, props),
			findObjs: (q: Props) => this.find(q),
			getObj: (type: string, id: string) => this.objs.find((o) => o.type === type && o.id === id)
		};
		const url = new URL('../../../roll20/apoc-import.js', import.meta.url);
		vm.runInNewContext(readFileSync(url, 'utf8'), api);
		this.script = (api as unknown as { ApocImport: { read: (s: string) => unknown } }).ApocImport;
		this.handlers.ready?.forEach((h) => h());
	}

	create(type: string, props: Props): MockObj {
		const obj: MockObj = {
			id: `-${type}${this.count++}`,
			type,
			props: { ...props },
			get(name, cb) {
				const v = this.props[name.replace(/^_/, '')] ?? '';
				if (cb) return void cb(v);
				return v;
			},
			set(name, value) {
				Object.assign(this.props, typeof name === 'string' ? { [name]: value } : name);
			},
			setWithWorker: (values) => {
				const before = { ...obj.props };
				obj.set(values);
				this.onWorker?.(obj, before);
			},
			remove: () => {
				this.objs = this.objs.filter((o) => o !== obj);
			}
		};
		this.objs.push(obj);
		return obj;
	}

	find(q: Props): MockObj[] {
		return this.objs.filter((o) =>
			Object.entries(q).every(([k, v]) => {
				const key = k.replace(/^_/, '');
				return key === 'type' ? o.type === v : o.props[key] === v;
			})
		);
	}

	/** What the script makes of a text, as plain data of this realm. */
	read(text: string): unknown {
		return JSON.parse(JSON.stringify(this.script.read(text)));
	}

	say(content: string): void {
		this.handlers['chat:message']?.forEach((h) => h({ type: 'api', content, playerid: 'p' }));
		this.settle();
	}

	settle(): void {
		while (this.timers.length) {
			this.timers.sort((a, b) => a.at - b.at || a.n - b.n);
			const t = this.timers.shift()!;
			this.now = t.at;
			t.fn();
		}
	}

	/** A character's attributes by name: `name` is its current value and `name_max` its maximum. */
	attributes(character: MockObj): Record<string, string> {
		const out: Record<string, string> = {};
		for (const a of this.find({ type: 'attribute', characterid: character.id })) {
			out[a.props.name as string] = String(a.props.current ?? '');
			if (a.props.max) out[`${a.props.name as string}_max`] = String(a.props.max);
		}
		return out;
	}
}
