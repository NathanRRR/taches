import { describe, expect, it } from "vitest";
import { ERR, handleMessage, PROTOCOL_VERSIONS, type Tool, ToolError } from "./protocol";

const SERVER = { name: "test", version: "0.0.1", instructions: "Instructions" };
const TOOLS: Tool[] = [
  {
    name: "echo",
    description: "Renvoie ses arguments",
    inputSchema: { type: "object" },
    annotations: { readOnlyHint: true },
    handler: async (args) => ({ got: args }),
  },
  { name: "fail", description: "", inputSchema: { type: "object" }, handler: async () => { throw new ToolError("Tâche introuvable"); } },
  { name: "crash", description: "", inputSchema: { type: "object" }, handler: async () => { throw new Error("secret interne"); } },
];

const call = (message: unknown) => handleMessage(message, TOOLS, SERVER);

describe("handleMessage", () => {
  it("initialize : reprend la version demandée si elle est connue", async () => {
    const res = await call({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } });
    expect(res).toMatchObject({
      id: 1,
      result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "test" }, instructions: "Instructions" },
    });
  });

  it("initialize : propose la plus récente sinon", async () => {
    const res = await call({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "1999-01-01" } });
    expect(res).toMatchObject({ result: { protocolVersion: PROTOCOL_VERSIONS[0] } });
  });

  it("notifications et réponses : rien à renvoyer", async () => {
    expect(await call({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    expect(await call({ jsonrpc: "2.0", id: 5, result: {} })).toBeNull();
  });

  it("tools/list : nom, description, schéma, annotations, sans le handler", async () => {
    const res = (await call({ jsonrpc: "2.0", id: "a", method: "tools/list" })) as { result: { tools: Record<string, unknown>[] } };
    expect(res.result.tools[0]).toEqual({
      name: "echo",
      description: "Renvoie ses arguments",
      inputSchema: { type: "object" },
      annotations: { readOnlyHint: true },
    });
    expect(res.result.tools[0]).not.toHaveProperty("handler");
  });

  it("tools/call : résultat en texte JSON", async () => {
    const res = await call({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "echo", arguments: { x: 1 } } });
    expect(res).toEqual({ jsonrpc: "2.0", id: 2, result: { content: [{ type: "text", text: JSON.stringify({ got: { x: 1 } }, null, 2) }] } });
  });

  it("tools/call : une ToolError revient au modèle avec isError", async () => {
    const res = await call({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "fail" } });
    expect(res).toMatchObject({ result: { isError: true, content: [{ text: "Tâche introuvable" }] } });
  });

  it("tools/call : une erreur imprévue ne divulgue pas son message", async () => {
    const original = console.error;
    console.error = () => {};
    const res = await call({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "crash" } });
    console.error = original;
    expect(JSON.stringify(res)).not.toContain("secret interne");
    expect(res).toMatchObject({ result: { isError: true } });
  });

  it("tools/call : outil inconnu ou arguments invalides", async () => {
    expect(await call({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "nope" } })).toMatchObject({
      error: { code: ERR.INVALID_PARAMS },
    });
    expect(await call({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "echo", arguments: [1] } })).toMatchObject({
      error: { code: ERR.INVALID_PARAMS },
    });
  });

  it("méthode inconnue, ping, messages mal formés", async () => {
    expect(await call({ jsonrpc: "2.0", id: 8, method: "resources/list" })).toMatchObject({ error: { code: ERR.METHOD_NOT_FOUND } });
    expect(await call({ jsonrpc: "2.0", id: 9, method: "ping" })).toEqual({ jsonrpc: "2.0", id: 9, result: {} });
    expect(await call([])).toMatchObject({ error: { code: ERR.INVALID_REQUEST } });
    expect(await call({ id: 1, method: "ping" })).toMatchObject({ error: { code: ERR.INVALID_REQUEST } });
    expect(await call({ jsonrpc: "2.0", id: { x: 1 }, method: "ping" })).toMatchObject({ error: { code: ERR.INVALID_REQUEST } });
  });
});
