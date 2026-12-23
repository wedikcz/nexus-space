import dns from 'node:dns/promises';
import {
  buildOpenApiV10Spec,
  MCP_TOOLS_CATALOG,
} from '../src/domain/apiV10.ts';
import {
  auditEmailHeaders,
  buildCertHygieneReport,
  classifyIpAddress,
  extractIocsFromText,
  inspectUrlStatic,
  isValidDnsHostname,
} from '../src/domain/osintCore.ts';
import { getRegistryCatalog } from '../src/domain/agentRegistry.ts';
import type { ModelMode } from '../src/domain/types.ts';
import { retrieveRelevantChunks } from './agentService.ts';
import { getAiAdapter } from './localAiAdapter.ts';

export async function runPassiveDnsLookup(rawHostname: string): Promise<Record<string, unknown>> {
  const hostname = rawHostname.trim().toLowerCase();
  if (!isValidDnsHostname(hostname)) {
    return {
      hostname,
      valid: false,
      error: 'Zadejte platnou veřejnou doménu (localhost, interní názvy a surové IP jsou blokovány).',
      records: {},
    };
  }

  const withTimeout = async <T>(p: Promise<T>, ms = 2500): Promise<T | null> => {
    try {
      return await Promise.race([
        p,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
      ]);
    } catch {
      return null;
    }
  };

  const [a, aaaa, mx, txt, ns] = await Promise.all([
    withTimeout(dns.resolve4(hostname)),
    withTimeout(dns.resolve6(hostname)),
    withTimeout(dns.resolveMx(hostname)),
    withTimeout(dns.resolveTxt(hostname)),
    withTimeout(dns.resolveNs(hostname)),
  ]);

  return {
    hostname,
    valid: true,
    passive: true,
    records: {
      A: a ?? [],
      AAAA: aaaa ?? [],
      MX: mx ?? [],
      TXT: (txt ?? []).map((parts) => parts.join('')),
      NS: ns ?? [],
    },
    queriedAt: new Date().toISOString(),
  };
}

export async function executeOsintTool(
  toolName: string,
  input: Record<string, unknown>
): Promise<{ ok: boolean; tool: string; data?: Record<string, unknown>; error?: string }> {
  const safeInput = input && typeof input === 'object' ? input : {};
  switch (toolName) {
    case 'osint.ip.classify':
      return {
        ok: true,
        tool: toolName,
        data: classifyIpAddress(String(safeInput.ip ?? '')) as unknown as Record<string, unknown>,
      };
    case 'osint.url.inspect':
      return {
        ok: true,
        tool: toolName,
        data: inspectUrlStatic(String(safeInput.url ?? '')) as unknown as Record<string, unknown>,
      };
    case 'osint.ioc.extract':
      return {
        ok: true,
        tool: toolName,
        data: extractIocsFromText(String(safeInput.text ?? '')) as unknown as Record<string, unknown>,
      };
    case 'osint.email.header_audit':
      return {
        ok: true,
        tool: toolName,
        data: auditEmailHeaders(String(safeInput.headers ?? '')) as unknown as Record<string, unknown>,
      };
    case 'osint.cert.parse_subject':
      return {
        ok: true,
        tool: toolName,
        data: buildCertHygieneReport(String(safeInput.domain ?? '')) as unknown as Record<string, unknown>,
      };
    case 'osint.dns.lookup':
      return {
        ok: true,
        tool: toolName,
        data: await runPassiveDnsLookup(String(safeInput.hostname ?? '')),
      };
    default:
      return { ok: false, tool: toolName, error: `Neznámý OSINT nástroj: ${toolName}` };
  }
}

