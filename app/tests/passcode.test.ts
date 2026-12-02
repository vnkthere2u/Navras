import { describe, it, expect } from 'vitest';
import { createVaultKey, unlockVaultKey, rewrapVaultKey, sealJson, openJson } from '../src/lib/crypto';

describe('passcode', () => {
  it('records length and re-wraps the same data key under a new 4-digit passcode', async () => {
    const { dek, header } = await createVaultKey('123456');
    expect(header.len).toBe(6);
    const sealed = await sealJson(dek, { hello: 'world' });
    const env = { ...header, ...sealed };
    const next = await rewrapVaultKey('123456', '4321', env);
    expect(next.len).toBe(4);
    const k2 = await unlockVaultKey('4321', { ...env, ...next });
    expect(await openJson(k2, env.iv, env.ct)).toEqual({ hello: 'world' });
    await expect(unlockVaultKey('123456', { ...env, ...next })).rejects.toBeTruthy();
    await expect(rewrapVaultKey('000000', '1111', env)).rejects.toBeTruthy();
  }, 30000);
});
