import cors from 'cors';
import express, { type Request, type Response } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { extractActorRequestId, runWithRequestId, type BillingOptions } from './billing.js';
import { listSupportedBoards, listSupportedComponents } from './lib/resolver.js';
import { createMcpServer, SERVER_NAME, SERVER_VERSION } from './server.js';

export interface AppOptions {
  billingOptions?: BillingOptions;
}

export function createApp(options?: AppOptions): express.Express {
  const app = express();

  app.use(
    cors({
      origin: '*',
      exposedHeaders: ['Mcp-Session-Id'],
    })
  );
  app.use(express.json({ limit: '1mb' }));

  // Active legacy SSE sessions (for older MCP clients using /sse + /messages)
  const sseTransports = new Map<string, SSEServerTransport>();

  // Apify Standby readiness probe & service metadata
  app.get('/', (req: Request, res: Response) => {
    const isReadinessProbe = Boolean(req.headers['x-apify-container-server-readiness-probe']);
    if (isReadinessProbe) {
      res.status(200).send('OK');
      return;
    }

    res.status(200).json({
      name: SERVER_NAME,
      version: SERVER_VERSION,
      status: 'ok',
      transports: {
        streamableHttp: '/mcp',
        legacySse: '/sse',
        legacySseMessages: '/messages',
      },
      tools: [
        'get_board_pinout',
        'check_wiring_compatibility',
        'generate_wiring_table',
        'calculate_power_budget',
        'generate_init_code',
        'allocate_project_pins',
        'export_wokwi_diagram',
        'generate_bom',
        'diagnose_hardware_fault',
      ],
      resources: ['hardware://catalog', 'pinout://board/{board_name}', 'pinout://component/{component_name}'],
      prompts: ['plan-wiring', 'audit-circuit'],
      supportedBoards: listSupportedBoards().length,
      supportedComponents: listSupportedComponents().length,
      monetization: {
        model: 'pay-per-event',
        event: 'tool-request',
      },
    });
  });

  app.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({
      status: 'healthy',
      name: SERVER_NAME,
      version: SERVER_VERSION,
      timestamp: new Date().toISOString(),
    });
  });

  // Streamable HTTP Transport (Stateless mode — ideal for Apify Standby auto-scaling)
  app.post('/mcp', async (req: Request, res: Response) => {
    const requestId = extractActorRequestId(req.headers['x-actor-request-id']);
    const billingOptions: BillingOptions | undefined =
      options?.billingOptions || requestId
        ? {
            ...options?.billingOptions,
            ...(requestId ? { requestId } : {}),
          }
        : undefined;

    const server = createMcpServer(billingOptions);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });

    res.on('close', () => {
      void transport.close();
      void server.close();
    });

    try {
      await runWithRequestId(requestId, async () => {
        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
      });
    } catch (err) {
      console.error('Error handling Streamable HTTP /mcp POST:', err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: {
            code: -32603,
            message: 'Internal server error',
          },
          id: null,
        });
      }
    }
  });

  app.get('/mcp', (_req: Request, res: Response) => {
    res.status(405).json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed. Use POST /mcp for stateless Streamable HTTP, or GET /sse for legacy SSE transport.',
      },
      id: null,
    });
  });

  app.delete('/mcp', (_req: Request, res: Response) => {
    res.status(405).json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed. Stateless Streamable HTTP mode does not maintain server-side sessions.',
      },
      id: null,
    });
  });

  // Legacy SSE Transport (for backwards compatibility with older MCP clients)
  app.get('/sse', async (_req: Request, res: Response) => {
    try {
      const server = createMcpServer(options?.billingOptions);
      const transport = new SSEServerTransport('/messages', res);
      sseTransports.set(transport.sessionId, transport);

      res.on('close', () => {
        sseTransports.delete(transport.sessionId);
        void transport.close();
        void server.close();
      });

      await server.connect(transport);
    } catch (err) {
      console.error('Error establishing legacy SSE /sse stream:', err);
      if (!res.headersSent) {
        res.status(500).send('Failed to establish SSE connection');
      }
    }
  });

  app.post('/messages', async (req: Request, res: Response) => {
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : '';
    const transport = sseTransports.get(sessionId);

    if (!transport) {
      res.status(404).json({
        error: `No active SSE session found for sessionId="${sessionId}".`,
      });
      return;
    }

    const requestId = extractActorRequestId(req.headers['x-actor-request-id']);
    try {
      await runWithRequestId(requestId, () => transport.handlePostMessage(req, res, req.body));
    } catch (err) {
      console.error('Error handling legacy SSE /messages POST:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Internal server error' });
      }
    }
  });

  return app;
}
