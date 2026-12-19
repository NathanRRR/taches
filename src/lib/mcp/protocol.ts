// Serveur MCP minimal, sans état, sur le transport « Streamable HTTP » : chaque POST porte un message
// JSON-RPC et reçoit sa réponse en JSON (pas de flux SSE, pas de session). C'est tout ce qu'il faut
// pour exposer des outils ; le SDK officiel tirerait Express, Hono et une dizaine de dépendances.
// Pur (sans base ni Next.js) : testé dans protocol.test.ts.

export const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;

export interface ToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface Tool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: ToolAnnotations;
  /** Renvoie un objet sérialisable. Une ToolError devient un résultat en erreur lisible par le modèle. */
  handler: (args: Record<string, unknown>) => Promise<unknown>;
}

/** Erreur à montrer telle quelle au modèle (saisie invalide, tâche introuvable…). */
export class ToolError extends Error {}

export interface ServerInfo {
  name: string;
  version: string;
  instructions?: string;
}

type Id = string | number;
export type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: Id | null; result: unknown }
  | { jsonrpc: "2.0"; id: Id | null; error: { code: number; message: string } };

export const ERR = { PARSE: -32700, INVALID_REQUEST: -32600, METHOD_NOT_FOUND: -32601, INVALID_PARAMS: -32602, INTERNAL: -32603 };

function error(id: Id | null, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function isId(value: unknown): value is Id {
  return typeof value === "string" || (typeof value === "number" && Number.isFinite(value));
}

/**
 * Traite un message. Renvoie null pour une notification ou une réponse du client (rien à répondre :
 * la route renvoie alors 202).
 * `toolErrorMessage` traduit une exception d'outil en message, ou null pour la traiter comme une
 * erreur interne (message générique, détail seulement dans les journaux).
 */
export async function handleMessage(
  message: unknown,
  tools: readonly Tool[],
  server: ServerInfo,
  toolErrorMessage: (e: unknown) => string | null = (e) => (e instanceof ToolError ? e.message : null),
): Promise<JsonRpcResponse | null> {
  if (typeof message !== "object" || message === null || Array.isArray(message)) {
    return error(null, ERR.INVALID_REQUEST, "Invalid request");
  }
  const msg = message as Record<string, unknown>;
  if (msg.jsonrpc !== "2.0") return error(isId(msg.id) ? msg.id : null, ERR.INVALID_REQUEST, "Invalid request");
  // Réponse ou notification du client : rien à renvoyer.
  if (typeof msg.method !== "string") return null;
  if (!("id" in msg)) return null;
  if (!isId(msg.id)) return error(null, ERR.INVALID_REQUEST, "Invalid request id");

  const id = msg.id;
  const params = (typeof msg.params === "object" && msg.params !== null ? msg.params : {}) as Record<string, unknown>;

  switch (msg.method) {
    case "initialize": {
      const asked = params.protocolVersion;
      const protocolVersion = PROTOCOL_VERSIONS.includes(asked as (typeof PROTOCOL_VERSIONS)[number])
        ? (asked as string)
        : PROTOCOL_VERSIONS[0];
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: server.name, version: server.version },
          ...(server.instructions ? { instructions: server.instructions } : {}),
        },
      };
    }
    case "ping":
      return { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return {
        jsonrpc: "2.0",
        id,
        result: {
          tools: tools.map(({ name, description, inputSchema, annotations }) => ({
            name,
            description,
            inputSchema,
            ...(annotations ? { annotations } : {}),
          })),
        },
      };
    case "tools/call": {
      const tool = tools.find((t) => t.name === params.name);
      if (!tool) return error(id, ERR.INVALID_PARAMS, `Unknown tool: ${String(params.name)}`);
      const args = params.arguments ?? {};
      if (typeof args !== "object" || args === null || Array.isArray(args)) {
        return error(id, ERR.INVALID_PARAMS, "Tool arguments must be an object");
      }
      try {
        const value = await tool.handler(args as Record<string, unknown>);
        return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] } };
      } catch (e) {
        const text = toolErrorMessage(e);
        if (text === null) {
          console.error(`[mcp] ${tool.name}`, e);
          return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: "Erreur interne du serveur" }], isError: true } };
        }
        return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text }], isError: true } };
      }
    }
    default:
      return error(id, ERR.METHOD_NOT_FOUND, `Method not found: ${msg.method}`);
  }
}
