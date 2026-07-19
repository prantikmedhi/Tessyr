interface AgentAccessProps {
  workspacePath: string;
}

export function AgentAccess({ workspacePath }: AgentAccessProps): React.JSX.Element {
  const config = JSON.stringify({ mcpServers: { tessyr: { command: "npm", args: ["run", "mcp"], cwd: workspacePath } } }, null, 2);
  return <div className="agent-access-layout">
    <section className="panel agent-access-card" aria-labelledby="agent-access-title">
      <h2 id="agent-access-title">Connect an AI agent safely</h2>
      <p className="authority-summary">Your agent receives a local MCP tool server, not a payment credential. Tessyr validates every tool request against the active grant before it can reach the simulator.</p>
      <ol className="setup-steps">
        <li><strong>Create the local credential.</strong><code>npm run setup:agent</code></li>
        <li><strong>Start Tessyr.</strong><code>npm run dev</code></li>
        <li><strong>Add the MCP configuration below</strong> to your MCP-capable agent client, replacing the workspace path if needed.</li>
      </ol>
      <p className="callout">The token stays in <code>data/local-agent.env</code>, which is git-ignored and never enters the browser, receipts, or MCP responses.</p>
      <h3>Client configuration</h3>
      <pre aria-label="MCP client configuration"><code>{config}</code></pre>
    </section>
    <aside className="agent-tool-card" aria-labelledby="agent-tools-title">
      <h2 id="agent-tools-title">Four narrow tools</h2>
      <p className="section-subtitle">Everything the agent can reach. No provider credential is among them.</p>
      <dl className="tool-list">
        <div><dt><code>tessyr_whoami</code></dt><dd>Reads the active agent identity and authority cap.</dd></div>
        <div><dt><code>tessyr_payment_create</code></dt><dd>Requests one simulated payment through the policy gateway.</dd></div>
        <div><dt><code>tessyr_action_status</code></dt><dd>Checks whether an approval was granted, denied, or is still pending.</dd></div>
        <div><dt><code>tessyr_receipt_get</code></dt><dd>Reads the evidence chain for a completed or blocked action.</dd></div>
      </dl>
      <p className="helper">For an approval-required request, the agent must wait for a person. It cannot approve itself or bypass the action hash.</p>
    </aside>
  </div>;
}
