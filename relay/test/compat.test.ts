import { describe, it, expect } from 'vitest';
import { sealToPublicKey } from '../src/crypto';
import { generateMailboxKeypair, openSealed } from '../../app/src/lib/crypto';

describe('relay ↔ app crypto compatibility', () => {
  it('app can open what the relay seals', async () => {
    const kp = await generateMailboxKeypair();
    const sealed = await sealToPublicKey(kp.publicJwk, new TextEncoder().encode('From: a@b.c\r\n\r\nhello'));
    const out = new TextDecoder().decode(await openSealed(kp.privateJwk, sealed as any));
    expect(out).toContain('hello');
  });
});
