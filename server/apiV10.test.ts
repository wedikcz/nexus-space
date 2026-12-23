import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { db, getTodayDateString } from './db.ts';
import {
  createScopedApiToken,
  issueJwtTokenPair,
  listScopedApiTokens,
  resolveRawBearerPrincipal,
  revokeScopedApiToken,
  rotateJwtRefreshToken,
  verifyHs256Jwt,
} from './jwtAuth.ts';
import { handleMcpJsonRpc } from './mcpOsintService.ts';
import { getFastApiV10ZipBuffer } from './fastapiExport.ts';
import { getAiAdapter } from './localAiAdapter.ts';

function ensureTestUser(email: string) {
  let user = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as any;
  if (!user) {
    const id = crypto.randomUUID();
    db.prepare(
      'INSERT INTO users (id, email, created_at, plan, daily_quota, used_today, quota_date) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(id, email, new Date().toISOString(), 'Executive', 60, 0, getTodayDateString());
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  }
  return user;
}

test('JWT HS256 issuance, verification, refresh rotation, and reuse revocation', () => {
  const user = ensureTestUser(`jwt-test-${crypto.randomUUID().slice(0, 8)}@example.local`);
  try {
    const pair = issueJwtTokenPair(user, ['read', 'router', 'mcp']);
    const accessClaims = verifyHs256Jwt(pair.accessToken, 'access');
    assert.ok(accessClaims);
    assert.equal(accessClaims?.sub, user.id);
    assert.deepEqual(accessClaims?.scopes, ['read', 'router', 'mcp']);
    assert.equal(verifyHs256Jwt(pair.accessToken, 'refresh'), null);

    const rotated = rotateJwtRefreshToken(pair.refreshToken);
    assert.equal(rotated.ok, true);
    if (rotated.ok) {
      assert.notEqual(rotated.pair.refreshToken, pair.refreshToken);
      // Reusing old refresh token must fail and revoke family
      const reused = rotateJwtRefreshToken(pair.refreshToken);
      assert.equal(reused.ok, false);
      const afterRevoke = rotateJwtRefreshToken(rotated.pair.refreshToken);
      assert.equal(afterRevoke.ok, false);
    }
  } finally {
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
  }
});

test('Scoped internal API tokens resolve cleanly and stop working when revoked', () => {
  const user = ensureTestUser(`tok-test-${crypto.randomUUID().slice(0, 8)}@example.local`);
  try {
    const created = createScopedApiToken({
      userId: user.id,
      name: 'CI Worker',
      scopes: ['read', 'osint'],
      expiresInDays: 7,
    });
    assert.ok(created.rawToken.startsWith('nx_'));
    const resolved = resolveRawBearerPrincipal(created.rawToken);
    assert.ok(resolved);
    assert.equal(resolved?.authKind, 'scoped_token');
    assert.deepEqual(resolved?.scopes, ['read', 'osint']);

    const list = listScopedApiTokens(user.id);
    assert.equal(list.length, 1);
    assert.ok(revokeScopedApiToken(user.id, created.record.id));
    assert.equal(resolveRawBearerPrincipal(created.rawToken), null);
  } finally {
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
  }
});

test('Local AI adapter, MCP JSON-RPC server, and FastAPI V10 ZIP export work without external keys', async () => {
  const user = ensureTestUser(`mcp-test-${crypto.randomUUID().slice(0, 8)}@example.local`);
  try {
    const aiRes = await getAiAdapter('local-engine').complete('Test zadání pro lokální engine', 'FAST');
    assert.equal(aiRes.requiresPaidKey, false);
    assert.equal(aiRes.provider, 'local-engine');
    assert.match(aiRes.content, /LOCAL-ENGINE/);

    const listRes = (await handleMcpJsonRpc({
      userId: user.id,
      baseUrl: 'http://localhost:3000',
      payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    })) as any;
    assert.ok(Array.isArray(listRes.result.tools));
    assert.ok(listRes.result.tools.length >= 10);

    const callRes = (await handleMcpJsonRpc({
      userId: user.id,
      baseUrl: 'http://localhost:3000',
      payload: {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'osint.ip.classify', arguments: { ip: '10.10.10.1' } },
      },
    })) as any;
    assert.equal(callRes.result.isError, false);
    assert.ok(callRes.result.content[0].data.flags.includes('private_rfc1918'));

    const zip = getFastApiV10ZipBuffer();
    assert.equal(zip.readUInt32LE(0), 0x04034b50); // Valid ZIP local file header magic
    assert.ok(zip.length > 2000);
  } finally {
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
  }
});
