import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

function textResult(result: { content: { type: string; text?: string }[]; isError?: boolean }): string {
  assert.equal(result.isError, undefined, "MCP tool returned an error");
  const text = result.content.find((item) => item.type === "text")?.text;
  assert.ok(text, "MCP tool should return text content");
  return text;
}

async function main(): Promise<void> {
  const unauthorized = await fetch("http://127.0.0.1:8787/api/agent/whoami");
  assert.equal(unauthorized.status, 401, "Agent gateway must reject a missing bearer credential");
  const runKey = `mcp-smoke-${crypto.randomUUID()}`;
  const transport = new StdioClientTransport({ command: "npx", args: ["tsx", "mcp/index.ts"], cwd: process.cwd(), stderr: "pipe" });
  const client = new Client({ name: "tessyr-smoke-client", version: "0.1.0" });
  try {
    await client.connect(transport);
    const listed = await client.listTools();
    assert.deepEqual(listed.tools.map((tool) => tool.name).sort(), ["tessyr_action_status", "tessyr_payment_create", "tessyr_receipt_get", "tessyr_whoami"]);

    const identity = textResult(await client.callTool({ name: "tessyr_whoami", arguments: {} }));
    assert.match(identity, /Event Procurement Agent/);

    const completed = JSON.parse(textResult(await client.callTool({ name: "tessyr_payment_create", arguments: {
      amount_minor: 95_000,
      merchant_id: "mrc_confhall",
      reason: "MCP smoke payment",
      idempotency_key: `${runKey}-allowed`,
      response_format: "json"
    } }))) as { status: string; receipt_id: string };
    assert.equal(completed.status, "completed");

    const pending = JSON.parse(textResult(await client.callTool({ name: "tessyr_payment_create", arguments: {
      amount_minor: 180_000,
      merchant_id: "mrc_confhall",
      reason: "MCP approval smoke payment",
      idempotency_key: `${runKey}-approval`,
      response_format: "json"
    } }))) as { id: string; status: string };
    assert.equal(pending.status, "pending_approval");

    const status = JSON.parse(textResult(await client.callTool({ name: "tessyr_action_status", arguments: { action_id: pending.id, response_format: "json" } }))) as { status: string };
    assert.equal(status.status, "pending_approval");

    const receipt = textResult(await client.callTool({ name: "tessyr_receipt_get", arguments: { receipt_id: completed.receipt_id } }));
    assert.match(receipt, /EXECUTION RECORDED/);
  } finally {
    await client.close();
    await transport.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
