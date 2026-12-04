import { describe, expect, it, jest } from '@jest/globals';
import { checkLink } from '../../src/services/addons/linkCheck';

const answer = (status: number, headers: Record<string, string>) =>
    jest.fn(async () => ({ status, headers: { get: (k: string) => headers[k.toLowerCase()] ?? null } }));

describe('checkLink (§4): one byte says whether a link is alive and how big the file is', () => {
    it('reads the real size from Content-Range', async () => {
        global.fetch = answer(206, { 'content-type': 'video/x-matroska', 'content-range': 'bytes 0-0/4200000000' }) as never;
        expect(await checkLink('https://x/1')).toEqual({ ok: true, bytes: 4.2e9 });
    });
    it('a web page, a short placeholder clip, an error or no answer is dead', async () => {
        global.fetch = answer(200, { 'content-type': 'text/html' }) as never;
        expect((await checkLink('https://x/1')).ok).toBe(false);
        global.fetch = answer(206, { 'content-type': 'video/mp4', 'content-range': 'bytes 0-0/900000' }) as never;
        expect((await checkLink('https://x/1')).ok).toBe(false);
        global.fetch = answer(404, {}) as never;
        expect((await checkLink('https://x/1')).ok).toBe(false);
        global.fetch = jest.fn(async () => { throw new Error('offline'); }) as never;
        expect(await checkLink('https://x/1')).toEqual({ ok: false });
    });
});
