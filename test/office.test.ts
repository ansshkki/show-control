import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { matchNotes, readPptx } from '../src/main/office';
const f = path.resolve('samples/media/عرض تجريبي.pptx');
describe.skipIf(!existsSync(f))('PowerPoint files', () => {
  it('reads titles, notes, hidden slides and animations in order', async () => {
    const s = await readPptx(f);
    expect(s.map((x) => x.title)).toEqual(['Welcome', 'قصتنا', 'Hidden one', 'Animated', 'The end']);
    expect(s[0].notes).toBe('Say hello & smile <now>'); expect(s[1].notes).toBe('خذ وقتك هنا'); expect(s.map((x) => x.hidden)).toEqual([false, false, true, false, false]); expect(s.map((x) => x.moving)).toEqual([false, false, false, true, false]);
    expect(matchNotes(s, 5)).toHaveLength(5); expect(matchNotes(s, 4).map((x) => x.title)).not.toContain('Hidden one'); expect(matchNotes(s, 7)).toEqual([]);
  });
});
