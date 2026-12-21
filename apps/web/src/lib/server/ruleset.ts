import type { CompiledRuleset } from '@sw-char/data';
import gm from '@sw-char/data/compiled/apocalypto-2046-v2.gm.json';
import player from '@sw-char/data/compiled/apocalypto-2046-v2.player.json';
import { Rules } from '@sw-char/engine';
import type { Role } from './auth.ts';

/**
 * The compiled ruleset, split by role: the players' file leaves out GM-only items, so it is the
 * only one a player's browser may receive. The server always judges with the full one.
 */
const FILES = { gm, player } as unknown as Record<Role, CompiledRuleset>;

export const RULESET_ID = FILES.gm.id;
export const rules = new Rules(FILES.gm);

export function rulesetFor(role: Role): CompiledRuleset {
	return FILES[role];
}
