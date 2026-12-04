"use strict";
const agents = Object.freeze([
  {
    "id": "codex",
    "label": "Codex",
    "command": "codex"
  },
  {
    "id": "claude",
    "label": "Claude Code",
    "command": "claude"
  },
  {
    "id": "opencode",
    "label": "OpenCode",
    "command": "opencode"
  },
  {
    "id": "grok",
    "label": "Grok Build",
    "command": "grok"
  }
].map(Object.freeze));
function agentById(id) { return agents.find(a=>a.id===id); }
module.exports = {agents, agentById};
