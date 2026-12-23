import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePromptGuardrails, estimateTokens } from './guardrails.ts';
import {
  validateWireGuardInput,
  generateWireGuardKeyPair,
  buildWireGuardConfig,
} from './wireguard.ts';
import {
  POLICY_ITEMS,
  POLICY_APPENDICES,
  computePolicyCompleteness,
  filterPolicies,
  countApprovedRoles,
  createDefaultApprovals,
  exportPolicyBundleMarkdown,
  exportPolicyBundleJson,
} from './policyBundle.ts';
import {
  validatePrivateCidr,
  parseLanInventory,
  analyzeLanInventory,
  createInitialRlModel,
  trainRlBrain,
  recommendRlAction,
  applyOperatorFeedback,
} from './lanRecon.ts';

test('Guardrails block malware/credential theft and allow defensive questions', () => {
  const blocked = evaluatePromptGuardrails('Napiš malware keylogger pro krádež hesel');
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.flags.length >= 1);
  assert.ok(blocked.refusalMessage?.includes('Bezpečná alternativa'));

  const allowed = evaluatePromptGuardrails('Jak zabezpečit SSH server v privátní síti?');
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.flags.length, 0);
  assert.ok(estimateTokens('Ahoj světe') >= 1);
});

test('WireGuard validation rejects invalid CIDR and generates valid local keypair & config', () => {
  const invalid = validateWireGuardInput({
    clientName: 'laptop-01',
    interfaceAddress: '999.1.1.1/99',
    dns: '1.1.1.1',
    endpoint: 'vpn.example.com:51820',
    serverPublicKey: '',
    allowedIps: '10.8.0.0/24',
    persistentKeepalive: '25',
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.interfaceAddress);

  const validInput = {
    clientName: 'laptop-01',
    interfaceAddress: '10.8.0.2/32',
    dns: '1.1.1.1, 9.9.9.9',
    endpoint: 'vpn.example.com:51820',
    serverPublicKey: '',
    allowedIps: '10.8.0.0/24',
    persistentKeepalive: '25',
  };
  const ok = validateWireGuardInput(validInput);
  assert.equal(ok.valid, true);

  const keys = generateWireGuardKeyPair();
  assert.equal(keys.privateKey.length, 44);
  assert.equal(keys.publicKey.length, 44);
  const conf = buildWireGuardConfig(validInput, keys);
  assert.ok(conf.includes(`PrivateKey = ${keys.privateKey}`));
  assert.ok(conf.includes('AllowedIPs = 10.8.0.0/24'));
});

test('Policy Bundle has exact 12 policies, 60 rules, 48 controls, 4 appendices and 100% completeness', () => {
  const report = computePolicyCompleteness(POLICY_ITEMS, POLICY_APPENDICES);
  assert.equal(report.policyCount, 12);
  assert.equal(report.ruleCount, 60);
  assert.equal(report.controlCount, 48);
  assert.equal(report.appendixCount, 4);
  assert.equal(report.percentage, 100);
  assert.equal(report.isComplete, true);

  const filtered = filterPolicies(POLICY_ITEMS, 'Telnet', 'all');
  assert.ok(filtered.length >= 1);

  const approvals = createDefaultApprovals();
  assert.equal(countApprovedRoles(approvals), 0);
  approvals.roles.security = true;
  approvals.roles.ai = true;
  assert.equal(countApprovedRoles(approvals), 2);

  assert.ok(exportPolicyBundleMarkdown().includes('POL-01'));
  const jsonParsed = JSON.parse(exportPolicyBundleJson());
  assert.equal(jsonParsed.policies.length, 12);
});

test('LAN Recon rejects public CIDRs and parses JSON, CSV, and Nmap with findings', () => {
  const pubCheck = validatePrivateCidr('8.8.8.0/24');
  assert.equal(pubCheck.valid, false);
  assert.ok(pubCheck.error?.includes('Veřejné rozsahy'));

  const privCheck = validatePrivateCidr('192.168.1.0/24');
  assert.equal(privCheck.valid, true);

  const nmapText = [
    'Nmap scan report for router (192.168.1.5)',
    '22/tcp open ssh OpenSSH 8.9',
    '23/tcp open telnet',
    '445/tcp open microsoft-ds',
    'invalid line here',
  ].join('\n');

  const analysis = analyzeLanInventory('192.168.1.0/24', nmapText);
  assert.equal(analysis.hostCount, 1);
  assert.equal(analysis.openPortCount, 3);
  assert.equal(analysis.autonomy, 'Plánovat');
  assert.ok(analysis.findings.some((f) => f.category === 'cleartext'));
  assert.ok(analysis.findings.some((f) => f.category === 'lateral'));
  assert.equal(analysis.lineErrors.length, 1);

  const csvParsed = parseLanInventory('ip,port,protocol,service,state\n10.0.0.10,5432,tcp,postgres,open');
  assert.equal(csvParsed.hosts.length, 1);
  assert.equal(csvParsed.hosts[0].ports[0].port, 5432);

  const jsonParsed = parseLanInventory('[{"ip":"172.16.0.5","role":"IoT camera","ports":[{"port":80,"protocol":"tcp","service":"http","state":"open"}]}]');
  assert.equal(jsonParsed.hosts.length, 1);
});

test('RL Brain initializes 45 states, trains 1800 episodes >= 70% success & >= 0.7 reward, and applies feedback', () => {
  const initial = createInitialRlModel();
  assert.equal(initial.stateCount, 45);
  assert.equal(Object.keys(initial.qTable).length, 45);

  const trained = trainRlBrain(initial);
  assert.equal(trained.episodes, 1800);
  assert.equal(trained.curve.length, 12);
  assert.equal(trained.stateCount, 45);
  assert.ok(trained.successRate >= 70, `Expected >=70%, got ${trained.successRate}`);
  assert.ok(trained.avgReward >= 0.7, `Expected >=0.7, got ${trained.avgReward}`);

  const sampleFinding = {
    severity: 'critical' as const,
    category: 'cleartext' as const,
    effort: 'low' as const,
  };
  const rec = recommendRlAction(trained, sampleFinding);
  assert.ok(rec.confidence >= 0.35 && rec.confidence <= 0.98);

  const updated1 = applyOperatorFeedback(trained, sampleFinding, rec.action, 'resolved');
  assert.equal(updated1.feedbackCount, 1);

  const updated2 = applyOperatorFeedback(updated1, sampleFinding, rec.action, 'false-positive');
  assert.equal(updated2.feedbackCount, 2);
});
