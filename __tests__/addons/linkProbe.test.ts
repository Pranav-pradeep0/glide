import { describe, expect, it } from '@jest/globals';
import { compare, summaryLine } from '@/services/addons/linkProbe';

describe('linkProbe', () => {
    it('compares the reader with the old test', () => {
        const p = { ms: 900, bytes: 2048, opens: 2, seekable: true, video: 'video/hevc hvc1 3840x2160 hdr=pq', audio: 2, text: 1, durationSec: 7200 };
        expect(compare('https://a.b/f.mkv', p, { ok: true, quality: '4K' }).line).toMatch(/reader=works can skip=yes 900ms 2KB .*len=120min .*SAME$/);
        const r = compare('https://a.b/f.mkv', p, { ok: true, noIndex: true, quality: '1080p' });
        expect(r.line).toMatch(/DIFFERENT: skip \/ quality$/);
        expect(compare('https://a.b/f.mkv', { error: 'X' }, { ok: false }).differs).toBe(false);
        expect(compare('https://a.b/f.mkv', { error: 'X' }, { ok: true }).line).toMatch(/FAILED X.*DIFFERENT: works/);
    });
    it('summarizes', () => {
        const s = [{ ok: true, noSkip: false, differs: false, ms: 100, bytes: 1e6 }, { ok: false, noSkip: true, differs: true, ms: 300, bytes: 1e6 }];
        expect(summaryLine(s, 5000, 3)).toBe('PROBE SUMMARY n=2 works=1 failed=1 no-skip=1 differs=1 median=300ms p90=300ms total=2.0MB wall=5s at-once max=3');
    });
});
