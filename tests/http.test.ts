import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApp } from '../src/app.js';

describe('Express HTTP & MCP Streamable HTTP Transport', () => {
  let server: http.Server;
  let baseUrl: string;
  const chargeFn = vi.fn().mockResolvedValue(undefined);

  beforeAll(async () => {
    const app = createApp({ billingOptions: { chargeFn } });
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  });

  it('responds 200 OK to Apify Standby readiness probe header on GET /', async () => {
    const res = await fetch(`${baseUrl}/`, {
      headers: { 'x-apify-container-server-readiness-probe': '1' },
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('OK');
  });

  it('returns service metadata on GET / and healthy status on GET /health', async () => {
    const rootRes = await fetch(`${baseUrl}/`);
    expect(rootRes.status).toBe(200);
    const meta = (await rootRes.json()) as {
      version: string;
      tools: string[];
      resources: string[];
      prompts: string[];
      supportedBoards: number;
      supportedComponents: number;
    };
    expect(meta.version).toBe('3.0.0');
    expect(meta.supportedBoards).toBe(15);
    expect(meta.supportedComponents).toBe(22);
    expect(meta.tools.length).toBe(9);
    expect(meta.resources).toContain('pinout://board/{board_name}');
    expect(meta.prompts).toContain('plan-wiring');

    const healthRes = await fetch(`${baseUrl}/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { status: string };
    expect(health.status).toBe('healthy');
  });

  it('serves all MCP tools over Streamable HTTP (/mcp)', async () => {
    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`));
    const client = new Client({ name: 'http-test-client', version: '3.0.0' });

    await client.connect(transport);
    try {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual([
        'allocate_project_pins',
        'calculate_power_budget',
        'check_wiring_compatibility',
        'diagnose_hardware_fault',
        'export_wokwi_diagram',
        'generate_bom',
        'generate_init_code',
        'generate_wiring_table',
        'get_board_pinout',
      ]);

      const result = await client.callTool({
        name: 'check_wiring_compatibility',
        arguments: {
          board_name: 'ESP32',
          components: ['HC-SR04', 'SG90 Servo'],
        },
      });
      expect(result.isError).toBeFalsy();
      const text = (result.content as Array<{ text?: string }>).map((c) => c.text ?? '').join('\n');
      expect(text).toContain('LOGIC_LEVEL_MISMATCH');
      expect(text).toContain('EXTERNAL_POWER_REQUIRED');
      expect(chargeFn).toHaveBeenCalledWith('tool-request');
    } finally {
      await client.close();
    }
  });

  it('establishes legacy SSE stream on GET /sse and emits endpoint event', async () => {
    const controller = new AbortController();
    const res = await fetch(`${baseUrl}/sse`, { signal: controller.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    const { value } = await reader.read();
    const chunk = decoder.decode(value ?? new Uint8Array());
    expect(chunk).toContain('event: endpoint');
    expect(chunk).toContain('/messages?sessionId=');

    controller.abort();
    await reader.cancel().catch(() => undefined);
  });

  it('returns 405 on GET /mcp in stateless mode and 404 on unknown SSE sessionId', async () => {
    const getMcp = await fetch(`${baseUrl}/mcp`);
    expect(getMcp.status).toBe(405);

    const badMsg = await fetch(`${baseUrl}/messages?sessionId=does-not-exist`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(badMsg.status).toBe(404);
  });
});