export async function handleMcpJsonRpc(params: {
  userId: string;
  baseUrl: string;
  payload: Record<string, unknown>;
}): Promise<Record<string, unknown>> {
  const id = params.payload?.id ?? null;
  const method = typeof params.payload?.method === 'string' ? params.payload.method : '';
  const rpcParams =
    params.payload?.params && typeof params.payload.params === 'object'
      ? (params.payload.params as Record<string, unknown>)
      : {};

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2025-03-26',
        serverInfo: {
          name: 'copilotgen-nexus-x-v10-mcp',
          version: '10.0.0',
        },
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
          prompts: { listChanged: false },
        },
      },
    };
  }

  if (method === 'ping') {
    return {
      jsonrpc: '2.0',
      id,
      result: { ok: true, serverTime: new Date().toISOString() },
    };
  }

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: { tools: MCP_TOOLS_CATALOG },
    };
  }

  if (method === 'resources/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        resources: [
          {
            uri: 'nexus://contracts/openapi-v10',
            name: 'OpenAPI 3.1.0 kontrakt V10',
            mimeType: 'application/json',
          },
          {
            uri: 'nexus://registry/agents',
            name: 'Registr AI agentů',
            mimeType: 'application/json',
          },
        ],
      },
    };
  }

  if (method === 'resources/read') {
    const uri = String(rpcParams.uri ?? '');
    if (uri === 'nexus://contracts/openapi-v10') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(buildOpenApiV10Spec(params.baseUrl)),
            },
          ],
        },
      };
    }
    if (uri === 'nexus://registry/agents') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(getRegistryCatalog()),
            },
          ],
        },
      };
    }
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32002, message: `Neznámý MCP resource: ${uri}` },
    };
  }

  if (method === 'prompts/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        prompts: [
          {
            name: 'security-audit-checklist',
            description: 'Obranný checklist pro JWT, WebSocket a pasivní OSINT kontrolu.',
          },
          {
            name: 'self-reflective-architect',
            description: 'Třífázový prompt: návrh, oponentní kritika a finální verze.',
          },
        ],
      },
    };
  }

  if (method === 'tools/call') {
    const name = typeof rpcParams.name === 'string' ? rpcParams.name : '';
    const args =
      rpcParams.arguments && typeof rpcParams.arguments === 'object'
        ? (rpcParams.arguments as Record<string, unknown>)
        : {};

    if (name.startsWith('osint.')) {
      const osintRes = await executeOsintTool(name, args);
      if (!osintRes.ok) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: osintRes.error || 'OSINT nástroj selhal.' },
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'json', data: osintRes.data }],
          isError: false,
        },
      };
    }

    if (name === 'nexus.router.dispatch') {
      const prompt = String(args.prompt ?? '').trim();
      const mode: ModelMode = ['FAST', 'DOCS', 'CODE', 'REASONING'].includes(String(args.mode))
        ? (args.mode as ModelMode)
        : 'FAST';
      if (!prompt) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'Chybí povinný parametr prompt.' },
        };
      }
      const res = await getAiAdapter(String(args.provider ?? 'local-engine')).complete(prompt, mode);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'json', data: res }],
          isError: false,
        },
      };
    }

    if (name === 'nexus.contracts.openapi') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'json', data: buildOpenApiV10Spec(params.baseUrl) }],
          isError: false,
        },
      };
    }

    if (name === 'nexus.contracts.mcp_schema') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'json', data: { protocolVersion: '2025-03-26', tools: MCP_TOOLS_CATALOG } }],
          isError: false,
        },
      };
    }

    if (name === 'nexus.agents.list') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'json',
              data: getRegistryCatalog().map((a) => ({
                id: a.id,
                name: a.name,
                version: a.version,
                category: a.category,
                autonomyCeiling: a.autonomyCeiling,
              })),
            },
          ],
          isError: false,
        },
      };
    }

    if (name === 'nexus.docs.search') {
      const query = String(args.query ?? '').trim();
      const chunks = retrieveRelevantChunks(params.userId, query, undefined, 5);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'json', data: { query, matches: chunks } }],
          isError: false,
        },
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Neznámý MCP nástroj: ${name}` },
    };
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Neznámá MCP metoda: ${method}` },
  };
}
