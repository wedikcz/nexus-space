import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditPrivateIpSkill,
  buildIpAuditSkillManifest,
  computeLanAccelerationPlan,
  computeLatencySummary,
  parsePingOrMtrOutput,
  type LatencySample,
} from './lanDiagnostics.ts';
import { analyzeLanInventory } from './lanRecon.ts';
import { evaluateMitreAtlasMatrix, exportMitreAtlasMarkdown } from './lanMitreAtlas.ts';

test('computeLatencySummary computes RTT quantiles, jitter, and packet-loss accurately', () => {
  const samples: LatencySample[] = [
    { seq: 1, rttMs: 4, ok: true, statusCode: 200, timestamp: '10:00:00', target: '/api/ready' },
    { seq: 2, rttMs: 6, ok: true, statusCode: 200, timestamp: '10:00:01', target: '/api/ready' },
    { seq: 3, rttMs: 28, ok: true, statusCode: 200, timestamp: '10:00:02', target: '/api/ready' },
    { seq: 4, rttMs: null, ok: false, statusCode: 0, timestamp: '10:00:03', target: '/api/ready' },
  ];

  const summary = computeLatencySummary(samples);
  assert.equal(summary.sent, 4);
  assert.equal(summary.received, 3);
  assert.equal(summary.lost, 1);
  assert.equal(summary.lossPct, 25);
  assert.equal(summary.minMs, 4);
  assert.equal(summary.maxMs, 28);
  assert.equal(summary.p50Ms, 6);
  assert.ok(summary.jitterMs > 0);
  assert.equal(summary.healthLabel, 'Degradace linky');
});

test('parsePingOrMtrOutput parses ping lines and summary packet loss', () => {
  const raw = [
    '64 bytes from 192.168.1.1: icmp_seq=1 time=2.1 ms',
    '64 bytes from 192.168.1.1: icmp_seq=2 time=3.5 ms',
    '64 bytes from 192.168.1.1: icmp_seq=3 time=4.4 ms',
    '4 packets transmitted, 3 received, 25% packet loss',
  ].join('\n');

  const parsed = parsePingOrMtrOutput(raw);
  assert.equal(parsed.rtts.length, 3);
  assert.equal(parsed.transmitted, 4);
  assert.equal(parsed.received, 3);
  assert.equal(parsed.lossPct, 25);
  assert.equal(parsed.summary.healthLabel, 'Degradace linky');
});

test('auditPrivateIpSkill rejects public IPv4 and maps RFC 1918 subnet & hosts', () => {
  const rejected = auditPrivateIpSkill('8.8.8.0/24', null);
  assert.equal(rejected.valid, false);
  assert.ok((rejected.error || '').length > 0);

  const inventory = analyzeLanInventory(
    '192.168.1.0/24',
    `Nmap scan report for router (192.168.1.5)\n23/tcp open telnet\nNmap scan report for server (10.0.0.8)\n22/tcp open ssh`
  );

  const audit = auditPrivateIpSkill('192.168.1.0/24', inventory);
  assert.equal(audit.valid, true);
  assert.equal(audit.networkAddress, '192.168.1.0');
  assert.equal(audit.broadcastAddress, '192.168.1.255');
  assert.equal(audit.usableHosts, 254);
  assert.equal(audit.matchedHosts.length, 1);
  assert.equal(audit.matchedHosts[0].ip, '192.168.1.5');
  assert.equal(audit.matchedFindings.length, 1);

  const manifest = JSON.parse(buildIpAuditSkillManifest(audit)) as { schema: string; target: string };
  assert.equal(manifest.schema, 'nexus-skill-manifest/v1');
  assert.equal(manifest.target, '192.168.1.0/24');
});

test('computeLanAccelerationPlan adapts to packet loss, jitter, and WireGuard profile', () => {
  const degradedLatency = computeLatencySummary([
    { seq: 1, rttMs: 5, ok: true, statusCode: 200, timestamp: '10:00:00', target: '/api/ready' },
    { seq: 2, rttMs: 42, ok: true, statusCode: 200, timestamp: '10:00:01', target: '/api/ready' },
    { seq: 3, rttMs: null, ok: false, statusCode: 0, timestamp: '10:00:02', target: '/api/ready' },
  ]);

  const cards = computeLanAccelerationPlan({
    latency: degradedLatency,
    analysis: null,
    profile: 'wireguard',
  });

  const ids = cards.map((c) => c.id);
  assert.ok(ids.includes('ACC-LOSS'));
  assert.ok(ids.includes('ACC-SQM'));
  assert.ok(ids.includes('ACC-WG-MTU'));
  assert.ok(ids.includes('ACC-BBR-DNS'));
});

test('evaluateMitreAtlasMatrix reacts to LAN findings and packet loss and exports Markdown', () => {
  const baseline = evaluateMitreAtlasMatrix({ lanAnalysis: null, latencySummary: null });
  assert.ok(baseline.overallPosturePct >= 75);

  const riskyLan = analyzeLanInventory(
    '192.168.1.0/24',
    `Nmap scan report for gateway (192.168.1.1)\n23/tcp open telnet\n445/tcp open smb\n5432/tcp open postgresql`
  );
  const badLatency = computeLatencySummary([
    { seq: 1, rttMs: 12, ok: true, statusCode: 200, timestamp: '10:00:00', target: '/api/ready' },
    { seq: 2, rttMs: null, ok: false, statusCode: 0, timestamp: '10:00:01', target: '/api/ready' },
  ]);

  const degradedReport = evaluateMitreAtlasMatrix({
    lanAnalysis: riskyLan,
    latencySummary: badLatency,
  });

  assert.ok(degradedReport.actionRequiredCount >= 3);
  assert.ok(degradedReport.overallPosturePct < baseline.overallPosturePct);

  const md = exportMitreAtlasMarkdown(degradedReport);
  assert.ok(md.includes('MITRE ATLAS'));
  assert.ok(md.includes('AML.T0043'));
  assert.ok(md.includes('AML.T0048'));
});
