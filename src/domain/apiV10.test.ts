import assert from 'node:assert/strict';
import test from 'node:test';
import {
  API_V10_ENDPOINTS,
  buildFastApiV10Files,
  buildOpenApiV10Spec,
  generateClientSnippet,
  MCP_TOOLS_CATALOG,
  sanitizeScopes,
} from './apiV10.ts';
import {
  auditEmailHeaders,
  buildCertHygieneReport,
  classifyIpAddress,
  extractIocsFromText,
  inspectUrlStatic,
  isValidDnsHostname,
} from './osintCore.ts';

test('OpenAPI 3.1 spec covers all V10 endpoints and JWT security scheme', () => {
  const spec = buildOpenApiV10Spec('https://nexus.example.org') as Record<string, any>;
  assert.equal(spec.openapi, '3.1.0');
  assert.ok(spec.components.securitySchemes.bearerJwt);
  assert.ok(spec.components.securitySchemes.scopedToken);
  for (const ep of API_V10_ENDPOINTS) {
    assert.ok(spec.paths[ep.path]?.[ep.method.toLowerCase()], `Missing ${ep.method} ${ep.path}`);
  }
});

test('Client snippet generator produces valid curl, TypeScript, and Python snippets', () => {
  const ep = API_V10_ENDPOINTS.find((e) => e.id === 'v10-router-complete')!;
  const curl = generateClientSnippet(ep, 'curl', 'http://localhost:3000', 'MY_JWT');
  const ts = generateClientSnippet(ep, 'typescript', 'http://localhost:3000', 'MY_JWT');
  const py = generateClientSnippet(ep, 'python', 'http://localhost:3000', 'MY_JWT');
  assert.match(curl, /Authorization: Bearer MY_JWT/);
  assert.match(ts, /fetch\("http:\/\/localhost:3000\/api\/v10\/router\/complete"/);
  assert.match(py, /import httpx/);
});

test('sanitizeScopes filters invalid scopes and preserves safe defaults', () => {
  assert.deepEqual(sanitizeScopes(['router', 'bogus', 'mcp', 'router']), ['router', 'mcp']);
  assert.deepEqual(sanitizeScopes(['unknown']), ['read']);
});

test('buildFastApiV10Files generates complete Python FastAPI V10 package without TODO shortcuts', () => {
  const files = buildFastApiV10Files();
  const paths = files.map((f) => f.path);
  for (const req of ['main.py', 'auth_jwt.py', 'ai_adapter.py', 'mcp_server.py', 'osint_tools.py', 'Dockerfile', 'tests/test_api_v10.py']) {
    assert.ok(paths.includes(req), `Missing generated file ${req}`);
  }
  for (const f of files) {
    assert.ok(f.content.length > 50, `File too short: ${f.path}`);
    assert.ok(!/\/\/\s*TODO|#\s*TODO/i.test(f.content), `Unexpected TODO in ${f.path}`);
  }
  assert.ok(MCP_TOOLS_CATALOG.length >= 10);
});

test('Defensive OSINT tools classify IPs, inspect URLs safely, extract IoCs, and audit email headers', () => {
  const priv = classifyIpAddress('192.168.10.24');
  assert.equal(priv.valid, true);
  assert.ok(priv.flags.includes('private_rfc1918'));

  const meta = classifyIpAddress('169.254.169.254');
  assert.ok(meta.flags.includes('link_local_metadata_risk'));

  const url = inspectUrlStatic('https://xn--exmple-cua.org/login?api_key=abc&redirect=//evil.test');
  assert.equal(url.fetchedRemotely, false);
  assert.ok(url.warnings.includes('punycode_idn_homograph_indicator'));
  assert.ok(url.warnings.includes('possible_secret_in_query'));
  assert.ok(url.warnings.includes('open_redirect_indicator'));

  const iocs = extractIocsFromText(
    'CVE-2025-1234 10.0.0.5 https://bad.example/p hash=e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 user@example.org'
  );
  assert.deepEqual(iocs.cves, ['CVE-2025-1234']);
  assert.equal(iocs.sha256.length, 1);
  assert.deepEqual(iocs.defangedUrls, ['hxxps://bad[.]example/p']);

  const email = auditEmailHeaders(
    'From: ceo@example.org\nReturn-Path: alert@other.example\nAuthentication-Results: spf=fail dkim=none dmarc=fail\nReceived: from mx1\nReceived: from mx2'
  );
  assert.equal(email.spoofingRisk, 'high');
  assert.equal(email.receivedHopCount, 2);

  const cert = buildCertHygieneReport('*.api.example.org');
  assert.equal(cert.valid, true);
  assert.equal(cert.isWildcard, true);

  assert.equal(isValidDnsHostname('example.org'), true);
  assert.equal(isValidDnsHostname('localhost'), false);
  assert.equal(isValidDnsHostname('127.0.0.1'), false);
});
