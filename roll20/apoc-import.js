/*
 * Apocalypto Forge import: a Roll20 Mod (API) script for games that use the "Official Savage
 * Worlds" character sheet, by Pinnacle.
 *
 *   1. In the Forge, open a character or a group and choose "Copy for Roll20".
 *   2. In Roll20, make a handout, paste the text into its Notes, and save it.
 *   3. In chat:  !apoc-import Name of the handout
 *
 * Each character in the handout becomes a journal character. Importing it again updates the same
 * one: the Forge's numbers and rows are renewed, and what play changes (Wounds, Fatigue, Bennies,
 * Power Points, shots, anything added by hand) is left alone. So are the Bio and GM notes, unless
 * you ask for them:  !apoc-import --bio Name of the handout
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

	/* The payload is ASCII, so this needs no more than the base64 alphabet. */
	var LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
	var decode = function (text) {
		var out = '', bits = 0, held = 0, i, n;
		for (i = 0; i < text.length; i++) {
			n = LETTERS.indexOf(text.charAt(i));
			if (n < 0) { continue; }
			held = ((held << 6) | n) & 0xffffff;
			bits += 6;
			if (bits >= 8) {
				bits -= 8;
				out += String.fromCharCode((held >> bits) & 0xff);
			}
		}
		return out;
	};

	/* Every character in a handout's notes, which Roll20 hands over as HTML. */
	var read = function (notes) {
		var text = String(notes || '').replace(/<[^>]*>/g, '').replace(/&nbsp;|\s/g, '');
		var found = text.match(/FORGE\[[A-Za-z0-9+/=]*\]FORGE/g) || [];
		var characters = [];
		if (!found.length) {
			throw new Error(text.indexOf('FORGE[') >= 0
				? 'the text from the Forge is cut short. Copy it again and paste all of it.'
				: 'there is no text from the Forge in its Notes.');
		}
		found.forEach(function (f) {
			var data;
			try {
				data = JSON.parse(decode(f.slice(6, -6)));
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
			say('Say which handout: !apoc-import Name of the handout');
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
		log('Forge import is ready: !apoc-import Name of the handout');
	});

	return { decode: decode, read: read };
}());
