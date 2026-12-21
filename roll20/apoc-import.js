/*
 * Apocalypto Forge import: a Roll20 Mod (API) script for games that use the "Official Savage
 * Worlds" character sheet, by Pinnacle.
 *
 *   1. In the Forge, open a character or a group and choose "Copy for Roll20".
 *   2. In Roll20, paste it into the chat and press Enter.
 *
 * What the Forge copies is one command, "!apoc-import FORGE(...)FORGE". The same text also works
 * from a handout: paste it into the Notes, save, and type  !apoc-import Name of the handout
 *
 * Each character in it becomes a journal character. Importing it again updates the same
 * one: the Forge's numbers and rows are renewed, and what play changes (Wounds, Fatigue, Bennies,
 * Power Points, shots, anything added by hand) is left alone. So are the Bio and GM notes, unless
 * you ask for them by adding  --bio  at the end.
 *
 * Only the GM can run it. It changes nothing but the characters it made.
 */
var ApocImport = ApocImport || (function () {
	'use strict';

	var FORMAT = 1;
	/* Where a character keeps its Forge id, and the Forge row each of its rows came from. */
	var ID = 'forge_id';
	var ROWS = 'forge_rows';

	var say = function (text) {
		sendChat('Forge import', '/w gm ' + text, null, { noarchive: true });
	};
	var clean = function (s) {
		return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
			.replace(/\[/g, '&#91;').replace(/\]/g, '&#93;').replace(/@/g, '&#64;').replace(/%/g, '&#37;');
	};

	var LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
	var decode = function (text) {
		var out = [], bits = 0, held = 0, i;
		for (i = 0; i < text.length; i++) {
			held = ((held << 6) | LETTERS.indexOf(text.charAt(i))) & 0xffffff;
			bits += 6;
			if (bits >= 8) {
				bits -= 8;
				out.push((held >> bits) & 0xff);
			}
		}
		return out;
	};

	/*
	 * Undoes the Forge's compression: raw deflate, RFC 1951, for which the Mod sandbox has nothing of
	 * its own. The text is ASCII, so each byte is a character.
	 */
	var inflate = function (bytes) {
		var out = [], at = 0, held = 0, bits = 0;
		var fail = function () { throw new Error('damaged'); };
		var take = function (n) {
			var v;
			while (bits < n) {
				if (at >= bytes.length) { fail(); }
				held |= bytes[at++] << bits;
				bits += 8;
			}
			v = held & ((1 << n) - 1);
			held >>>= n;
			bits -= n;
			return v;
		};
		/* How many codes there are of each length, and the symbols in the order of their codes. */
		var table = function (lengths) {
			var count = [], start = [0, 0], symbols = [], i;
			for (i = 0; i < 16; i++) { count.push(0); }
			lengths.forEach(function (n) { count[n]++; });
			count[0] = 0;
			for (i = 1; i < 15; i++) { start[i + 1] = start[i] + count[i]; }
			lengths.forEach(function (n, s) { if (n) { symbols[start[n]++] = s; } });
			return { count: count, symbols: symbols };
		};
		var symbol = function (t) {
			var code = 0, first = 0, index = 0, n;
			for (n = 1; n < 16; n++) {
				code |= take(1);
				if (code - first < t.count[n]) { return t.symbols[index + code - first]; }
				index += t.count[n];
				first = (first + t.count[n]) << 1;
				code <<= 1;
			}
			return fail();
		};
		var LENGTH = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115,
			131, 163, 195, 227, 258];
		var BACK = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537,
			2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
		var ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
		var many = function (n, value) {
			var a = [];
			while (n-- > 0) { a.push(value); }
			return a;
		};
		var tables = function (type) {
			var lengths, literals, backs, codes, t, s, i;
			if (type === 1) {
				return [table(many(144, 8).concat(many(112, 9), many(24, 7), many(8, 8))), table(many(30, 5))];
			}
			literals = take(5) + 257;
			backs = take(5) + 1;
			codes = take(4) + 4;
			lengths = many(19, 0);
			for (i = 0; i < codes; i++) { lengths[ORDER[i]] = take(3); }
			t = table(lengths);
			lengths = [];
			while (lengths.length < literals + backs) {
				s = symbol(t);
				if (s < 16) { lengths.push(s); }
				else if (s === 16) { lengths = lengths.concat(many(3 + take(2), lengths[lengths.length - 1])); }
				else { lengths = lengths.concat(many(s === 17 ? 3 + take(3) : 11 + take(7), 0)); }
			}
			return [table(lengths.slice(0, literals)), table(lengths.slice(literals))];
		};
		var last, type, two, s, n, back;
		do {
			last = take(1);
			type = take(2);
			if (type === 3) { fail(); }
			if (type === 0) {
				/* Stored as it is, from the next whole byte. */
				held = 0;
				bits = 0;
				n = take(8) | (take(8) << 8);
				at += 2;
				while (n-- > 0) { out.push(take(8)); }
				continue;
			}
			two = tables(type);
			while ((s = symbol(two[0])) !== 256) {
				if (s < 256) { out.push(s); continue; }
				s -= 257;
				if (s > 28) { fail(); }
				n = LENGTH[s] + (s < 8 || s === 28 ? 0 : take((s >> 2) - 1));
				s = symbol(two[1]);
				if (s > 29) { fail(); }
				back = BACK[s] + (s < 4 ? 0 : take((s >> 1) - 1));
				if (back > out.length) { fail(); }
				while (n-- > 0) { out.push(out[out.length - back]); }
			}
		} while (!last);
		return out.map(function (c) { return String.fromCharCode(c); }).join('');
	};

	/* Every character in the text, from chat or from a handout's notes, which are HTML. */
	var read = function (notes) {
		var text = String(notes || '').replace(/<[^>]*>/g, '').replace(/&nbsp;|\s/g, '');
		var found = text.match(/FORGE[(]\d+[.][-\w]*[)]FORGE/g) || [];
		var part = /FORGE[(](\d+)[.]([-\w]*)/.exec(text);
		var characters = [];
		if (!found.length) {
			if (part) {
				throw new Error('only ' + part[2].length + ' of the ' + part[1] + ' characters the Forge copied arrived. '
					+ 'Paste it into the Notes of a handout and type !apoc-import and its name.');
			}
			throw new Error(text.indexOf('FORGE') >= 0
				? 'the text is incomplete or was made by an older Forge. Copy it again.'
				: 'there is no text from the Forge in it.');
		}
		found.forEach(function (f) {
			var data, dot = f.indexOf('.'), body = f.slice(dot + 1, -6);
			try {
				if (body.length !== Number(f.slice(6, dot))) { throw new Error('damaged'); }
				data = JSON.parse(inflate(decode(body)));
			} catch (e) {
				throw new Error('the text from the Forge is damaged. Copy it again.');
			}
			if (data.format !== FORMAT) {
				throw new Error('it was made for another version of this script. Install the one the Forge has now.');
			}
			characters = characters.concat(data.characters);
		});
		return characters;
	};

	/* Roll20's row ids: "-", then 19 characters. Never "_", which is what parts a field's name. */
	var DIGITS = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
	var rowId = function () {
		var id = '-', i;
		for (i = 0; i < 19; i++) { id += DIGITS.charAt(Math.floor(Math.random() * DIGITS.length)); }
		return id;
	};

	var attributesOf = function (character) {
		var map = {};
		findObjs({ _type: 'attribute', _characterid: character.id }).forEach(function (a) {
			map[a.get('name').toLowerCase()] = a;
		});
		return map;
	};

	/*
	 * Writes the values, then wakes the sheet. Its scripts read other fields when one changes, and
	 * some write what they read back, so every value has to be in place before the first one runs.
	 */
	var write = function (character, have, values, keep) {
		var changed = [];
		Object.keys(values).forEach(function (field) {
			var max = /_max$/.test(field);
			var name = max ? field.slice(0, -4) : field;
			var part = max ? 'max' : 'current';
			var attr = have[name.toLowerCase()];
			var value = String(values[field]);
			var o = {};
			if (keep && attr && String(attr.get(part)) !== '') { return; }
			if (!attr) {
				attr = createObj('attribute', { characterid: character.id, name: name, current: '', max: '' });
				have[name.toLowerCase()] = attr;
			} else if (String(attr.get(part)) === value) {
				return;
			}
			o[part] = value;
			attr.set(o);
			changed.push({ attr: attr, part: part, value: value });
		});
		return changed;
	};
	var wake = function (changed) {
		changed.forEach(function (c) {
			var none = {}, some = {};
			none[c.part] = '';
			some[c.part] = c.value;
			c.attr.set(none);
			c.attr.setWithWorker(some);
		});
	};

	var importOne = function (c, options) {
		var mark = findObjs({ _type: 'attribute', name: ID, current: c.id })[0];
		var character = mark && getObj('character', mark.get('characterid'));
		var made = !character;
		var have, before = {}, after = {}, changed;
		if (made) { character = createObj('character', { name: c.name }); }
		have = attributesOf(character);
		if (have[ROWS]) {
			try { before = JSON.parse(have[ROWS].get('current')) || {}; } catch (e) { before = {}; }
		}

		character.set('name', c.name);
		changed = write(character, have, c.attributes, false);
		changed = changed.concat(write(character, have, c.initial, true));
		c.rows.forEach(function (row) {
			var key = row.section + ':' + row.key;
			var prefix = 'repeating_' + row.section + '_';
			var named = function (values, id) {
				var out = {};
				Object.keys(values || {}).forEach(function (f) { out[prefix + id + '_' + f] = values[f]; });
				return out;
			};
			var id = before[key];
			/* A row deleted by hand in Roll20 has no fields left; it comes back as a new one. */
			var there = id && Object.keys(have).some(function (n) {
				return n.indexOf((prefix + id + '_').toLowerCase()) === 0;
			});
			if (!there) { id = rowId(); }
			after[key] = id;
			changed = changed.concat(write(character, have, named(row.values, id), false));
			changed = changed.concat(write(character, have, named(row.initial, id), true));
		});

		/*
		 * Rows the Forge made before and no longer has. Rows added by hand are not on the list. Armor
		 * and shields are taken off first and removed after, so the sheet stops counting them.
		 */
		var gone = [];
		Object.keys(before).forEach(function (key) {
			if (after[key]) { return; }
			var prefix = ('repeating_' + key.slice(0, key.indexOf(':')) + '_' + before[key] + '_').toLowerCase();
			Object.keys(have).forEach(function (n) {
				if (n.indexOf(prefix) !== 0) { return; }
				if (/_(armor|shield)worn$/.test(n)) { have[n].setWithWorker({ current: '0' }); }
				gone.push(have[n]);
			});
		});

		var own = {};
		own[ID] = c.id;
		own[ROWS] = JSON.stringify(after);
		write(character, have, own, false);
		wake(changed);
		if (gone.length) {
			setTimeout(function () { gone.forEach(function (a) { a.remove(); }); }, 2000);
		}

		if (made || options.bio) {
			character.set('bio', c.bio);
			character.set('gmnotes', c.gmnotes);
		}
		return made;
	};

	/* One character at a time, with a pause, so that a large group does not stall the game. */
	var importAll = function (characters, options) {
		var made = [], updated = [];
		var next = function () {
			var c = characters.shift();
			if (!c) {
				if (made.length + updated.length) {
					say((made.length ? 'Created ' + made.map(clean).join(', ') + '. ' : '')
						+ (updated.length ? 'Updated ' + updated.map(clean).join(', ') + '. ' : '')
						+ 'Open each sheet once to check it.');
				}
				return;
			}
			try {
				(importOne(c, options) ? made : updated).push(c.name);
			} catch (e) {
				log('Forge import, ' + c.name + ': ' + (e.stack || e));
				say(clean(c.name) + ' could not be imported: ' + clean(e.message));
			}
			setTimeout(next, 100);
		};
		next();
	};

	var handle = function (msg) {
		var args, options, name, found;
		if (msg.type !== 'api' || !/^!apoc-import(\s|$)/.test(msg.content)) { return; }
		if (!playerIsGM(msg.playerid)) { return; }
		args = msg.content.replace(/^!apoc-import\s*/, '');
		options = { bio: /(^|\s)--bio(\s|$)/.test(args) };
		name = args.replace(/(^|\s)--bio(?=\s|$)/, ' ').trim();
		if (!name) {
			say('Copy a character in the Forge and paste it here. From a handout: !apoc-import Name of the handout');
			return;
		}
		if (/^FORGE[(]/.test(name)) {
			try {
				importAll(read(name), options);
			} catch (e) {
				say('Nothing was imported: ' + clean(e.message));
			}
			return;
		}
		found = findObjs({ _type: 'handout' }).filter(function (h) {
			return h.get('name').trim().toLowerCase() === name.toLowerCase();
		});
		if (found.length !== 1) {
			say((found.length ? 'More than one handout is' : 'No handout is') + ' called "' + clean(name) + '".');
			return;
		}
		found[0].get('notes', function (notes) {
			try {
				importAll(read(notes), options);
			} catch (e) {
				say('"' + clean(name) + '" was not imported: ' + clean(e.message));
			}
		});
	};

	on('ready', function () {
		on('chat:message', handle);
		log('Forge import is ready.');
	});

	return { read: read };
}());
