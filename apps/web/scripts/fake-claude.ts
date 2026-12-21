/**
 * Stands in for the Claude API in the test app: it costs nothing, needs no key and sends nothing
 * anywhere. It answers in the shape that was asked for. A wish or an idea with "refuse", "cut",
 * "busy" or "badkey" in it gets that kind of trouble instead.
 */
import { createServer } from 'node:http';

interface Asked {
	model: string;
	system: { text: string }[];
	messages: { content: string }[];
	output_config: { format: { schema: { properties: Record<string, unknown> } } };
}

function answer(asked: Asked): unknown {
	const prompt = asked.messages[0]!.content;
	const system = asked.system.map((s) => s.text).join('\n');
	if ('archetype' in asked.output_config.format.schema.properties) {
		const list = [...system.split('What to look for:')[0]!.matchAll(/^([a-z0-9-]+): /gm)];
		const word = /(soldier|rancher|witch|shaman|zombie)/i.exec(prompt)?.[1]?.toLowerCase();
		const ids = list.map((m) => m[1]!);
		return {
			archetype: ids.find((id) => word && id.includes(word)) ?? ids[0],
			sex: /\bwoman\b/i.test(prompt) ? 'woman' : 'any',
			age: 'any',
			advances: /veteran/i.test(prompt) ? 8 : null,
			standing: 'any',
			wants: ['edge:alertness', 'skill:survival', 'skill:notice']
		};
	}
	const name = /^Name: (.*)$/m.exec(prompt)?.[1] ?? 'They';
	return {
		names: ['Otis Crane', 'Del Rusk', 'Abel Voss'],
		looks: `${name} wears a coat mended in three colors of thread.`,
		manner: 'Talks low and looks at the door while doing it.',
		personality: 'Wants to be owed nothing. Fears the river in winter.',
		history: 'Came upriver on a salt barge and stayed when the ice closed behind it.',
		ties: 'Owes the cook at Radio Hill for a winter of meals.',
		hooks: [
			'Somebody is asking after the salt barge.',
			`Notes sent: ${asked.system.length === 2 ? "players' and the GM's" : "players' only"}.`
		]
	};
}

/** Listens on a free local port and resolves to its address. */
export function fakeClaude(): Promise<string> {
	const server = createServer(async (req, res) => {
		const send = (status: number, body: unknown) => {
			res.writeHead(status, { 'content-type': 'application/json' });
			res.end(JSON.stringify(body));
		};
		const error = (status: number, type: string) =>
			send(status, { type: 'error', error: { type, message: `${type} (a test)` } });
		if (req.method === 'GET') return send(200, { type: 'model', id: req.url!.split('/').pop() });
		let text = '';
		for await (const chunk of req) text += chunk;
		const asked = JSON.parse(text) as Asked;
		const prompt = asked.messages[0]!.content;
		if (/badkey/.test(prompt)) return error(401, 'authentication_error');
		if (/busy/.test(prompt)) return error(429, 'rate_limit_error');
		await new Promise((done) => setTimeout(done, 1200));
		const written = JSON.stringify(answer(asked));
		const stop = /refuse/.test(prompt) ? 'refusal' : /\bcut\b/.test(prompt) ? 'max_tokens' : '';
		send(200, {
			id: 'msg_test',
			type: 'message',
			role: 'assistant',
			model: asked.model,
			content: [{ type: 'text', text: stop ? written.slice(0, 20) : written }],
			stop_reason: stop || 'end_turn',
			stop_sequence: null,
			usage: {
				input_tokens: Math.round(text.length / 4),
				output_tokens: Math.round(written.length / 4),
				cache_creation_input_tokens: 0,
				cache_read_input_tokens: 0
			}
		});
	});
	return new Promise((done) =>
		server.listen(0, '127.0.0.1', () => {
			const at = server.address();
			done(`http://127.0.0.1:${typeof at === 'object' && at ? at.port : 0}`);
		})
	);
}
